/* 内核本体：装配 bus / services / hooks / slots / commands / settings-mechanism，
 * 然后按清单装载插件。内核不理解任何业务（学科、看板、时钟……都在插件里）。
 * 除了启动期的批量装配，还支持运行期热装卸：导入 .hmwk、移除导入的插件都不需要刷新页面。 */
import { createBus } from "./bus.js";
import { createServices } from "./services.js";
import { createHooks } from "./hooks.js";
import { createSlots } from "./slots.js";
import { createCommands } from "./commands.js";
import { createSettingsApi } from "./settings-api.js";
import {
  loadConfig, topoSort, resolveModule, loadScript, loadStyle,
  readRuntimeLayer, writeRuntimeLayer
} from "./loader.js";
import { compileSource, rowFromPlugin, readImported, saveImported, removeImported } from "./hmwk.js";
import { get as kvGet, set as kvSet, remove as kvRemove } from "./kv.js";
import * as dom from "./dom.js";
import * as icons from "./icons.js";

export const HOOKS = {
  TOPBAR_META: "topbar.meta",        // 顶栏信息小片
  TOPBAR_ACTIONS: "topbar.actions",  // 顶栏按钮（贡献命令引用）
  EDITOR_ROW_ACTIONS: "editor.row.actions", // 编辑行右侧按钮（M / fx…）
  MD_EDITOR_TOOLS: "md.editor.tools",       // Markdown 编辑器工具栏
  MD_EDITOR_EXTRA: "md.editor.extra",       // 工具栏下方的附加区（颜色条等）
  MD_INLINE: "md.inline",            // Markdown 内联语法匹配器
  MD_CLOSER: "md.closer",            // 扫描结束后的未闭合语法收尾
  BOARD_CARD_HEAD: "board.card.head", // 学科卡片头部附加区
  MD_LINE_PRE: "md.line.pre",        // 交给 marked 之前的行级预处理
  MD_POST: "md.post",                // marked 之后的 HTML 改写
  MD_PLAIN_STRIP: "md.plain.strip",  // 可见字数统计的语法剥离
  FS_TABS: "clock.fs.tabs",          // 全屏时钟标签页贡献点
  SETTINGS_ACTIONS: "settings.dataActions" // 设置面板“数据”区的行外动作（备份等）
};

export const EVENTS = {
  APP_READY: "app:ready",
  DATA_CHANGED: "data:changed",
  SETTINGS_CHANGED: "settings:changed",
  BOARD_REFIT: "board:refit",
  OVERLAY_OPENED: "overlay:opened",
  OVERLAY_CLOSED: "overlay:closed",
  PLUGINS_CHANGED: "plugins:changed"   // 运行期装卸了插件（参数同 APP_READY 的 info）
};

const logger = {
  info: (...a) => console.info(...a),
  warn: (...a) => console.warn(...a),
  error: (...a) => console.error(...a)
};

/* 装配可观测性：每个插件在装配期贡献了什么（服务键 / 钩子 / 命令 / 槽位 / 设置）。
 * 只记账，不改变行为；装配完成后交给 ui.plugins 画成卡片。 */
function createLedger() {
  const map = new Map(); // pluginId -> { services:Set, hooks:Map<id,Set>, commands:Set, slots:Set, settings:Set }
  const blank = () => ({ services: new Set(), hooks: new Map(), commands: new Set(), slots: new Set(), settings: new Set() });
  function of(id) { if (!map.has(id)) map.set(id, blank()); return map.get(id); }
  function addHook(id, point) {
    const e = of(id);
    if (!e.hooks.has(point)) e.hooks.set(point, new Set());
    return e.hooks.get(point);
  }
  return {
    record: {
      service: (id, key) => of(id).services.add(key),
      command: (id, cmd) => of(id).commands.add(cmd),
      slot: (id, name) => of(id).slots.add(name),
      setting: (id, key) => of(id).settings.add(key),
      /** kind: "collect" | "pipe" | "run" | "first"（调用型） */
      hook: (id, point, kind) => addHook(id, point).add(kind || "collect")
    },
    of,
    /** 插件装载失败/卸载时抹掉它的账（半途失败不该被画成“贡献了”） */
    drop(id) { map.delete(id); },
    summary(id) {
      const e = map.get(id);
      if (!e) return { services: [], hooks: [], commands: [], slots: [], settings: [] };
      return {
        services: [...e.services],
        hooks: [...e.hooks.entries()].map(([point, kinds]) => ({ point, kinds: [...kinds] })),
        commands: [...e.commands],
        slots: [...e.slots],
        settings: [...e.settings]
      };
    }
  };
}

export function createKernel() {
  const bus = createBus(logger);
  const services = createServices(logger);
  const hooks = createHooks(logger);
  const slots = createSlots(logger);
  const commands = createCommands(logger);
  const settings = createSettingsApi();
  const ledger = createLedger();

  for (const h of Object.values(HOOKS)) hooks.declare(h);

  const records = [];          // 装配记录：[{row, plugin, api, status, error, url, disposers}]
  const failedIds = new Set(); // 装载/启动失败的插件，依赖它们的会被连带跳过
  let meta = {};

  /** 记账包装：把某个插件的 api 变成“可被观测的 api”，内核机制本身不变。
   *  track：所有注册动作返回的注销函数都交给它收着，卸载时统一执行。 */
  function instrument(row, track) {
    const id = row.id;
    const rec = ledger.record;

    const svc = {
      ...services,
      register(name, value) { const r = services.register(name, value); rec.service(id, name); return track(r); },
      factory(name, make) { const r = services.factory(name, make); rec.service(id, name); return track(r); }
    };
    const hook = {
      ...hooks,
      declare(point, meta) { return hooks.declare(point, meta); }, // 声明不算贡献
      contribute(point, item, opts) { const r = hooks.contribute(point, item, opts); rec.hook(id, point, "collect"); return track(r); },
      run(point, ...args) { rec.hook(id, point, "run"); return hooks.run(point, ...args); },
      pipe(point, value, ...rest) { rec.hook(id, point, "pipe"); return hooks.pipe(point, value, ...rest); },
      first(point, ...args) { rec.hook(id, point, "first"); return hooks.first(point, ...args); }
    };
    const slot = {
      ...slots,
      bind(name, el) { const r = slots.bind(name, el); if (r !== undefined) rec.slot(id, name); return track(r); },
      mount(name, make, opts) { const r = slots.mount(name, make, opts); if (r !== undefined) rec.slot(id, name); return track(r); }
    };
    const cmd = {
      ...commands,
      register(spec) { const r = commands.register(spec); if (spec && spec.id) rec.command(id, spec.id); return track(r); },
      run(cmdId, arg) { return commands.run(cmdId, arg); } // 调用不算贡献
    };
    const set = {
      ...settings,
      declare(list) {
        const r = settings.declare(list);
        for (const s of list || []) if (s && s.key) rec.setting(id, s.key);
        return track(r);
      }
    };
    return { svc, hook, slot, cmd, set };
  }

  /** 给插件的 api：内核机制（记账包装）+ 常用捷径（kv / prefs / ui / assets / onDispose） */
  function makeApi(row, plugin, disposers) {
    const track = fn => { if (typeof fn === "function") disposers.push(fn); return fn; };
    const own = {
      id: row.id,
      name: plugin.name || row.name || row.id,
      version: row.version || plugin.version || "",
      description: row.description || plugin.description || "",
      imported: !!row.imported,
      config: { ...(row.config || {}) }
    };
    const w = instrument(row, track);
    const ns = k => `hwboard.plugin.${row.id}.${k}`;
    const settingsSvc = () => services.tryGet("store.settings");
    const overlaySvc = () => services.tryGet("ui.overlay");

    return {
      plugin: own,
      config: own.config,
      meta: null, // boot 后填充
      bus: {
        on: (evt, fn, opts) => track(bus.on(evt, fn, opts)),
        off: bus.off,
        emit: bus.emit
      },
      services: w.svc,
      hooks: w.hook,
      slots: w.slot,
      commands: w.cmd,
      settings: w.set,
      /** 插件私有的本机存储（桌面壳 data.json / 浏览器 localStorage），键自动带插件命名空间 */
      kv: {
        get: key => kvGet(ns(key)),
        set: (key, value) => kvSet(ns(key), value),
        remove: key => kvRemove(ns(key))
      },
      /** 读写由 api.settings.declare 声明过的设置项（值由 store.settings 插件持久化） */
      prefs: {
        get: key => { const s = settingsSvc(); return s ? s.get(key) : undefined; },
        set: (key, value) => { const s = settingsSvc(); return s ? s.set(key, value) : undefined; },
        onChange: fn => track(bus.on(EVENTS.SETTINGS_CHANGED, fn))
      },
      /** 浮层与提示的捷径（服务缺席时静默降级，插件不必自己 tryGet） */
      ui: {
        toast: msg => { const t = services.tryGet("ui.toast"); if (t) t(msg); },
        open: (id, node, opts) => { const o = overlaySvc(); return o ? o.open(id, node, opts) : null; },
        close: id => { const o = overlaySvc(); return o ? o.close(id) : false; },
        isOpen: id => { const o = overlaySvc(); return o ? o.isOpen(id) : false; }
      },
      assets: {
        /** 注入样式（字符串或数组），返回撤销函数 */
        styles: css => track(dom.injectStyle(css, row.id))
      },
      /** 注册一个收尾动作：插件卸载时执行（与所有注册动作的注销函数一起） */
      onDispose: fn => track(fn),
      hooksIds: HOOKS,
      events: EVENTS,
      dom, icons,
      logger: {
        info: (...a) => logger.info(`[${row.id}]`, ...a),
        warn: (...a) => logger.warn(`[${row.id}]`, ...a),
        error: (...a) => logger.error(`[${row.id}]`, ...a)
      },
      HOOKS, EVENTS
    };
  }

  function rollback(rec) {
    for (const d of rec.disposers.splice(0).reverse()) {
      try { d(); } catch (err) { logger.warn(`[kernel] 收回 ${rec.row.id} 的贡献时出错`, err); }
    }
    if (rec.url) { try { URL.revokeObjectURL(rec.url); } catch { /* 已失效 */ } rec.url = null; }
  }

  function markFailed(rec, status, error) {
    rec.status = status;
    rec.error = error;
    failedIds.add(rec.row.id);
    ledger.drop(rec.row.id);
    rollback(rec); // 半途失败的插件不该留下半个身子
  }

  /** setup 阶段：注入 assets、解析模块、调用 plugin.setup */
  async function setupRow(row, compiled) {
    const rec = { row, plugin: null, api: null, status: "disabled", error: null, url: null, disposers: [] };
    records.push(rec);
    if (row.enabled === false) return rec;

    // 依赖失败则连带跳过（故障隔离，但保证可解释）
    const missing = (row.requires || []).filter(d => failedIds.has(d));
    if (missing.length) {
      markFailed(rec, "skipped", `依赖失败：${missing.join(", ")}`);
      logger.warn(`[kernel] 跳过 ${row.id}：${rec.error}`);
      return rec;
    }

    try {
      const assets = row.assets || {};
      for (const css of assets.styles || []) loadStyle(css);
      for (const js of assets.scripts || []) await loadScript(js);

      const { plugin, url } = compiled || await resolveModule(row);
      if (!plugin || !plugin.id) throw new Error("模块必须 default 导出含 id 的插件对象");
      if (plugin.id !== row.id) throw new Error(`插件 id 不一致：清单 ${row.id} vs 模块 ${plugin.id}`);

      rec.plugin = plugin;
      rec.url = url;
      rec.api = makeApi(row, plugin, rec.disposers);
      if (typeof plugin.setup === "function") await plugin.setup(rec.api);
      if (plugin.styles) rec.api.assets.styles(plugin.styles); // .hmwk 自带的内联样式
      rec.status = "setup";
    } catch (err) {
      markFailed(rec, "failed", err && err.message ? err.message : String(err));
      logger.error(`[kernel] 插件 ${row.id} 装载失败`, err);
    }
    return rec;
  }

  /** start 阶段：全部插件 setup 完之后统一启动（此时服务与扩展点都已就位） */
  async function startRecord(rec) {
    try {
      if (typeof rec.plugin.start === "function") await rec.plugin.start(rec.api);
      rec.status = "running";
    } catch (err) {
      markFailed(rec, "failed", err && err.message ? err.message : "start 抛错");
      logger.error(`[kernel] 插件 ${rec.row.id} 启动失败`, err);
    }
  }

  function statusOf(rec) {
    const row = rec.row;
    return {
      id: row.id,
      name: rec.plugin ? rec.plugin.name || row.name || row.id : row.name || row.id,
      status: rec.status,
      error: rec.error || null,
      enabled: row.enabled !== false,
      manifestEnabled: row.manifestEnabled !== false,
      order: row.order ?? 100,
      module: row.module || "",
      requires: row.requires || [],
      optional: row.optional || [],
      config: row.config || {},
      imported: !!row.imported,
      version: row.version || "",
      description: row.description || "",
      fileName: row.fileName || "",
      contributions: ledger.summary(row.id)
    };
  }

  /** 当前装配快照（APP_READY / PLUGINS_CHANGED 的参数，也是 ui.plugins 的数据源） */
  function snapshot() {
    return { meta, plugins: records.map(r => r.row), status: records.map(statusOf) };
  }

  /** 热卸载：先跑插件自己的 dispose，再按相反顺序收回它注册的一切 */
  async function unloadPlugin(id) {
    const i = records.findIndex(r => r.row.id === id);
    if (i < 0) return false;
    const rec = records[i];
    records.splice(i, 1);
    failedIds.delete(id);
    if (rec.plugin && typeof rec.plugin.dispose === "function") {
      try { await rec.plugin.dispose(rec.api); }
      catch (err) { logger.warn(`[kernel] 插件 ${id} 的 dispose 抛错`, err); }
    }
    rollback(rec);
    ledger.drop(id);
    bus.emit(EVENTS.PLUGINS_CHANGED, snapshot());
    return true;
  }

  /** 热装载一行清单（已存在同 id 则先卸载），并把它碰过的插槽重排一次 */
  async function loadPlugin(row, compiled) {
    if (records.some(r => r.row.id === row.id)) await unloadPlugin(row.id);
    const rec = await setupRow(row, compiled);
    if (rec.status === "setup") await startRecord(rec);
    for (const id of ledger.summary(row.id).slots) slots.flush(id);
    bus.emit(EVENTS.PLUGINS_CHANGED, snapshot());
    return rec;
  }

  /** 导入一个 .hmwk：编译校验 -> 存本机 -> 热装载。装不上就不留痕。 */
  async function importHmwk(source, fileName = "") {
    const text = String(source == null ? "" : source);
    if (!text.trim()) throw new Error("文件内容为空");
    const compiled = await compileSource(text);
    const { plugin, url } = compiled;
    const revoke = () => { try { URL.revokeObjectURL(url); } catch { /* 已失效 */ } };

    const existing = records.find(r => r.row.id === plugin.id);
    if (existing && !existing.row.imported) {
      revoke();
      throw new Error(`id 与内置插件冲突：${plugin.id}`);
    }
    const prev = readImported()[plugin.id] || null; // 升级失败时退回这一版
    // 重新导入 = 重新启用：清掉运行时层里对它的旧改写
    const layer = readRuntimeLayer();
    if (layer.plugins && layer.plugins[plugin.id]) {
      delete layer.plugins[plugin.id];
      writeRuntimeLayer(layer);
    }
    const row = rowFromPlugin(plugin, { source: text, fileName, importedAt: new Date().toISOString() });
    if (!saveImported(row.id, row)) {
      revoke();
      throw new Error("无法把插件保存到本机（存储空间不足？）");
    }

    const rec = await loadPlugin(row, compiled);
    if (rec.status !== "running") {
      const why = rec.error || `插件 ${row.id} 装载失败`;
      await unloadPlugin(row.id); // 不留半个插件
      if (prev && typeof prev.source === "string") {
        // 升级失败：退回升级前的版本，别把本来能用的插件一起弄丢
        saveImported(row.id, prev);
        const back = await loadPlugin(prev);
        if (back.status !== "running") { await unloadPlugin(row.id); removeImported(row.id); }
      } else {
        removeImported(row.id);
      }
      throw new Error(why);
    }
    return { id: row.id, name: row.name, version: row.version, replaced: !!existing };
  }

  /** 移除一个导入的插件：热卸载 + 从本机删掉源码 + 清掉运行时层残留 */
  async function removePlugin(id) {
    const rec = records.find(r => r.row.id === id);
    if (!rec || !rec.row.imported) throw new Error("只能移除导入的插件");
    await unloadPlugin(id);
    removeImported(id);
    const layer = readRuntimeLayer();
    if (layer.plugins && layer.plugins[id]) {
      delete layer.plugins[id];
      writeRuntimeLayer(layer);
    }
    bus.emit(EVENTS.PLUGINS_CHANGED, snapshot());
    return true;
  }

  services.register("kernel.plugins", {
    import: importHmwk,
    remove: removePlugin,
    load: loadPlugin,
    unload: unloadPlugin,
    list: () => snapshot(),
    imported: () => readImported()
  });

  async function boot(opts = {}) {
    slots.bindAll(document); // 先绑定壳页面插槽，插件 setup/start 期间直接往里贡献
    const cfg = await loadConfig(opts);
    meta = cfg.meta || {};
    const ordered = topoSort(cfg.rows);
    for (const row of ordered) await setupRow(row);
    for (const rec of records) if (rec.status === "setup") await startRecord(rec);

    const info = snapshot();
    for (const r of records) if (r.api) r.api.meta = info.meta;

    slots.flushAll(); // 所有贡献就位后，一次性渲染各插槽
    bus.emit(EVENTS.APP_READY, info);
    return info;
  }

  return {
    bus, services, hooks, slots, commands, settings, ledger,
    boot, loadPlugin, unloadPlugin, importHmwk, removePlugin, snapshot,
    HOOKS, EVENTS, logger
  };
}
