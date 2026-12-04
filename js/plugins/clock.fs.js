/* 插件：全屏时钟壳。
 * 本身只做“时钟页”（大号时间 + 日期 + 星期 + 浏览器全屏同步）；
 * 倒计时 / 秒表 / 闹钟 / 世界时钟都是挂在 clock.fs.tabs 扩展点上的标签页插件。 */
import { h, pad2 } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";
import { get as kvGet, set as kvSet } from "../core/kv.js";

const TAB_STORE_KEY = "hwboard.clock.tab";
const WEEK_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export default {
  id: "clock.fs",
  name: "全屏时钟壳",
  setup(api) {
    api.settings.declareGroup("clock", { title: "时钟", order: 20 });
    api.settings.declare([
      { key: "fsDate", group: "clock", label: "全屏显示日期", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "fsWeek", group: "clock", label: "全屏显示星期", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "colonBlink", group: "clock", label: "秒数冒号闪烁", control: "switch", default: false,
        validate: v => typeof v === "boolean" ? v : false },
      { key: "clockWeight", group: "clock", label: "数字字重", control: "segment",
        default: "bold", options: [["normal", "常规"], ["bold", "加粗"]],
        validate: v => /^(normal|bold)$/.test(String(v)) ? String(v) : "bold" },
      { key: "fsBg", group: "clock", label: "全屏背景", control: "segment",
        default: "theme", options: [["theme", "跟随主题"], ["black", "纯黑"], ["white", "纯白"]],
        validate: v => /^(theme|black|white)$/.test(String(v)) ? String(v) : "theme" }
    ]);

    const s = key => api.services.get("store.settings").get(key);
    const overlay = () => api.services.get("ui.overlay");

    /* ---- 内置“时钟”标签页 ---- */
    const hm = h("span", { class: "fs-hm" }, "--:--");
    const sec = h("span", { class: "fs-sec" }, ":--");
    const mer = h("span", { class: "fs-mer" });
    const dateEl = h("div", { class: "fs-date" }, "—");
    const weekEl = h("div", { class: "fs-week" }, "—");
    const clockPanel = h("div", { class: "fs-panel show", "data-panel": "clock" }, [
      h("div", { class: "fs-time" }, [hm, sec, mer]), dateEl, weekEl
    ]);

    const tabsBox = h("div", { class: "fs-tabs", role: "tablist", "aria-label": "时钟模式" });
    const panelsBox = h("div", { class: "fs-panels" }, [clockPanel]);
    const toolsBox = h("div", { class: "fs-tools" });
    const hint = h("div", { class: "fs-hint",
      html: '按 <kbd>Esc</kbd> 退出 · <kbd>1</kbd>–<kbd>5</kbd> 切换 · <kbd>空格</kbd> 开始/暂停' });
    const page = h("div", { class: "fs-clock", role: "dialog", "aria-modal": "true", "aria-label": "时钟" },
      [tabsBox, toolsBox, panelsBox, hint]);

    /* ---- 标签页模型：内置 clock + 扩展点贡献 ---- */
    let tabs = [];        // [{id, title, panel, tick?, onShow?, spaceRun?}]
    let current = "clock";

    function addTab(tab) {
      tabs.push(tab);
      const btn = h("button", { type: "button", role: "tab", "data-tab": tab.id, "aria-selected": "false" }, tab.title);
      btn.addEventListener("click", () => setTab(tab.id));
      tabsBox.appendChild(btn);
      if (tab.panel) panelsBox.appendChild(tab.panel);
      return btn;
    }

    function setTab(name) {
      const target = tabs.find(t => t.id === name) ? name : "clock";
      current = target;
      kvSet(TAB_STORE_KEY, target);
      tabsBox.querySelectorAll("button").forEach(b =>
        b.setAttribute("aria-selected", b.getAttribute("data-tab") === target ? "true" : "false"));
      panelsBox.querySelectorAll(".fs-panel").forEach(p =>
        p.classList.toggle("show", p.getAttribute("data-panel") === target));
      const tab = tabs.find(t => t.id === target);
      if (tab && tab.onShow) { try { tab.onShow(); } catch (err) { api.logger.warn(err); } }
    }

    /** 让标签页跟上扩展点的现状（热导入/移除插件后调用） */
    function syncTabs() {
      const wanted = api.hooks.collect(HOOKS.FS_TABS);
      for (const t of [...tabs]) {
        if (t.id === "clock" || wanted.some(w => w.id === t.id)) continue;
        tabs.splice(tabs.indexOf(t), 1);
        const btn = tabsBox.querySelector(`[data-tab="${t.id}"]`);
        if (btn) btn.remove();
        if (t.panel) t.panel.remove();
      }
      for (const tab of wanted) if (!tabs.some(t => t.id === tab.id)) addTab(tab);
      if (!tabs.some(t => t.id === current)) setTab("clock");
    }

    /* ---- 大时钟刷新 ---- */
    function updateFsClock() {
      if (!overlay().isOpen("clock.fs")) return;
      const d = new Date();
      let hh = d.getHours();
      const mm = d.getMinutes(), ss = d.getSeconds();
      let suffix = "";
      if (!s("clock24")) {
        suffix = hh < 12 ? "AM" : "PM";
        hh = hh % 12;
        if (hh === 0) hh = 12;
      }
      // 冒号闪烁：奇数秒换 figure space 占位，避免跳动
      const sep = s("colonBlink") && ss % 2 === 1 ? "\u2007" : ":";
      hm.textContent = pad2(hh) + sep + pad2(mm);
      sec.textContent = sep + pad2(ss);
      mer.textContent = suffix;
      dateEl.textContent = d.getFullYear() + " 年 " + (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
      weekEl.textContent = WEEK_CN[d.getDay()];
    }

    function applyFsAttrs() {
      page.setAttribute("data-bg", s("fsBg"));
      page.setAttribute("data-weight", s("clockWeight"));
    }

    /* ---- 心跳：开着才跑 ---- */
    let tick = null;
    function startTick() {
      if (tick) clearInterval(tick);
      tick = setInterval(() => {
        updateFsClock();
        const tab = tabs.find(t => t.id === current);
        if (tab && tab.tick) { try { tab.tick(); } catch (err) { api.logger.warn(err); } }
      }, 250);
    }
    function stopTick() {
      if (tick) { clearInterval(tick); tick = null; }
    }

    /* ---- 开 / 关 ---- */
    function isOpen() { return overlay().isOpen("clock.fs"); }

    function openFs() {
      // 全屏时钟是独立界面：先收起其它编辑浮层，避免层层叠加（响铃除外，它在最上层）
      ["settings", "editor.latex", "editor.md", "viewer.image"].forEach(id => overlay().close(id));
      applyFsAttrs();
      overlay().open("clock.fs", page);
      document.body.classList.add("fs-open");
      updateFsClock();
      setTab(current);
      startTick();
      // 请求浏览器真全屏（失败也不影响页面内全屏效果）
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      } catch {}
    }

    function closeFs() {
      const ring = api.services.tryGet("clock.ring");
      if (ring) ring.hide();
      overlay().close("clock.fs");
      document.body.classList.remove("fs-open");
      stopTick();
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {}
    }

    /* ---- 交互 ---- */
    const gearBtn = h("button", { class: "icon-btn", type: "button", title: "时钟设置", "aria-label": "时钟设置" });
    gearBtn.innerHTML = iconMarkup("gear", { viewBox: "0 0 20 20" });
    gearBtn.addEventListener("click", () => api.commands.run("settings.open"));
    const closeBtn = h("button", { class: "icon-btn", type: "button", title: "退出全屏（Esc）", "aria-label": "退出全屏" });
    closeBtn.innerHTML = iconMarkup("collapse", { viewBox: "0 0 20 20" });
    closeBtn.addEventListener("click", closeFs);
    toolsBox.append(gearBtn, closeBtn);

    page.addEventListener("click", ev => { if (ev.target === page) closeFs(); });

    // 浏览器退出全屏（Esc / F11）时同步收起页面内全屏
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && isOpen()) closeFs();
    });

    api.bus.on(EVENTS.SETTINGS_CHANGED, ({ key }) => {
      if (!isOpen()) return;
      if (key === "fsBg" || key === "clockWeight") applyFsAttrs();
      if (key === "clock24" || key === "colonBlink") updateFsClock();
    });

    /* ---- 命令 ---- */
    api.commands.register({
      id: "clock.fs.toggle", title: "全屏时钟（开/关）", icon: "expand",
      run: () => (isOpen() ? closeFs() : openFs()),
      keybind: { combo: "f", label: "F" }
    });
    api.commands.register({ id: "clock.fs.open", title: "进入全屏时钟", run: openFs });
    api.commands.register({ id: "clock.fs.close", title: "退出全屏时钟", run: closeFs });

    /* ---- 时钟应用共享状态（沿用旧存储键 hwboard.clock；各标签页插件读写自己的字段） ---- */
    const CLOCK_APP_KEY = "hwboard.clock";
    function readApp() {
      return kvGet(CLOCK_APP_KEY) || {};
    }
    let appState = null;
    function appObj() {
      if (!appState) {
        appState = readApp();
        if (!Array.isArray(appState.alarms)) appState.alarms = [];
        if (!Array.isArray(appState.world)) appState.world = [];
        if (typeof appState.cdTotal !== "number" || appState.cdTotal <= 0 || appState.cdTotal > 359999) appState.cdTotal = 300;
      }
      return appState;
    }
    function writeApp() {
      const o = appObj();
      const cur = readApp();
      kvSet(CLOCK_APP_KEY, { ...cur, tab: current, cdTotal: o.cdTotal, alarms: o.alarms, world: o.world });
    }

    api.services.register("clock.fs.state", { read: appObj, save: writeApp });

    api.services.register("clock.fs", {
      isOpen, open: openFs, close: closeFs, setTab, syncTabs,
      currentTab: () => current,
      /** 标签页贡献通道 */
      addTab
    });

    // 内置 clock 面板要排在贡献标签之前：先建按钮
    api.bus.on(api.events.APP_READY, () => {
      const saved = kvGet(TAB_STORE_KEY);
      current = tabs.some(t => t.id === saved) ? saved : "clock";
      // 1-5 与空格命令（对应当前标签列表）
      ["1", "2", "3", "4", "5"].forEach((k, i) => {
        const tab = tabs[i];
        if (!tab) return;
        api.commands.register({
          id: "clock.fs.tab." + tab.id, title: "切到" + tab.title,
          run: () => setTab(tab.id),
          keybind: { combo: k, label: k, when: () => isOpen() }
        });
      });
      api.commands.register({
        id: "clock.fs.space", title: "开始/暂停（当前标签页）",
        run: () => {
          const tab = tabs.find(t => t.id === current);
          if (tab && tab.spaceRun) { try { tab.spaceRun(); } catch (err) { api.logger.warn(err); } }
        },
        keybind: { combo: " ", label: "空格", when: () => isOpen() }
      });
    });
  },
  start(api) {
    const fs = api.services.get("clock.fs");
    // 内置时钟页的按钮先建（顺序：clock, 然后各贡献标签）
    fs.addTab({ id: "clock", title: "时钟", panel: null, tick: () => {} });
    // 把已贡献但尚未建按钮的标签页补齐
    for (const tab of api.hooks.collect(HOOKS.FS_TABS)) {
      fs.addTab(tab);
    }
    // 热导入/移除插件后，标签页跟着增删（不用重载）
    api.bus.on(api.events.PLUGINS_CHANGED, () => fs.syncTabs());
  }
};
