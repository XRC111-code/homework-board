/* 插件：Markdown 编辑器（模态）。
 * 工具栏按钮与工具区都走扩展点（md.editor.tools / md.editor.extra），
 * 上传图片来自 editor.image、颜色条来自 md.color、公式面板按钮来自 editor.latex。
 * 本插件只实现“编辑器的宿主”：双栏布局、历史、预览、写回。 */
import { h } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS } from "../core/kernel.js";

export default {
  id: "editor.md",
  name: "Markdown 编辑器",
  setup(api) {
    api.hooks.declare(HOOKS.MD_EDITOR_TOOLS, { desc: "Markdown 编辑器工具栏按钮" });
    api.hooks.declare(HOOKS.MD_EDITOR_EXTRA, { desc: "工具栏下方附加区" });

    const overlay = () => api.services.get("ui.overlay");
    const toast = msg => api.services.get("ui.toast")(msg);
    const mdRender = src => api.services.get("md.render")(src);
    const plainLen = src => api.services.get("text.visibleLen")(src);

    const st = { row: null, ta: null, sel: [0, 0], history: [], hIndex: -1, timer: null };

    /* ---- DOM ---- */
    const subjectName = h("b", {}, "语文");
    const preview = h("div", { class: "md-preview md" });
    const input = h("textarea", { spellcheck: "false", placeholder:
      "在这里输入 Markdown…\n\n文字：**粗体** *斜体* ~~删除~~ ==高亮== `代码` <u>下划线</u>；" +
      "列表 - / 1. / - [ ] 待办；标题 #；引用 >；表格 |；公式 $x^2$；颜色 [color=red]红字[/color]" });
    const stats = h("span", { class: "stats" }, "0 字");
    const toggleBtn = h("button", { class: "btn ghost md-toggle", type: "button" }, "预览");
    const closeBtn = h("button", { class: "icon-btn", type: "button", title: "关闭（Esc）", "aria-label": "关闭" });
    closeBtn.innerHTML = iconMarkup("close", {});

    const card = h("div", { class: "md-card" });
    const modal = h("div", { class: "md-modal", role: "dialog", "aria-modal": "true", "aria-label": "Markdown 编辑器" });

    const toolbar = h("div", { class: "md-toolbar" });
    const extraBox = h("div", { class: "md-main-extra" });
    const mainBox = h("div", { class: "md-main" }, [input, preview]);

    card.append(
      h("div", { class: "md-head" }, [
        h("div", {}, [
          h("div", { class: "ttl" }, ["Markdown 编辑器 · ", subjectName]),
          h("div", { class: "hint" }, "左侧编辑 · 右侧实时预览 · 支持图片、公式、颜色、高亮、表格、待办")
        ]),
        h("span", { class: "grow" }), toggleBtn, closeBtn
      ]),
      toolbar, extraBox, mainBox,
      h("div", { class: "md-foot" }, [
        stats, h("span", { class: "grow" }),
        (() => { const b = h("button", { class: "btn ghost", type: "button" }, "取消"); b.addEventListener("click", mdClose); return b; })(),
        (() => { const b = h("button", { class: "btn primary", type: "button" }, "应用到这一项"); b.addEventListener("click", mdApply); return b; })()
      ])
    );
    modal.appendChild(card);

    /* ---- 编辑原语（供工具栏与贡献插件复用） ---- */
    function pushHistory() {
      const v = input.value;
      if (st.history[st.hIndex] === v) return;
      st.history = st.history.slice(0, st.hIndex + 1);
      st.history.push(v);
      if (st.history.length > 80) st.history.shift();
      st.hIndex = st.history.length - 1;
    }

    let previewTimer = null;
    function renderPreview() {
      const v = input.value;
      preview.innerHTML = v.trim() ? mdRender(v)
        : '<div class="empty">左侧输入内容，这里会实时显示排版效果</div>';
      stats.textContent = plainLen(v) + " 字 · " + (v ? v.split("\n").length : 0) + " 行";
    }
    function schedulePreview() {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(renderPreview, 90);
      clearTimeout(st.timer);
      st.timer = setTimeout(pushHistory, 700);
    }

    function undo() {
      if (st.history[st.hIndex] !== input.value) {
        st.history = st.history.slice(0, st.hIndex + 1);
        st.history.push(input.value);
        st.hIndex = st.history.length - 1;
      }
      if (st.hIndex <= 0) return;
      st.hIndex--;
      input.value = st.history[st.hIndex] || "";
      renderPreview();
    }
    function redo() {
      if (st.hIndex >= st.history.length - 1) return;
      st.hIndex++;
      input.value = st.history[st.hIndex] || "";
      renderPreview();
    }

    /** 选区两侧包裹标记 */
    function wrap(before, after, placeholder) {
      const s = input.selectionStart, e = input.selectionEnd;
      const v = input.value;
      const inner = v.slice(s, e) || placeholder || "";
      input.value = v.slice(0, s) + before + inner + after + v.slice(e);
      const caret = s + before.length;
      input.focus();
      input.setSelectionRange(caret, caret + inner.length);
      pushHistory();
      renderPreview();
    }

    /** 按行加前缀（numbered=自动编号）；再点一次撤销 */
    function linePrefix(prefix, numbered) {
      const v = input.value;
      const s = input.selectionStart, e = input.selectionEnd;
      const start = v.lastIndexOf("\n", s - 1) + 1;
      let endIdx = v.indexOf("\n", e);
      if (endIdx === -1) endIdx = v.length;
      const lines = v.slice(start, endIdx).split("\n");
      const allHave = lines.every(l => numbered ? /^\s*\d+\.\s/.test(l) : l.indexOf(prefix) === 0);
      const out = lines.map((l, i) => {
        if (allHave) return numbered ? l.replace(/^\s*\d+\.\s/, "") : l.slice(prefix.length);
        const stripped = l.replace(/^\s*(#{1,6}\s+|>\s+|\d+\.\s+|[-*+]\s+\[[ xX]\]\s*|[-*+]\s+)/, "");
        return numbered ? (i + 1) + ". " + stripped : prefix + stripped;
      }).join("\n");
      input.value = v.slice(0, start) + out + v.slice(endIdx);
      input.focus();
      input.setSelectionRange(start, start + out.length);
      pushHistory();
      renderPreview();
    }

    /** 块级插入（自动补空行，--- 不会把上一行变成标题） */
    function block(text, placeholder) {
      const s = input.selectionStart, e = input.selectionEnd;
      const v = input.value;
      const sel = v.slice(s, e) || placeholder || "";
      const body = text.replace("%s", () => sel); // 函数式替换：$ 不当特殊符号
      let before = "";
      if (s > 0) {
        const prevLineStart = v.lastIndexOf("\n", s - 1) + 1;
        const prevLine = v.slice(prevLineStart, s);
        before = prevLine.trim() ? "\n\n" : (v.charAt(s - 1) === "\n" ? "" : "\n");
      }
      const ins = before + body + "\n";
      input.value = v.slice(0, s) + ins + v.slice(e);
      input.focus();
      const caret = s + ins.length;
      input.setSelectionRange(caret, caret);
      pushHistory();
      renderPreview();
    }

    function insertImageLink() {
      const s = input.selectionStart, e = input.selectionEnd;
      const v = input.value;
      const alt = v.slice(s, e).replace(/[\[\]]/g, "") || "图片";
      const ins = "![" + alt + "](https://)";
      input.value = v.slice(0, s) + ins + v.slice(e);
      input.focus();
      const urlStart = s + 2 + alt.length + 2;
      input.setSelectionRange(urlStart, urlStart + 8);
      pushHistory();
      renderPreview();
    }

    function insertRaw(text) {
      const s = input.selectionStart, e = input.selectionEnd;
      const v = input.value;
      input.value = v.slice(0, s) + text + v.slice(e);
      input.focus();
      const caret = s + text.length;
      input.setSelectionRange(caret, caret);
      pushHistory();
      renderPreview();
    }

    function action(name) {
      switch (name) {
        case "bold": wrap("**", "**", "粗体"); break;
        case "italic": wrap("*", "*", "斜体"); break;
        case "strike": wrap("~~", "~~", "删除线"); break;
        case "underline": wrap("<u>", "</u>", "下划线"); break;
        case "mark": wrap("==", "==", "高亮"); break;
        case "sup": wrap("<sup>", "</sup>", "上标"); break;
        case "sub": wrap("<sub>", "</sub>", "下标"); break;
        case "code": wrap("`", "`", "code"); break;
        case "h1": linePrefix("# ", false); break;
        case "h2": linePrefix("## ", false); break;
        case "h3": linePrefix("### ", false); break;
        case "ul": linePrefix("- ", false); break;
        case "ol": linePrefix("", true); break;
        case "task": linePrefix("- [ ] ", false); break;
        case "quote": linePrefix("> ", false); break;
        case "pre": block("```\n%s\n```", "代码"); break;
        case "hr": block("---", ""); break;
        case "link": wrap("[", "](https://)", "链接文字"); break;
        case "img": insertImageLink(); break;
        case "table": block("| 项目 | 内容 |\n|---|---|\n| %s |  |", "待办"); break;
        case "math": wrap("$", "$", "x^2"); break;
        case "undo": undo(); break;
        case "redo": redo(); break;
      }
    }

    /* ---- 工具栏：内置按钮 + 贡献按钮 ---- */
    const CORE_TOOLS = [
      { act: "bold", label: "B", cls: "b", title: "加粗 Ctrl+B" },
      { act: "italic", label: "I", cls: "i", title: "斜体 Ctrl+I" },
      { act: "strike", label: "S", cls: "s", title: "删除线" },
      { act: "underline", label: "U", cls: "u", title: "下划线" },
      { act: "mark", label: "高亮", title: "高亮 ==文字==" },
      { act: "sup", label: "上标", title: "上标 m²" },
      { act: "sub", label: "下标", title: "下标 H₂O" },
      { sep: true },
      { act: "h1", label: "H1", title: "一级标题" },
      { act: "h2", label: "H2", title: "二级标题" },
      { act: "h3", label: "H3", title: "三级标题" },
      { sep: true },
      { act: "ul", label: "列表", title: "无序列表" },
      { act: "ol", label: "1. 列表", title: "有序列表" },
      { act: "task", label: "待办", title: "待办清单" },
      { sep: true },
      { act: "quote", label: "引用", title: "引用" },
      { act: "code", label: "`代码`", title: "行内代码" },
      { act: "pre", label: "代码块", title: "代码块" },
      { act: "link", label: "链接", title: "链接" },
      { act: "img", label: "图片", title: "网络图片 ![说明](https://)" },
      { act: "table", label: "表格", title: "插入表格" },
      { act: "hr", label: "—", title: "分割线" },
      { sep: true },
      { act: "math", label: "fx", title: "插入公式" }
    ];

    function replaceSel(text) {
      const s0 = input.selectionStart, e0 = input.selectionEnd;
      const v = input.value;
      input.value = v.slice(0, s0) + text + v.slice(e0);
      input.focus();
      input.setSelectionRange(s0 + text.length, s0 + text.length);
      pushHistory();
      renderPreview();
    }

    function ctxApi() {
      return {
        wrap, linePrefix, block, action, insertRaw, replaceSel,
        requestFile() { api.bus.emit("md.editor.requestFile"); },
        get inputEl() { return input; },
        colorSel: { get value() { return input.value.slice(input.selectionStart, input.selectionEnd); } }
      };
    }

    function buildToolbar() {
      toolbar.innerHTML = "";
      const mk = spec => {
        if (spec.sep) { toolbar.appendChild(h("span", { class: "sep" })); return; }
        if (spec.grow) { toolbar.appendChild(h("span", { class: "grow" })); return; }
        const b = h("button", { class: "tb " + (spec.cls || ""), type: "button", title: spec.title || "" }, spec.label);
        b.addEventListener("click", () => spec.run ? spec.run(ctxApi()) : action(spec.act));
        toolbar.appendChild(b);
      };
      CORE_TOOLS.forEach(mk);
      toolbar.appendChild(h("span", { class: "sep" }));
      // 贡献按钮（上传等）
      api.hooks.collect(HOOKS.MD_EDITOR_TOOLS).forEach(spec => mk({
        label: spec.label, title: spec.title, run: spec.run
      }));
      toolbar.appendChild(h("span", { class: "grow" }));
      mk({ label: "撤销", title: "撤销 Ctrl+Z", act: "undo" });
      mk({ label: "重做", title: "重做 Ctrl+Shift+Z", act: "redo" });
    }

    function buildExtra() {
      extraBox.innerHTML = "";
      for (const make of api.hooks.collect(HOOKS.MD_EDITOR_EXTRA)) {
        try {
          const node = typeof make === "function" ? make(ctxApi()) : make;
          if (node) extraBox.appendChild(node);
        } catch (err) { api.logger.warn("附加区贡献失败", err); }
      }
    }

    /* ---- 打开 / 关闭 / 应用 ---- */
    function mdOpen(row) {
      st.row = row;
      st.ta = row.querySelector("textarea");
      if (!st.ta) return;
      st.sel = [st.ta.selectionStart || 0, st.ta.selectionEnd || 0];
      const subj = row.getAttribute("data-subj");
      const s = api.services.get("subjects.byKey")(subj);
      subjectName.textContent = s ? s.name : "";
      input.value = st.ta.value || "";
      card.classList.remove("show-preview");
      toggleBtn.textContent = "预览";
      st.history = [input.value];
      st.hIndex = 0;
      buildToolbar();
      buildExtra();
      renderPreview();
      overlay().open("editor.md", modal, { focus: false });
      setTimeout(() => {
        input.focus();
        const p = Math.min(st.sel[0], input.value.length);
        try { input.setSelectionRange(p, p); } catch {}
        // 光标所在行滚到可见区域
        const before = input.value.slice(0, p).split("\n").length;
        const lh = parseFloat(getComputedStyle(input).lineHeight) || 22;
        input.scrollTop = Math.max(0, (before - 3) * lh);
      }, 120);
    }

    function mdClose() {
      const ta = st.ta;
      overlay().close("editor.md");
      if (ta) setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch {} }, 80);
    }

    function mdApply() {
      const ta = st.ta;
      if (!ta) { mdClose(); return; }
      if (!ta.isConnected) { // 行可能已被删除：直接放弃写回
        mdClose();
        toast("该项已被删除，内容未写回");
        return;
      }
      ta.value = input.value;
      pushHistory();
      const panel = api.services.get("editor.panel");
      panel.autoGrow(ta);
      const subj = ta.closest(".subj");
      if (subj) panel.updateCount(subj.getAttribute("data-key"));
      mdClose();
    }

    /* ---- 输入区事件 ---- */
    input.addEventListener("input", schedulePreview);
    input.addEventListener("keydown", ev => {
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && (ev.key === "b" || ev.key === "B")) { ev.preventDefault(); action("bold"); return; }
      if (mod && (ev.key === "i" || ev.key === "I")) { ev.preventDefault(); action("italic"); return; }
      if (mod && (ev.key === "z" || ev.key === "Z")) {
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
        return;
      }
      if (ev.key === "Tab") {
        ev.preventDefault();
        const s = input.selectionStart, e = input.selectionEnd;
        if (s !== e) {
          const v0 = input.value;
          const lineStart = v0.lastIndexOf("\n", s - 1) + 1;
          let lineEnd = v0.indexOf("\n", e);
          if (lineEnd === -1) lineEnd = v0.length;
          const seg = v0.slice(lineStart, lineEnd).split("\n").map(l => "  " + l).join("\n");
          input.value = v0.slice(0, lineStart) + seg + v0.slice(lineEnd);
          input.setSelectionRange(lineStart, lineStart + seg.length);
        } else {
          input.value = input.value.slice(0, s) + "  " + input.value.slice(e);
          input.setSelectionRange(s + 2, s + 2);
        }
        renderPreview();
        return;
      }
      if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); mdApply(); }
    });

    toggleBtn.addEventListener("click", () => {
      card.classList.toggle("show-preview");
      toggleBtn.textContent = card.classList.contains("show-preview") ? "编辑" : "预览";
    });
    closeBtn.addEventListener("click", mdClose);
    modal.addEventListener("mousedown", ev => { if (ev.target === modal) mdClose(); });

    /* ---- 行上的 M 按钮 + Ctrl+E 命令 ---- */
    api.hooks.contribute(HOOKS.EDITOR_ROW_ACTIONS, {
      cls: "mde", icon: "mde", order: 10,
      title: "打开 Markdown 编辑器（Ctrl+E）", aria: "打开 Markdown 编辑器",
      run: ({ row }) => mdOpen(row)
    });

    api.commands.register({
      id: "md.editor.open", title: "Markdown 编辑器",
      run: () => {
        if (overlay().isOpen("editor.md")) { mdClose(); return; }
        const row = api.services.get("editor.panel").currentRow();
        if (row) mdOpen(row);
      },
      keybind: { combo: "ctrl+e", label: "Ctrl+E", when: () => api.services.get("editor.panel").isOpen() }
    });

    api.services.register("editor.md", {
      open: mdOpen, close: mdClose,
      isOpen: () => overlay().isOpen("editor.md"),
      insertRaw
    });
  }
};
