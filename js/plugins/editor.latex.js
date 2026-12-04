/* 插件：公式编辑器（LaTeX 面板）。
 * 行上的 fx 按钮、Ctrl+Shift+M 命令都由本插件贡献；渲染依赖 "math.render" 服务。 */
import { h, esc } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS } from "../core/kernel.js";

const LATEX_TABS = [
  { name: "常用", items: [
    ["\\frac{a}{b}", "\\frac{a}{b}"], ["\\dfrac{a}{b}", "\\dfrac{a}{b}"],
    ["x^{2}", "x^{2}"], ["x_{1}", "x_{1}"], ["\\sqrt{x}", "\\sqrt{x}"], ["\\sqrt[n]{x}", "\\sqrt[n]{x}"],
    ["\\pm", "\\pm"], ["\\times", "\\times"], ["\\div", "\\div"], ["\\cdot", "\\cdot"],
    ["\\leq", "\\leq"], ["\\geq", "\\geq"], ["\\neq", "\\neq"], ["\\approx", "\\approx"],
    ["\\infty", "\\infty"], ["\\pi", "\\pi"], ["\\theta", "\\theta"], ["\\alpha", "\\alpha"],
    ["\\beta", "\\beta"], ["\\gamma", "\\gamma"], ["\\Delta", "\\Delta"], ["\\lambda", "\\lambda"],
    ["\\mu", "\\mu"], ["\\omega", "\\omega"], ["\\angle", "\\angle"], ["\\perp", "\\perp"],
    ["\\parallel", "\\parallel"], ["\\triangle", "\\triangle"], ["\\circ", "^{\\circ}"], ["\\%", "\\%"]
  ]},
  { name: "函数", items: [
    ["\\sin x", "\\sin x"], ["\\cos x", "\\cos x"], ["\\tan x", "\\tan x"],
    ["\\log_{a}x", "\\log_{a}x"], ["\\ln x", "\\ln x"], ["\\lim_{x \\to 0}", "\\lim_{x \\to 0}"],
    ["\\int_{a}^{b}", "\\int_{a}^{b}"], ["\\sum_{i=1}^{n}", "\\sum_{i=1}^{n}"],
    ["\\prod_{i=1}^{n}", "\\prod_{i=1}^{n}"], ["\\frac{d}{dx}", "\\frac{d}{dx}"],
    ["\\vec{v}", "\\vec{v}"], ["\\overline{AB}", "\\overline{AB}"], ["\\overrightarrow{AB}", "\\overrightarrow{AB}"],
    ["\\left( \\right)", "\\left( \\right)"], ["\\left[ \\right]", "\\left[ \\right]"],
    ["\\left\\{ \\right.", "\\left\\{ \\right."], ["\\begin{cases}", "\\begin{cases} a \\\\ b \\end{cases}"],
    ["\\begin{matrix}", "\\begin{matrix} a & b \\\\ c & d \\end{matrix}"],
    ["\\binom{n}{k}", "\\binom{n}{k}"], ["\\cdots", "\\cdots"], ["\\therefore", "\\therefore"], ["\\because", "\\because"]
  ]},
  { name: "物理", items: [
    ["\\vec{F}", "\\vec{F}"], ["\\vec{v}", "\\vec{v}"], ["\\vec{a}", "\\vec{a}"],
    ["\\Delta v", "\\Delta v"], ["\\Delta t", "\\Delta t"], ["\\Delta x", "\\Delta x"],
    ["v = \\frac{s}{t}", "v = \\frac{s}{t}"], ["a = \\frac{\\Delta v}{\\Delta t}", "a = \\frac{\\Delta v}{\\Delta t}"],
    ["F = ma", "F = ma"], ["W = Fs\\cos\\theta", "W = Fs\\cos\\theta"],
    ["E_{k} = \\frac{1}{2}mv^{2}", "E_{k} = \\frac{1}{2}mv^{2}"],
    ["E_{p} = mgh", "E_{p} = mgh"],
    ["F = qvB\\sin\\theta", "F = qvB\\sin\\theta"],
    ["U = IR", "U = IR"], ["P = UI", "P = UI"],
    ["\\lambda = \\frac{v}{f}", "\\lambda = \\frac{v}{f}"],
    ["\\Omega", "\\Omega"], ["\\mu", "\\mu"], ["\\rho", "\\rho"], ["\\eta", "\\eta"],
    ["\\varepsilon", "\\varepsilon"], ["\\varphi", "\\varphi"], ["\\hbar", "\\hbar"], ["\\propto", "\\propto"]
  ]},
  { name: "化学", items: [
    ["\\ce{H2O}", "\\ce{H2O}"], ["\\ce{CO2}", "\\ce{CO2}"],
    ["\\ce{2H2 + O2 -> 2H2O}", "\\ce{2H2 + O2 -> 2H2O}"],
    ["\\ce{CaCO3 ->[\\Delta] CaO + CO2 ^}", "\\ce{CaCO3 ->[\\Delta] CaO + CO2 ^}"],
    ["\\ce{Fe^3+}", "\\ce{Fe^3+}"], ["\\ce{SO4^2-}", "\\ce{SO4^2-}"],
    ["\\ce{CH3COOH <=> H+ + CH3COO-}", "\\ce{CH3COOH <=> H+ + CH3COO-}"],
    ["\\ce{NaOH + HCl -> NaCl + H2O}", "\\ce{NaOH + HCl -> NaCl + H2O}"],
    ["\\ce{CuSO4 . 5H2O}", "\\ce{CuSO4 . 5H2O}"],
    ["\\ce{^{235}_{92}U}", "\\ce{^{235}_{92}U}"],
    ["\\ce{[Cu(NH3)4]^2+}", "\\ce{[Cu(NH3)4]^2+}"],
    ["\\ce{->}", "\\ce{->}"], ["\\ce{<=>}", "\\ce{<=>}"], ["\\ce{^}", "\\ce{^}"],
    ["\\uparrow", "\\uparrow"], ["\\downarrow", "\\downarrow"], ["\\rightarrow", "\\rightarrow"],
    ["\\rightleftharpoons", "\\rightleftharpoons"]
  ]},
  { name: "希腊", items: [
    ["\\alpha", "\\alpha"], ["\\beta", "\\beta"], ["\\gamma", "\\gamma"], ["\\delta", "\\delta"],
    ["\\epsilon", "\\epsilon"], ["\\zeta", "\\zeta"], ["\\eta", "\\eta"], ["\\theta", "\\theta"],
    ["\\kappa", "\\kappa"], ["\\lambda", "\\lambda"], ["\\mu", "\\mu"], ["\\nu", "\\nu"],
    ["\\xi", "\\xi"], ["\\pi", "\\pi"], ["\\rho", "\\rho"], ["\\sigma", "\\sigma"],
    ["\\tau", "\\tau"], ["\\phi", "\\phi"], ["\\chi", "\\chi"], ["\\psi", "\\psi"], ["\\omega", "\\omega"],
    ["\\Gamma", "\\Gamma"], ["\\Delta", "\\Delta"], ["\\Theta", "\\Theta"], ["\\Lambda", "\\Lambda"],
    ["\\Pi", "\\Pi"], ["\\Sigma", "\\Sigma"], ["\\Phi", "\\Phi"], ["\\Psi", "\\Psi"], ["\\Omega", "\\Omega"]
  ]},
  { name: "箭头", items: [
    ["\\rightarrow", "\\rightarrow"], ["\\leftarrow", "\\leftarrow"],
    ["\\Rightarrow", "\\Rightarrow"], ["\\Leftarrow", "\\Leftarrow"],
    ["\\leftrightarrow", "\\leftrightarrow"], ["\\Leftrightarrow", "\\Leftrightarrow"],
    ["\\longrightarrow", "\\longrightarrow"], ["\\mapsto", "\\mapsto"],
    ["\\uparrow", "\\uparrow"], ["\\downarrow", "\\downarrow"], ["\\to", "\\to"], ["\\gets", "\\gets"]
  ]}
];

export default {
  id: "editor.latex",
  name: "公式编辑器",
  requires: ["md.math", "editor.panel"],
  setup(api) {
    const overlay = () => api.services.get("ui.overlay");
    const math = () => api.services.get("math.render");

    const st = { row: null, target: null, selStart: 0, selEnd: 0, tab: 0 };

    const tabsBox = h("div", { class: "latex-tabs" });
    const palette = h("div", { class: "latex-palette" });
    const input = h("textarea", { spellcheck: "false", autocomplete: "off",
      placeholder: "例如：\\frac{a}{b}、\\sqrt{x^2+y^2}、\\ce{2H2 + O2 -> 2H2O}" });
    const radioInline = h("input", { type: "radio", name: "latexMode", value: "inline" });
    radioInline.checked = true;
    const radioBlock = h("input", { type: "radio", name: "latexMode", value: "block" });
    const modeBox = h("div", { class: "latex-mode" }, [
      h("label", {}, [radioInline, " 行内公式 $…$"]),
      h("label", {}, [radioBlock, " 行间公式 $$…$$"]),
      h("span", { class: "kbdhint" }, "Tab 切换模式")
    ]);
    const previewBox = h("div", { class: "latex-preview-box" });
    const closeBtn = h("button", { class: "icon-btn", type: "button", title: "关闭（Esc）", "aria-label": "关闭" });
    closeBtn.innerHTML = iconMarkup("close", {});

    const modal = h("div", { class: "latex-modal", role: "dialog", "aria-modal": "true", "aria-label": "插入公式" },
      [h("div", { class: "latex-card" }, [
        h("div", { class: "latex-head" }, [
          h("div", {}, [
            h("h3", {}, "插入公式"),
            h("p", { html: '输入 LaTeX 后插入到光标处 · <code>Enter</code> 插入 · <code>Esc</code> 关闭 · <code>Tab</code> 切到行间公式' })
          ]),
          closeBtn
        ]),
        h("div", { class: "latex-body" }, [
          tabsBox, palette,
          h("div", { class: "latex-input-wrap" }, [input, modeBox]),
          h("div", { class: "latex-preview" }, [
            h("div", { class: "latex-preview-label" }, "实时预览"),
            previewBox
          ])
        ]),
        h("div", { class: "latex-foot" }, [
          h("span", { class: "mini-note" }, "支持 KaTeX 全部命令，化学式用 mhchem"),
          h("span", { class: "grow" }),
          (() => { const b = h("button", { class: "btn ghost", type: "button" }, "取消"); b.addEventListener("click", closeLatex); return b; })(),
          (() => { const b = h("button", { class: "btn primary", type: "button" }, "插入公式"); b.addEventListener("click", confirmLatex); return b; })()
        ])
      ])]);

    modal.addEventListener("mousedown", ev => { if (ev.target === modal) closeLatex(); });
    closeBtn.addEventListener("click", closeLatex);

    function mode() { return radioBlock.checked ? "block" : "inline"; }

    function updatePreview() {
      const tex = input.value;
      if (!tex.trim()) {
        previewBox.className = "latex-preview-box";
        previewBox.innerHTML = '<span class="latex-empty">在上方输入 LaTeX，这里会实时显示效果</span>';
        return;
      }
      try {
        const html = api.services.get("math.render")(tex, mode() === "block");
        const err = /katex-error/.test(html) && !api.services.get("math.available")();
        previewBox.className = "latex-preview-box";
        previewBox.innerHTML = err ? '<div class="latex-err-msg">KaTeX 未加载</div>' : html;
      } catch (err) {
        previewBox.className = "latex-preview-box err";
        const msg = String(err && err.message ? err.message : err)
          .replace(/^KaTeX parse error:\s*/i, "")
          .replace(/\u0332/g, "");
        previewBox.innerHTML = '<div class="latex-err-msg">' + esc(msg) + "</div>";
      }
    }

    function buildUI() {
      tabsBox.innerHTML = "";
      LATEX_TABS.forEach((t, i) => {
        const b = h("button", { type: "button", class: i === st.tab ? "on" : "" }, t.name);
        b.addEventListener("click", () => { st.tab = i; buildUI(); });
        tabsBox.appendChild(b);
      });
      palette.innerHTML = "";
      const cur = LATEX_TABS[st.tab] || LATEX_TABS[0];
      cur.items.forEach(it => {
        const b = h("button", { type: "button", title: it[0], "aria-label": it[0] });
        try { b.innerHTML = math()(it[0], false); } catch { b.textContent = it[1]; }
        b.addEventListener("click", () => insertAtCursor(it[1]));
        palette.appendChild(b);
      });
    }

    function insertAtCursor(snippet) {
      const s = input.selectionStart || 0, e = input.selectionEnd || 0;
      const val = input.value;
      input.value = val.slice(0, s) + snippet + val.slice(e);
      const caret = s + snippet.length;
      input.focus();
      input.setSelectionRange(caret, caret);
      updatePreview();
    }

    function openLatex(row) {
      const ta = row.querySelector("textarea");
      if (!ta) return;
      st.row = row;
      st.target = ta;
      st.selStart = ta.selectionStart || 0;
      st.selEnd = ta.selectionEnd || 0;
      buildUI();
      input.value = "";
      updatePreview();
      row.querySelector(".fx")?.classList.add("active");
      overlay().open("editor.latex", modal, { focus: false });
      setTimeout(() => input.focus(), 220);
    }

    function closeLatex() {
      overlay().close("editor.latex");
      document.querySelectorAll(".row .fx.active").forEach(b => b.classList.remove("active"));
      const ta = st.target;
      if (ta && ta.isConnected) setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch {} }, 120);
    }

    function confirmLatex() {
      const tex = input.value;
      if (!tex.trim()) { closeLatex(); return; }
      const ta = st.target;
      if (ta && ta.isConnected) {
        const s = st.selStart || 0, e = st.selEnd || 0;
        const wrap = mode() === "block" ? ["$$", "$$"] : ["$", "$"];
        const snippet = wrap[0] + tex + wrap[1];
        ta.value = ta.value.slice(0, s) + snippet + ta.value.slice(e);
        const caret = s + snippet.length;
        const panel = api.services.get("editor.panel");
        panel.autoGrow(ta);
        panel.updateCount(st.row.getAttribute("data-subj"));
        closeLatex();
        setTimeout(() => {
          try {
            ta.focus({ preventScroll: true });
            ta.setSelectionRange(caret, caret);
          } catch {}
        }, 130);
      } else {
        closeLatex();
      }
    }

    input.addEventListener("input", updatePreview);
    input.addEventListener("keydown", ev => {
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); confirmLatex(); }
      else if (ev.key === "Tab") {
        ev.preventDefault();
        (mode() === "block" ? radioInline : radioBlock).checked = true;
        updatePreview();
      }
    });
    radioInline.addEventListener("change", updatePreview);
    radioBlock.addEventListener("change", updatePreview);

    /* 行上的 fx 按钮（editor.row.actions 扩展点贡献） */
    api.hooks.contribute(HOOKS.EDITOR_ROW_ACTIONS, {
      cls: "fx", icon: "fx", order: 20,
      title: "插入公式（Ctrl+Shift+M）", aria: "插入公式",
      run: ({ row }) => openLatex(row)
    });

    api.commands.register({
      id: "latex.editor.open", title: "公式编辑器",
      run: () => {
        if (overlay().isOpen("editor.latex")) { closeLatex(); return; }
        const row = api.services.get("editor.panel").currentRow();
        if (row && !api.services.get("editor.md").isOpen()) openLatex(row);
      },
      keybind: {
        combo: "ctrl+shift+m", label: "Ctrl+Shift+M",
        when: () => api.services.get("editor.panel").isOpen() && !api.services.get("editor.md").isOpen()
      }
    });

    api.services.register("editor.latex", { open: openLatex, close: closeLatex });
  }
};
