/* 插件：插件管理卡片（可视化装配台）。
 * 它把内核装配结果画成可读的卡片：状态、依赖、以及每个插件在装配期真正贡献了什么
 * （服务键 / 钩子 / 命令 / 槽位 / 设置项）——这些数字来自内核账本（kernel.ledger），
 * 本插件不认识任何一个具体插件。
 *
 * 两个视图：
 *   - 卡片视图：按 order 分组的卡片，点卡片看详情；
 *   - 依赖视图：按 requires 连线，一眼看出关掉谁会打断谁的服务供给。
 *
 * 启停不写文件：落到本机“运行时层”（桌面壳 data.json / 浏览器 localStorage），由 loader 作为最后一层 patch 生效，
 * 与 config/layers/*.json 同一套语义。改动需重载页面才生效（装配只在启动时发生），
 * 所以卡片会明确告诉用户“需要重载”，并给出受影响的连带清单。
 * 导入 .hmwk 则是立即生效的热装载：源码存在本机，移除时热卸载，都不必重载。 */
import { h } from "../core/dom.js";
import { iconMarkup, registerIcon } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";
import { readRuntimeLayer, writeRuntimeLayer, RUNTIME_LAYER_KEY } from "../core/loader.js";

/* 状态 -> 文案与色调（状态本身由内核给出，这里只做投影） */
const STATE = {
  running: { label: "运行中", tone: "ok" },
  setup: { label: "已装配", tone: "warn" },
  failed: { label: "装载失败", tone: "bad" },
  skipped: { label: "连带跳过", tone: "mute" },
  disabled: { label: "已停用", tone: "off" }
};

const KIND_LABEL = {
  collect: "贡献",
  pipe: "改写",
  run: "监听",
  first: "匹配"
};

export default {
  id: "ui.plugins",
  name: "插件管理卡片",
  setup(api) {
    /* ---- 图标：插件（拼图块），本插件自给自足，不占内核图标表 ---- */
    registerIcon("plugins", { viewBox: "0 0 20 20", markup:
      `<path d="M3.6 8.2h2.1a2.1 2.1 0 1 0 0-4.2H3.6v9.4a2.2 2.2 0 0 0 2.2 2.2h9.4v-2.1a2.1 2.1 0 1 1 0-4.2v-2.1H5.8a2.2 2.2 0 0 1-2.2-2.2"
         stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>` });

    /* ---- 运行时状态 ---- */
    let info = null;              // boot 结果快照
    let view = "cards";           // cards | graph
    let query = "";
    let filter = "all";           // all | running | off | problem
    let selected = null;          // 选中的插件 id（详情面板）
    let pending = null;           // 未落盘的重载待办：{ off:Set, on:Set }
    let runtime = readRuntimeLayer();

    const overlay = () => api.services.get("ui.overlay");
    const toast = msg => { const t = api.services.tryGet("ui.toast"); if (t) t(msg); };
    const kp = () => api.services.get("kernel.plugins");

    /* ---- DOM 骨架 ---- */
    const searchInput = h("input", { type: "search", class: "plg-search", placeholder: "搜索 id / 名称 / 服务键 / 命令…", spellcheck: "false" });
    const tabsBox = h("div", { class: "plg-tabs", role: "tablist" });
    const filterBox = h("div", { class: "plg-filters", role: "group", "aria-label": "筛选" });
    const statsBox = h("div", { class: "plg-stats" });
    const listBox = h("div", { class: "plg-list", role: "list" });
    const detailBox = h("aside", { class: "plg-detail", "aria-live": "polite" });
    const body = h("div", { class: "plg-body" }, [listBox, detailBox]);

    const reloadBtn = h("button", { class: "btn primary", type: "button", hidden: true }, "重载以生效");
    const resetBtn = h("button", { class: "btn ghost", type: "button" }, "全部恢复默认");
    const closeBtn = h("button", { class: "icon-btn", type: "button", title: "关闭（Esc）", "aria-label": "关闭" });
    closeBtn.innerHTML = iconMarkup("close", {});

    /* 热导入：选一个 .hmwk 文件 -> 内核编译、存本机、立即装载 */
    const fileInput = h("input", { type: "file", accept: ".hmwk", hidden: true });
    const importBtn = h("button", { class: "btn ghost", type: "button", title: "导入 .hmwk 插件文件（立即生效）" });
    importBtn.insertAdjacentHTML("afterbegin", iconMarkup("plus", {}));
    importBtn.appendChild(h("span", {}, "导入 .hmwk"));

    const modal = h("div", { class: "plg-modal", role: "dialog", "aria-modal": "true", "aria-label": "插件管理" }, [
      h("div", { class: "plg-card" }, [
        h("div", { class: "plg-head" }, [
          h("div", { class: "plg-title" }, [
            h("span", { class: "plg-mark", html: iconMarkup("plugins", {}) }),
            h("div", {}, [
              h("div", { class: "ttl" }, "插件管理"),
              h("div", { class: "hint" }, "装配结果的可视化：状态、依赖、贡献点；启停需重载，导入 .hmwk 立即生效")
            ])
          ]),
          h("span", { class: "grow" }),
          importBtn, fileInput, closeBtn
        ]),
        h("div", { class: "plg-toolbar" }, [searchInput, tabsBox, filterBox]),
        statsBox,
        body,
        h("div", { class: "plg-foot" }, [
          h("span", { class: "plg-note" }, "启停写入本机运行时层，需重载页面生效；导入与移除立即生效"),
          h("span", { class: "grow" }),
          resetBtn, reloadBtn
        ])
      ])
    ]);

    /* ---- 打开 / 关闭 ---- */
    function open() {
      if (!info) { toast("插件信息尚未就绪"); return; }
      build();
      overlay().open("plugins", modal);
    }
    function close() { overlay().close("plugins"); }
    function isOpen() { return overlay().isOpen("plugins"); }

    modal.addEventListener("mousedown", ev => { if (ev.target === modal) close(); });
    closeBtn.addEventListener("click", close);
    reloadBtn.addEventListener("click", () => location.reload());
    resetBtn.addEventListener("click", () => {
      runtime = { plugins: {} };
      writeRuntimeLayer(runtime);
      pending = null;
      toast("已恢复清单默认装配，重载后生效");
      reloadBtn.hidden = false;
      build();
    });

    /* ---- 热导入 / 移除 ---- */
    async function importFile(file) {
      try {
        const r = await kp().import(await file.text(), file.name);
        selected = r.id;
        toast(`已导入 ${r.name}${r.replaced ? "（已覆盖旧版本）" : ""}`);
        build();
      } catch (err) {
        toast("导入失败：" + (err && err.message ? err.message : String(err)));
      }
    }

    async function removeImported(id) {
      if (!window.confirm(`移除导入的插件 ${id}？它的源码会从本机删除。`)) return;
      try {
        await kp().remove(id);
        selected = null;
        toast("已移除 " + id);
        build();
      } catch (err) {
        toast("移除失败：" + (err && err.message ? err.message : String(err)));
      }
    }

    importBtn.addEventListener("click", () => { fileInput.value = ""; fileInput.click(); });
    fileInput.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      if (f) importFile(f);
    });

    searchInput.addEventListener("input", () => { query = searchInput.value.trim().toLowerCase(); paintList(); });
    modal.addEventListener("keydown", ev => { if (ev.key === "Escape") close(); });

    /* ================= 数据层 ================= */

    const byId = id => (info.status || []).find(s => s.id === id) || null;

    /** 谁硬依赖 target（含间接）——停用后它们会失去这个服务，降级运行 */
    function dependentsOf(id, acc = new Set()) {
      for (const s of info.status || []) {
        if (acc.has(s.id) || s.id === id) continue;
        if ((s.requires || []).includes(id)) { acc.add(s.id); dependentsOf(s.id, acc); }
      }
      return acc;
    }

    /** 某个插件是否被运行时层显式改写过 */
    function overridden(id) {
      return Object.prototype.hasOwnProperty.call(runtime.plugins || {}, id);
    }

    /** 计划中的状态（把 pending 改动算进去），用于即时反馈 */
    function plannedEnabled(id) {
      const p = pending;
      if (p && p.off.has(id)) return false;
      if (p && p.on.has(id)) return true;
      const s = byId(id);
      return s ? s.enabled : false;
    }

    /** 当前（含待生效改动）已经失去某个硬依赖的插件集合。
     * 注意内核语义（README「失败隔离」）：停用依赖并不会连带跳过依赖者，
     * 依赖者照常运行，只是在调用缺失服务时降级告警。所以这里是“受影响”，不是“被跳过”。 */
    function plannedAffected() {
      const out = new Set();
      for (const s of info.status || []) {
        if (!plannedEnabled(s.id)) continue;
        const lost = (s.requires || []).some(r => byId(r) && !plannedEnabled(r));
        if (lost) out.add(s.id);
      }
      return out;
    }

    function markPending(id, enable) {
      if (!pending) pending = { off: new Set(), on: new Set() };
      pending.off.delete(id); pending.on.delete(id);
      const s = byId(id);
      const base = s ? s.enabled : false;
      if (enable !== base) (enable ? pending.on : pending.off).add(id);

      // 落到运行时层（只写布尔 enabled，其余沿用清单）
      const layer = { plugins: { ...(runtime.plugins || {}) } };
      const entry = { ...(layer.plugins[id] || {}) };
      entry.enabled = enable;
      layer.plugins[id] = entry;
      runtime = layer;
      writeRuntimeLayer(runtime);

      const hasWork = pending.off.size + pending.on.size > 0;
      reloadBtn.hidden = !hasWork;
      build();
    }

    /* ================= 统计条 ================= */

    function paintStats() {
      const all = info.status || [];
      const run = all.filter(s => s.status === "running").length;
      const off = all.filter(s => s.status === "disabled").length;
      const bad = all.filter(s => s.status === "failed" || s.status === "skipped").length;
      const svc = api.services.keys().length;
      const cmds = api.commands.list().length;
      const hooks = new Set(all.flatMap(s => (s.contributions && s.contributions.hooks || []).map(x => x.point))).size;
      const skipped = plannedAffected();

      statsBox.textContent = "";
      const chip = (k, v, tone) => h("span", { class: "plg-chip " + (tone || "") }, [
        h("b", {}, String(v)), h("span", {}, k)
      ]);
      const chips = [
        chip("运行中", run, "ok"),
        chip("已停用", off, off ? "off" : ""),
        bad ? chip("有问题", bad, "bad") : null,
        chip("服务键", svc),
        chip("命令", cmds),
        chip("扩展点", hooks),
        skipped.size ? chip("依赖缺失", skipped.size, "warn") : null
      ];
      for (const c of chips) if (c) statsBox.appendChild(c);
    }

    /* ================= 卡片视图 ================= */

    function matches(s) {
      if (filter === "running" && s.status !== "running") return false;
      if (filter === "off" && s.enabled) return false;
      if (filter === "problem" && s.status !== "failed" && s.status !== "skipped") return false;
      if (!query) return true;
      const c = s.contributions || {};
      const hay = [
        s.id, s.name, s.module, s.error || "",
        ...(s.requires || []),
        ...(c.services || []),
        ...(c.commands || []),
        ...(c.slots || []),
        ...(c.settings || []),
        ...(c.hooks || []).map(x => x.point)
      ].join(" ").toLowerCase();
      return hay.includes(query);
    }

    function cardFor(s) {
      const c = s.contributions || {};
      const state = STATE[s.status] || STATE.disabled;
      const planned = plannedEnabled(s.id);
      const skipped = plannedAffected();
      const willSkip = skipped.has(s.id);
      const changed = overridden(s.id);

      const el = h("div", {
        class: "plg-item" + (selected === s.id ? " sel" : "") + (planned ? "" : " off") + (willSkip ? " will-skip" : ""),
        role: "listitem", tabindex: "0", "data-id": s.id
      });

      /* 头：名称 + id + 状态 + 开关（一行排布，开关不单独占行） */
      const head = h("div", { class: "plg-item-head" }, [
        h("div", { class: "plg-name" }, [
          h("span", { class: "nm" }, s.name),
          h("span", { class: "id" }, s.id)
        ]),
        h("span", { class: "plg-state " + (willSkip ? "mute" : state.tone) }, willSkip ? "依赖缺失" : state.label)
      ]);

      /* 贡献点小徽章：只显示数量，详情里展开 */
      const badges = h("div", { class: "plg-badges" });
      const addBadge = (n, label, tone) => {
        if (!n) return;
        badges.appendChild(h("span", { class: "plg-badge " + (tone || "") }, [h("b", {}, String(n)), h("span", {}, label)]));
      };
      addBadge((c.services || []).length, "服务");
      addBadge((c.hooks || []).length, "钩子");
      addBadge((c.commands || []).length, "命令");
      addBadge((c.slots || []).length, "槽位");
      addBadge((c.settings || []).length, "设置");
      if (!badges.children.length) badges.appendChild(h("span", { class: "plg-badge empty" }, "纯消费型"));

      /* 依赖行 */
      const deps = h("div", { class: "plg-deps" });
      for (const r of s.requires || []) {
        const t = byId(r);
        deps.appendChild(h("span", {
          class: "plg-dep" + (t && !plannedEnabled(t.id) ? " broken" : ""),
          title: t ? t.name : r
        }, r));
      }
      for (const r of s.optional || []) deps.appendChild(h("span", { class: "plg-dep soft", title: "软依赖（只影响排序）" }, r));

      /* 开关：放在头部右侧，与状态并排 */
      const sw = h("button", {
        class: "sw2", role: "switch", type: "button",
        "aria-checked": planned ? "true" : "false",
        "aria-label": (planned ? "停用 " : "启用 ") + s.id,
        title: planned ? "停用（重载后生效）" : "启用（重载后生效）"
      });
      sw.addEventListener("click", ev => {
        ev.stopPropagation();
        markPending(s.id, !planned);
        toast((planned ? "已停用 " : "已启用 ") + s.id + " · 重载后生效");
      });
      head.appendChild(sw);

      /* 第二行：徽章 + 依赖 + 运行时改写标记 */
      const metaRow = h("div", { class: "plg-item-meta" }, [
        badges,
        deps.children.length ? h("span", { class: "plg-arrow", title: "依赖" }, "←") : null,
        deps.children.length ? deps : null,
        s.imported ? h("span", { class: "plg-tag imp", title: s.fileName || "" }, "已导入") : null,
        changed ? h("span", { class: "plg-tag" }, "运行时改写") : null
      ]);

      el.append(head, metaRow);

      if (s.error) el.appendChild(h("div", { class: "plg-err", title: s.error }, s.error));

      el.addEventListener("click", () => { selected = s.id; build(); });
      el.addEventListener("keydown", ev => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); selected = s.id; build(); }
      });
      return el;
    }

    function paintList() {
      listBox.textContent = "";
      const all = (info.status || []).slice().sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
      const shown = all.filter(matches);

      if (!shown.length) {
        listBox.appendChild(h("div", { class: "plg-empty" }, "没有匹配的插件"));
        return;
      }

      // 按 order 每 10 一档分组，让装配顺序看得见
      let group = null, groupEl = null;
      for (const s of shown) {
        const band = Math.floor((s.order ?? 100) / 10) * 10;
        if (band !== group) {
          group = band;
          groupEl = h("div", { class: "plg-group" }, [
            h("div", { class: "plg-group-head" }, [
              h("span", { class: "band" }, "order " + band + "+"),
              h("span", { class: "count" }, shown.filter(x => Math.floor((x.order ?? 100) / 10) * 10 === band).length + " 个")
            ])
          ]);
          listBox.appendChild(groupEl);
        }
        groupEl.appendChild(cardFor(s));
      }
    }

    /* ================= 依赖视图 ================= */

    function paintGraph() {
      listBox.textContent = "";
      const all = (info.status || []).slice().sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
      const skipped = plannedAffected();

      const wrap = h("div", { class: "plg-graph" });
      const legend = h("div", { class: "plg-legend" }, [
        h("span", { class: "lg ok" }, "运行中"),
        h("span", { class: "lg warn" }, "依赖缺失"),
        h("span", { class: "lg mute" }, "失去依赖"),
        h("span", { class: "lg off" }, "已停用"),
        h("span", { class: "lg note" }, "线 = requires（实线） / optional（虚线）")
      ]);
      wrap.appendChild(legend);

      const rows = h("div", { class: "plg-rows" });
      for (const s of all) {
        if (query && !matches(s)) continue;
        const state = STATE[s.status] || STATE.disabled;
        const on = plannedEnabled(s.id);
        const broken = (s.requires || []).filter(r => { const t = byId(r); return t && !plannedEnabled(t.id); });

        const row = h("div", {
          class: "plg-row" + (on ? "" : " off") + (skipped.has(s.id) ? " will-skip" : ""),
          tabindex: "0"
        });
        row.appendChild(h("span", { class: "band" }, String(s.order ?? 100)));
        row.appendChild(h("span", { class: "dot " + (skipped.has(s.id) ? "mute" : state.tone) }));
        row.appendChild(h("span", { class: "id" }, s.id));

        const edges = h("span", { class: "edges" });
        for (const r of s.requires || []) {
          const t = byId(r);
          edges.appendChild(h("span", {
            class: "edge" + (t && !plannedEnabled(t.id) ? " broken" : ""),
            title: "requires " + r
          }, r));
        }
        for (const r of s.optional || []) {
          edges.appendChild(h("span", { class: "edge soft", title: "optional " + r }, r));
        }
        if (!edges.children.length) edges.appendChild(h("span", { class: "edge none" }, "无依赖"));
        row.appendChild(edges);

        const sw = h("button", {
          class: "sw2", role: "switch", type: "button",
          "aria-checked": on ? "true" : "false", "aria-label": (on ? "停用 " : "启用 ") + s.id
        });
        sw.addEventListener("click", ev => { ev.stopPropagation(); markPending(s.id, !on); });
        row.appendChild(sw);
        if (broken.length) row.appendChild(h("span", { class: "plg-state warn" }, "缺 " + broken.length));

        row.addEventListener("click", () => { selected = s.id; build(); });
        rows.appendChild(row);
      }
      wrap.appendChild(rows);
      listBox.appendChild(wrap);
    }

    /* ================= 详情面板 ================= */

    function paintDetail() {
      detailBox.textContent = "";
      const s = selected ? byId(selected) : null;
      if (!s) {
        detailBox.appendChild(h("div", { class: "plg-detail-empty" }, [
          h("span", { html: iconMarkup("plugins", {}) }),
          h("p", {}, "选一个插件，看它在装配期到底贡献了什么。")
        ]));
        return;
      }

      const c = s.contributions || {};
      const state = STATE[s.status] || STATE.disabled;
      const skipped = plannedAffected();
      const on = plannedEnabled(s.id);

      /* 可滚内容区 */
      const scroll = h("div", { class: "plg-detail-scroll" });

      scroll.appendChild(h("div", { class: "plg-detail-head" }, [
        h("div", { class: "plg-name" }, [h("span", { class: "nm" }, s.name), h("span", { class: "id" }, s.id)]),
        h("span", { class: "plg-state " + (skipped.has(s.id) ? "mute" : state.tone) },
          skipped.has(s.id) ? "依赖缺失" : state.label)
      ]));

      const meta = h("dl", { class: "plg-meta" });
      const put = (k, v) => { if (v == null || v === "") return; meta.append(h("dt", {}, k), h("dd", {}, String(v))); };
      put("装配顺序", s.order);
      put("模块", s.module);
      if (s.imported) put("来源", "本机导入的 .hmwk" + (s.fileName ? "（" + s.fileName + "）" : ""));
      put("版本", s.version);
      put("说明", s.description);
      put("清单默认", s.manifestEnabled ? "启用" : "停用");
      put("当前", on ? "启用" : "停用");
      if (overridden(s.id)) put("运行时层", JSON.stringify((runtime.plugins || {})[s.id] || {}));
      put("硬依赖", (s.requires || []).join("、") || "无");
      put("软依赖", (s.optional || []).join("、") || "无");
      if (s.config && Object.keys(s.config).length) put("行配置", JSON.stringify(s.config));
      scroll.appendChild(meta);

      const sect = (title, nodes, emptyText) => {
        const box = h("div", { class: "plg-sect" });
        box.appendChild(h("h5", {}, [h("span", {}, title), h("b", {}, String(nodes.length))]));
        if (!nodes.length) box.appendChild(h("div", { class: "plg-none" }, emptyText));
        else nodes.forEach(n => box.appendChild(n));
        scroll.appendChild(box);
      };

      sect("提供的服务键", (c.services || []).map(k => h("code", { class: "plg-key" }, k)),
        "不提供服务（纯消费型）");

      sect("扩展点贡献", (c.hooks || []).map(x => h("div", { class: "plg-hook" }, [
        h("code", { class: "plg-key" }, x.point),
        ...(x.kinds || []).map(k => h("span", { class: "plg-kind" }, KIND_LABEL[k] || k))
      ])), "不参与任何扩展点");

      sect("注册的命令", (c.commands || []).map(id => {
        const cmd = api.commands.get(id);
        const kb = cmd && cmd.keybind;
        return h("div", { class: "plg-cmd" }, [
          h("code", { class: "plg-key" }, id),
          cmd ? h("span", { class: "plg-cmd-t" }, cmd.title || "") : null,
          kb ? h("kbd", {}, kb.label || kb.combo) : null
        ]);
      }), "没有命令");

      sect("填充的插槽", (c.slots || []).map(k => h("code", { class: "plg-key" }, k)), "不往壳页面挂节点");

      sect("声明的设置项", (c.settings || []).map(k => {
        const spec = api.settings.get(k);
        return h("div", { class: "plg-set" }, [
          h("code", { class: "plg-key" }, k),
          spec ? h("span", { class: "plg-cmd-t" }, spec.label || "") : null,
          spec ? h("span", { class: "plg-kind" }, spec.control || "switch") : null
        ]);
      }), "没有设置项");

      /* 影响面：关掉它会让谁失去服务（依赖者会降级运行，不是被跳过） */
      const deps = [...dependentsOf(s.id)];
      const s2 = h("div", { class: "plg-sect" });
      s2.appendChild(h("h5", {}, [h("span", {}, "停用影响面"), h("b", {}, String(deps.length))]));
      if (!deps.length) {
        s2.appendChild(h("div", { class: "plg-none" }, "没有插件硬依赖它，可安全停用"));
      } else {
        s2.appendChild(h("div", { class: "plg-hint" }, "这些插件不会因此停摆：内核按失败隔离设计，它们会在调用缺失服务时降级告警。"));
        s2.appendChild(h("div", { class: "plg-impact" }, deps.map(d => {
          const t = byId(d);
          return h("span", { class: "plg-dep" + (on ? "" : " broken") }, t ? t.name : d);
        })));
      }
      scroll.appendChild(s2);

      if (s.error) {
        const e = h("div", { class: "plg-sect" });
        e.appendChild(h("h5", {}, [h("span", {}, "装载错误"), h("b", { class: "bad" }, "!")]));
        e.appendChild(h("pre", { class: "plg-pre" }, s.error));
        scroll.appendChild(e);
      }

      const actions = h("div", { class: "plg-detail-actions" }, [
        (() => {
          const b = h("button", { class: "btn " + (on ? "ghost danger" : "primary"), type: "button" }, on ? "停用此插件" : "启用此插件");
          b.addEventListener("click", () => { markPending(s.id, !on); toast((on ? "已停用 " : "已启用 ") + s.id + " · 重载后生效"); });
          return b;
        })(),
        (() => {
          const b = h("button", { class: "btn ghost", type: "button" }, "恢复此项默认");
          b.disabled = !overridden(s.id);
          b.addEventListener("click", () => {
            const layer = { plugins: { ...(runtime.plugins || {}) } };
            delete layer.plugins[s.id];
            runtime = layer;
            writeRuntimeLayer(runtime);
            if (pending) { pending.off.delete(s.id); pending.on.delete(s.id); }
            toast("已恢复 " + s.id + " 的清单默认");
            build();
          });
          return b;
        })(),
        s.imported ? (() => {
          const b = h("button", { class: "btn ghost danger", type: "button", title: "从本机删除并立即卸载" }, "移除此插件");
          b.addEventListener("click", () => removeImported(s.id));
          return b;
        })() : null
      ]);
      detailBox.append(scroll, actions);
    }

    /* ================= 汇总渲染 ================= */

    function paintTabs() {
      tabsBox.textContent = "";
      const mk = (id, label, icon) => {
        const b = h("button", {
          type: "button", role: "tab", class: "plg-tab" + (view === id ? " on" : ""),
          "aria-selected": view === id ? "true" : "false"
        });
        if (icon) b.innerHTML = iconMarkup(icon, {});
        b.appendChild(h("span", {}, label));
        b.addEventListener("click", () => { view = id; build(); });
        return b;
      };
      tabsBox.append(mk("cards", "卡片", "plugins"), mk("graph", "依赖", "collapse"));
    }

    function paintFilters() {
      filterBox.textContent = "";
      const opts = [["all", "全部"], ["running", "运行中"], ["off", "已停用"], ["problem", "有问题"]];
      for (const [id, label] of opts) {
        const b = h("button", {
          type: "button", class: "plg-filter" + (filter === id ? " on" : ""), "aria-pressed": filter === id ? "true" : "false"
        }, label);
        b.addEventListener("click", () => { filter = id; build(); });
        filterBox.appendChild(b);
      }
    }

    function build() {
      if (!info) return;
      paintTabs();
      paintFilters();
      paintStats();
      if (view === "graph") paintGraph(); else paintList();
      paintDetail();
    }

    /* ================= 对外接口 ================= */

    api.services.register("plugins.ui", { open, close, isOpen, snapshot: () => info });

    api.commands.register({
      id: "plugins.open", title: "插件管理",
      run: () => (isOpen() ? close() : open()),
      keybind: {
        combo: "p", label: "P",
        when: () => !overlay().isOpen("editor.md") && !overlay().isOpen("editor.latex") && !overlay().isOpen("clock.fs")
      }
    });

    // 顶栏入口：图标按钮（与设置并列）
    api.hooks.contribute(HOOKS.TOPBAR_ACTIONS, {
      command: "plugins.open", iconOnly: true, icon: "plugins", title: "插件管理（P）", label: "插件管理",
      cls: "plg-btn"
    }, { order: 10 });

    /** 内核每次装配变化（启动、热导入、移除）都会广播一份快照 */
    function syncInfo(ev) {
      info = ev && ev.status ? ev : { status: [], meta: {} };
      runtime = readRuntimeLayer(); // 内核可能刚改过运行时层（导入/移除会清残留）
      // 清掉指向不存在插件的运行时残留（清单改名/删行后自动收敛）
      const known = new Set((info.status || []).map(s => s.id));
      let dirty = false;
      for (const id of Object.keys(runtime.plugins || {})) {
        if (!known.has(id)) { delete runtime.plugins[id]; dirty = true; }
      }
      if (dirty) writeRuntimeLayer(runtime);
      if (selected && !byId(selected)) selected = null;
      build();
    }

    api.bus.on(EVENTS.APP_READY, syncInfo);
    api.bus.on(EVENTS.PLUGINS_CHANGED, syncInfo);

    // 调试便利：控制台可 __HB__.services.get("plugins.ui").open()
    api.logger.info("插件管理卡片就绪，按 P 或点顶栏插件按钮打开");
  }
};
