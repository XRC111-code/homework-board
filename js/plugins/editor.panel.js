/* 插件：编辑抽屉。每个学科一节、每项一行 textarea。
 * 行右侧的“M（Markdown 编辑器）/ fx（公式）”等按钮不是本插件写死的——
 * 由 editor.md / editor.latex 通过 editor.row.actions 扩展点贡献。 */
import { h } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";

export default {
  id: "editor.panel",
  name: "编辑抽屉",
  setup(api) {
    api.hooks.declare(HOOKS.EDITOR_ROW_ACTIONS, { desc: "编辑行右侧动作按钮" });

    const body = h("div", { class: "panel-body" });
    const panel = h("aside", { class: "panel", role: "dialog", "aria-modal": "true", "aria-label": "编辑作业" });

    const head = h("div", { class: "panel-head" }, [
      h("div", {}, [
        h("h3", {}, "编辑作业"),
        h("p", { html: '每个项目一条，支持 Markdown：<code>**粗体**</code> <code>- 列表</code> <code>1. 编号</code> <code># 标题</code>' }),
        h("p", { html: '点 <b>M</b> 打开 Markdown 编辑器（工具栏 / 颜色 / 上传图片 / 实时预览），点 <b>fx</b> 插入公式' })
      ]),
      (() => {
        const x = h("button", { class: "icon-btn", type: "button", title: "关闭（Esc）", "aria-label": "关闭" });
        x.innerHTML = iconMarkup("close", {});
        x.addEventListener("click", () => closePanel());
        return x;
      })()
    ]);

    const mini = h("span", { class: "mini-note" }, "Ctrl + Enter 保存");
    const resetBtn = h("button", { class: "btn ghost", type: "button" }, "重置");
    const saveBtn = h("button", { class: "btn primary", type: "button" }, "保存并展示");
    resetBtn.addEventListener("click", resetRows);
    saveBtn.addEventListener("click", () => commit());
    const foot = h("div", { class: "panel-foot" }, [mini, h("span", { class: "grow" }), resetBtn, saveBtn]);

    panel.append(head, body, foot);

    const overlay = () => api.services.get("ui.overlay");
    const toast = msg => api.services.get("ui.toast")(msg);

    function clean(s) {
      return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }

    function autoGrow(ta) {
      ta.style.height = "auto";
      ta.style.height = Math.min(ta.scrollHeight + 2, 150) + "px";
    }

    function updateCount(key) {
      const sec = body.querySelector('.subj[data-key="' + key + '"]');
      if (!sec) return;
      let n = 0;
      sec.querySelectorAll("textarea").forEach(ta => { if (clean(ta.value)) n++; });
      sec.querySelector(".cnt").textContent = n + " 项";
    }

    /* ---- 一行 ---- */
    function makeRow(subject, text) {
      const row = h("div", { class: "row" });
      row.setAttribute("data-subj", subject.key);

      const ta = h("textarea", { rows: "1", spellcheck: "false",
        placeholder: "输入一项" + subject.name + "作业，支持 Markdown…" });
      ta.value = text || "";
      ta.addEventListener("input", () => { autoGrow(ta); updateCount(subject.key); });
      ta.addEventListener("keydown", ev => {
        if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); commit(); }
      });
      ta.addEventListener("focus", () => {
        const prev = document.querySelector(".row.focus-row");
        if (prev) prev.classList.remove("focus-row");
        row.classList.add("focus-row");
      });
      row.appendChild(ta);

      // 行动作按钮：来自扩展点（Markdown 编辑器、公式插入等）
      for (const spec of api.hooks.collect(HOOKS.EDITOR_ROW_ACTIONS)) {
        const btn = h("button", {
          type: "button", class: spec.cls || "",
          title: spec.title || "", "aria-label": spec.aria || spec.title || ""
        });
        if (spec.icon) btn.innerHTML = iconMarkup(spec.icon, {});
        btn.addEventListener("click", ev => {
          ev.preventDefault();
          try { spec.run({ row, textarea: ta, subject }); } catch (err) { api.logger.warn(err); }
        });
        row.appendChild(btn);
      }

      const del = h("button", { type: "button", class: "del", title: "删除这一项", "aria-label": "删除这一项" });
      del.innerHTML = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.4 4.4l7.2 7.2M11.6 4.4l-7.2 7.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
      del.addEventListener("click", () => {
        row.parentNode.removeChild(row);
        updateCount(subject.key);
      });
      row.appendChild(del);

      requestAnimationFrame(() => autoGrow(ta));
      return row;
    }

    function buildPanel() {
      body.innerHTML = "";
      for (const s of api.services.get("subjects.list")) {
        const sec = h("div", { class: "subj" });
        sec.setAttribute("data-key", s.key);
        sec.style.setProperty("--c", s.ink);
        sec.style.setProperty("--c-soft", s.soft);

        const head2 = h("div", { class: "subj-head" });
        head2.appendChild(h("span", { class: "fi", html: iconMarkup(s.icon, { viewBox: "0 0 24 24" }) }));
        head2.appendChild(h("span", { class: "nm" }, s.name));
        head2.appendChild(h("span", { class: "cnt" }, "0 项"));

        const items = h("div", { class: "items" });
        let list = api.services.get("store.data").itemsOf(s.key);
        if (!list.length) list = [""];
        list.forEach(text => items.appendChild(makeRow(s, text)));

        const add = h("button", { class: "add", type: "button" });
        add.innerHTML = iconMarkup("plus", {}) + "添加一项";
        add.addEventListener("click", () => {
          const row = makeRow(s, "");
          items.appendChild(row);
          const ta = row.querySelector("textarea");
          ta.focus();
          autoGrow(ta);
          updateCount(s.key);
        });

        sec.append(head2, items, add);
        body.appendChild(sec);
        updateCount(s.key);
      }
    }

    function openPanel(focusKey) {
      if (overlay().isOpen("clock.fs")) return; // 全屏时钟遮挡时不打开被遮住的面板
      buildPanel();
      overlay().open("editor.panel", panel, { backdrop: true });
      const sec = focusKey
        ? body.querySelector('.subj[data-key="' + focusKey + '"]')
        : body.querySelector(".subj");
      const ta = sec && sec.querySelector("textarea");
      if (ta) setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch {} }, 260);
    }

    function closePanel() {
      // 与旧版一致：收起抽屉时一并收起挂在它上面的编辑器
      overlay().close("editor.latex");
      overlay().close("editor.md");
      overlay().close("settings");
      overlay().close("editor.panel");
    }

    function resetRows() {
      body.querySelectorAll(".subj").forEach(sec => {
        sec.querySelectorAll("textarea").forEach(ta => { ta.value = ""; autoGrow(ta); });
        updateCount(sec.getAttribute("data-key"));
      });
      const first = body.querySelector("textarea");
      if (first) first.focus();
    }

    function commit() {
      const map = {};
      for (const sec of body.querySelectorAll(".subj")) {
        const key = sec.getAttribute("data-key");
        map[key] = [...sec.querySelectorAll("textarea")].map(ta => clean(ta.value)).filter(Boolean);
      }
      const { mode } = api.services.get("store.data").commit(map);
      closePanel();
      const boardApi = api.services.get("board.api");
      const list = boardApi ? boardApi.subjectList() : [];
      const n = list.reduce((sum, x) => sum + x.items.length, 0);
      toast("已保存 · " + list.length + " 科 / " + n + " 项" + (mode === "idb" ? "（含图片，存于本地数据库）" : ""));
    }

    // 顶栏按钮贡献 + 命令（E）
    api.hooks.contribute(HOOKS.TOPBAR_ACTIONS, {
      command: "editor.open", label: "编辑作业", icon: "pencil", title: "编辑作业（E）"
    }, { order: 10 });

    api.commands.register({
      id: "editor.open", title: "编辑作业",
      run: focusKey => openPanel(focusKey),
      keybind: {
        combo: "e", label: "E",
        when: () => {
          const fs = api.services.tryGet("clock.fs");
          if (fs && fs.isOpen()) return false;
          if (overlay().isOpen("editor.md") || overlay().isOpen("editor.latex")) return false;
          return true;
        }
      }
    });
    api.commands.register({ id: "editor.close", title: "关闭编辑面板", run: closePanel });
    api.commands.register({ id: "editor.save", title: "保存作业", run: commit });

    api.services.register("editor.panel", {
      isOpen: () => overlay().isOpen("editor.panel"),
      open: openPanel, close: closePanel, commit, autoGrow, clean, updateCount,
      /** 当前聚焦行（无则面板第一行）——供 Ctrl+E / Ctrl+Shift+M 定位 */
      currentRow() {
        if (!overlay().isOpen("editor.panel")) return null;
        return document.querySelector(".row.focus-row") || body.querySelector(".row");
      }
    });

    // 保存后 data:changed -> board.render；无需在此重渲染
    api.bus.on(EVENTS.DATA_CHANGED, () => {});
  }
};
