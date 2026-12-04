/* 插件：设置面板。它不硬编码任何一项设置——
 * 打开时从内核 schema 注册表读取全部声明，按分组、按控件类型通用渲染（dsh：界面是数据的投影）。
 * “数据”区与“快捷键”区同样来自其它插件的贡献与命令注册表。 */
import { h } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";

export default {
  id: "ui.settings",
  name: "设置面板",
  setup(api) {
    api.settings.declareGroup("data", { title: "数据", order: 50 });
    api.settings.declareGroup("shortcuts", { title: "快捷键", order: 60 });

    const overlay = () => api.services.get("ui.overlay");
    const store = () => api.services.get("store.settings");

    const body = h("div", { class: "set-body" });
    const closeBtn = h("button", { class: "icon-btn", type: "button", title: "关闭（Esc）", "aria-label": "关闭" });
    closeBtn.innerHTML = iconMarkup("close", {});
    const doneBtn = h("button", { class: "btn primary", type: "button" }, "完成");
    const version = h("span", { class: "lbl2 note" });

    const modal = h("div", { class: "set-modal", role: "dialog", "aria-modal": "true", "aria-label": "设置" },
      [h("div", { class: "set-card" }, [
        h("div", { class: "set-head" }, [
          h("div", {}, [h("div", { class: "ttl" }, "设置"), h("div", { class: "hint" }, "所有设置自动保存在本机")]),
          h("span", { class: "grow" }), closeBtn
        ]),
        body,
        h("div", { class: "set-foot" }, [version, h("span", { class: "grow" }), doneBtn])
      ])]);

    modal.addEventListener("mousedown", ev => { if (ev.target === modal) close(); });
    closeBtn.addEventListener("click", close);
    doneBtn.addEventListener("click", close);

    function close() { overlay().close("settings"); }
    function isOpen() { return overlay().isOpen("settings"); }

    /* ---- 控件工厂：每种 control 一个渲染器 ---- */
    const painted = [];

    function switchRow(s) {
      const btn = h("button", { class: "sw2", role: "switch", type: "button", "aria-label": s.label });
      const paint = () => btn.setAttribute("aria-checked", store().get(s.key) ? "true" : "false");
      btn.addEventListener("click", () => { store().set(s.key, !store().get(s.key)); });
      painted.push(paint);
      return btn;
    }

    function segmentRow(s) {
      const box = h("div", { class: "seg" });
      for (const [val, label] of s.options || []) {
        const b = h("button", { type: "button", "data-v": val }, label);
        b.addEventListener("click", () => store().set(s.key, val));
        box.appendChild(b);
      }
      const paint = () => box.querySelectorAll("button").forEach(b =>
        b.setAttribute("aria-pressed", b.getAttribute("data-v") === String(store().get(s.key)) ? "true" : "false"));
      painted.push(paint);
      return box;
    }

    function colorsRow(s) {
      const box = h("div", { class: "swatches" });
      for (const c of s.options || []) {
        const b = h("button", { class: "sw3", type: "button", "data-c": c, "aria-label": "强调色 " + c });
        b.style.background = c;
        b.addEventListener("click", () => store().set(s.key, c));
        box.appendChild(b);
      }
      const paint = () => box.querySelectorAll(".sw3").forEach(b =>
        b.setAttribute("aria-pressed", b.getAttribute("data-c") === store().get(s.key) ? "true" : "false"));
      painted.push(paint);
      return box;
    }

    function build() {
      body.innerHTML = "";
      painted.length = 0;

      for (const g of api.settings.groupTitles()) {
        if (!g.items.length && g.id !== "data" && g.id !== "shortcuts") continue;
        const group = h("div", { class: "set-group" });
        group.appendChild(h("h4", {}, g.title));
        let any = false;

        for (const s of g.items) {
          any = true;
          const row = h("div", { class: "set-row" });
          const lbl = h("span", { class: "lbl2" }, s.label);

          if (s.control === "range") {
            const note = h("span", { class: "note" });
            lbl.appendChild(note);
            const inp = h("input", { type: "range",
              min: String(s.min ?? 0), max: String(s.max ?? 100), step: String(s.step ?? 1) });
            inp.addEventListener("input", () => store().set(s.key, +inp.value));
            painted.push(() => {
              const v = store().get(s.key);
              inp.value = String(v);
              note.textContent = " " + ((v === 0 && s.autoLabel) ? s.autoLabel : v + (s.unit || ""));
            });
            row.append(lbl, inp);
          } else if (s.control === "switch") {
            row.append(lbl, switchRow(s));
          } else if (s.control === "segment") {
            if (s.valueLabel) {
              const note = h("span", { class: "note" });
              lbl.appendChild(note);
              painted.push(() => {
                const v = String(store().get(s.key));
                note.textContent = " " + (s.valueLabel[v] || v);
              });
            }
            row.append(lbl, segmentRow(s));
          } else if (s.control === "colors") {
            row.append(lbl, colorsRow(s));
          } else if (s.control === "note") {
            row.appendChild(h("span", { class: "lbl2 note" }, s.label));
          } else {
            row.appendChild(lbl);
          }
          group.appendChild(row);
        }

        if (g.id === "data") {
          for (const make of api.hooks.collect(HOOKS.SETTINGS_ACTIONS)) {
            for (const spec of (typeof make === "function" ? make() : make) || []) {
              any = true;
              const row = h("div", { class: "set-row" });
              if (spec.control === "stat") {
                const note = h("span", { class: "lbl2 note" }, spec.read ? spec.read() : "");
                painted.push(() => { if (spec.read) note.textContent = spec.read(); });
                row.appendChild(note);
              } else if (spec.control === "file") {
                const inp = h("input", { type: "file", accept: spec.accept || "", hidden: true });
                const btn = h("button", { class: "btn ghost", type: "button" }, spec.text || "选择");
                btn.addEventListener("click", () => { inp.value = ""; inp.click(); });
                inp.addEventListener("change", () => { if (inp.files && inp.files[0]) spec.run(inp.files[0]); });
                row.append(h("span", { class: "lbl2" }, [spec.label, h("span", { class: "note" }, " " + (spec.note || ""))]), btn, inp);
              } else {
                const btn = h("button", { class: "btn ghost" + (spec.danger ? " danger" : ""), type: "button" }, spec.text || spec.label);
                btn.addEventListener("click", spec.run);
                row.append(h("span", { class: "lbl2" }, [spec.label, spec.note ? h("span", { class: "note" }, " " + spec.note) : null]), btn);
              }
              group.appendChild(row);
            }
          }
        }

        if (g.id === "shortcuts") {
          for (const kb of api.commands.keybinds()) {
            any = true;
            group.appendChild(h("div", { class: "set-row" }, [
              h("span", { class: "lbl2 note", html: `<kbd>${kb.label || kb.combo}</kbd> ${kb.title || kb.id}` })
            ]));
          }
          group.appendChild(h("div", { class: "set-row" }, [
            h("span", { class: "lbl2 note", html: '<kbd>Esc</kbd> 关闭当前对话框' })
          ]));
        }

        if (any) body.appendChild(group);
      }
      painted.forEach(fn => fn());
    }

    function openSettings() {
      build();
      overlay().open("settings", modal);
    }

    api.bus.on(EVENTS.SETTINGS_CHANGED, () => {
      if (isOpen()) painted.forEach(fn => fn());
    });
    api.bus.on("settings.ui.resync", () => { if (isOpen()) build(); });
    // 热导入/移除插件会改变 schema 与“数据”区的贡献行：面板开着就重建一次
    api.bus.on(EVENTS.PLUGINS_CHANGED, () => { if (isOpen()) build(); });

    api.commands.register({
      id: "settings.open", title: "设置", icon: "gear",
      run: () => (isOpen() ? close() : openSettings()),
      keybind: {
        combo: "s", label: "S",
        when: () => !overlay().isOpen("editor.md") && !overlay().isOpen("editor.latex")
      }
    });

    api.hooks.contribute(HOOKS.TOPBAR_ACTIONS, {
      command: "settings.open", iconOnly: true, icon: "gear", title: "设置（S）", label: "设置",
      cls: "set-btn"
    }, { order: 20 });

    api.bus.on(EVENTS.APP_READY, info => {
      const n = info.status.filter(x => x.enabled && x.status === "running").length;
      version.textContent = "作业看板 · 插件版 " + (info.meta.version || "") + " · " + n + " 个插件运行中";
    });

    api.services.register("settings.open", openSettings);
  }
};
