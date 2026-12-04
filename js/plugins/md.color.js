/* 插件：颜色语法。[color=名或#hex]…[/color] 与 [bg=…]…[/bg]。
 * 挂载点：md.line.pre（跨行区间逐行闭合）、md.inline（开/闭标签）、md.closer、md.plain.strip。
 * 服务键："md.color" —— Markdown 编辑器颜色条的数据与安全规则来自这里（编辑器不认识颜色语法）。 */
import { HOOKS } from "../core/kernel.js";

const NAMED_COLORS = {
  red: "#C0392B", orange: "#C4701A", amber: "#B8860B", yellow: "#9A8A00",
  green: "#2E7D32", teal: "#127A6B", cyan: "#0E7C86", blue: "#2B5FA8",
  indigo: "#4A4FA3", purple: "#6B4FA8", pink: "#B03A72", brown: "#8A5A2B",
  gray: "#5F6B66", grey: "#5F6B66", black: "#20302A", white: "#FFFFFF"
};

/* 编辑器的颜色条数据（前景 / 背景两组） */
const SWATCHES = {
  fg: [
    ["#C0392B", "红"], ["#C4701A", "橙"], ["#B8860B", "琥珀"], ["#2E7D32", "绿"],
    ["#127A6B", "青绿"], ["#2B5FA8", "蓝"],
    ["#6B4FA8", "紫"], ["#B03A72", "粉"], ["#5F6B66", "灰"]
  ],
  bg: [["#FFF3B0", "浅黄底"], ["#E8F3EE", "浅绿底"], ["#E9F0F8", "浅蓝底"], ["#F6EAEA", "浅红底"]]
};

export default {
  id: "md.color",
  name: "颜色语法",
  setup(api) {
    /** 颜色白名单：只接受安全值，避免 style 注入 */
    function safeColor(v) {
      if (!v) return null;
      const s = String(v).trim();
      const low = s.toLowerCase();
      if (NAMED_COLORS[low]) return NAMED_COLORS[low];
      if (/^#[0-9a-f]{3}$/i.test(s) || /^#[0-9a-f]{6}$/i.test(s) || /^#[0-9a-f]{8}$/i.test(s)) return s;
      if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d{1,3})\s*)?\)$/i.test(s)) return s;
      return null;
    }

    /** 行首颜色标签若挡在列表/标题标记前，移到标记之后，避免破坏块级语法 */
    function reorderColorTags(line) {
      const m = /^((?:\[(?:color|bg)=\s*[^\]\s]{1,40}\s*\])+)(.*)$/i.exec(line);
      if (!m) return line;
      const tags = m[1], rest = m[2];
      const bm = /^(#{1,6}\s+|>\s+|\d+\.\s+|[-*+]\s+\[[ xX]\]\s*|[-*+]\s+)/.exec(rest);
      if (!bm) return line;
      return bm[0] + tags + rest.slice(bm[0].length);
    }

    /** 把跨行的颜色区间拆成「每行独立闭合」，保证块级结构里也生效 */
    function expandColorSpans(src) {
      const lines = src.split("\n");
      const out = [];
      const stack = [];
      let inFence = false;

      for (let li = 0; li < lines.length; li++) {
        let line = lines[li];
        const reopenBefore = stack.slice();

        // 颜色标签包住代码围栏无意义：整行只保留围栏本身
        if (/(```|~~~)/.test(line) && /\[\/?\s*(?:color|bg)/i.test(line)) {
          line = line.replace(/\[\/?\s*(?:color|bg)\s*=?[^\]]*\]/gi, "").trim();
        }
        // 围栏内原样输出，不做任何改写
        if (/^\s*(```|~~~)/.test(line)) {
          inFence = !inFence;
          out.push({ text: line, reopen: [], blank: false });
          continue;
        }
        if (inFence) { out.push({ text: line, reopen: [], blank: false }); continue; }

        let res = "", i = 0, inCode = false;
        while (i < line.length) {
          const ch = line.charAt(i);
          if (ch === "`") { inCode = !inCode; res += ch; i++; continue; }
          if (inCode) { res += ch; i++; continue; }

          const open = /^\[(color|bg)=\s*([^\]\s]{1,40})\s*\]/i.exec(line.slice(i, i + 50));
          if (open && safeColor(open[2])) {
            stack.push({ tag: open[1].toLowerCase(), color: safeColor(open[2]), raw: open[0] });
            res += open[0];
            i += open[0].length;
            continue;
          }
          const close = /^\[\/(color|bg)\]/i.exec(line.slice(i, i + 10));
          if (close) {
            for (let k = stack.length - 1; k >= 0; k--) {
              if (stack[k].tag === close[1].toLowerCase()) { stack.splice(k, 1); break; }
            }
            res += close[0];
            i += close[0].length;
            continue;
          }
          res += ch;
          i++;
        }

        let closed = res;
        for (let c = stack.length - 1; c >= 0; c--) closed += "[/" + stack[c].tag + "]";
        const visible = closed.replace(/\[\/?(?:color|bg)[^\]]*\]/gi, "").trim();
        if (!visible) closed = "";
        out.push({ text: closed, reopen: reopenBefore, blank: !visible });
      }

      const result = [];
      for (let r = 0; r < out.length; r++) {
        let prefix = "";
        if (r > 0 && out[r].text) {
          for (let q = 0; q < out[r].reopen.length; q++) prefix += out[r].reopen[q].raw;
        }
        result.push(reorderColorTags(prefix + out[r].text));
      }
      return result.join("\n");
    }

    api.hooks.contribute(HOOKS.MD_LINE_PRE, expandColorSpans, { order: 10 });

    api.hooks.contribute(HOOKS.MD_INLINE, (src, i, ctx) => {
      if (src.charAt(i) !== "[") return null;
      const mOpen = /^\[(color|bg)=\s*([^\]\s]{1,40})\s*\]/i.exec(src.slice(i, i + 50));
      if (mOpen) {
        const col = safeColor(mOpen[2]);
        if (col) {
          ctx.state.colorDepth = (ctx.state.colorDepth || 0) + 1;
          return {
            html: mOpen[1].toLowerCase() === "bg"
              ? `<span style="background-color:${col};padding:0 .15em;border-radius:2px">`
              : `<span style="color:${col}">`,
            len: mOpen[0].length
          };
        }
      }
      const mClose = /^\[\/(color|bg)\]/i.exec(src.slice(i, i + 10));
      if (mClose) {
        if ((ctx.state.colorDepth || 0) > 0) {
          ctx.state.colorDepth--;
          return { html: "</span>", len: mClose[0].length };
        }
        return { out: "", len: mClose[0].length }; // 孤立闭合标签丢弃
      }
      return null;
    }, { order: 40 });

    // 未闭合的颜色自动收尾
    api.hooks.contribute(api.HOOKS.MD_CLOSER, ctx => {
      while ((ctx.state.colorDepth || 0) > 0) { ctx.state.colorDepth--; ctx.push("</span>"); }
    }, { order: 40 });

    // 计数：颜色标记不计字数
    api.hooks.contribute(HOOKS.MD_PLAIN_STRIP, t =>
      t.replace(/\[\/?\s*(?:color|bg)\s*=?[^\]]*\]/gi, ""), { order: 40 });


    /* ---- Markdown 编辑器颜色条：由本插件贡献，宿主只负责摆放 ---- */
    api.hooks.contribute(api.HOOKS.MD_EDITOR_EXTRA, ctx => {
      const { h } = api.dom;
      let cmode = "fg";
      const bar = h("div", { class: "md-colorbar" });
      bar.appendChild(h("span", {}, "文字色"));
      const modeFg = h("button", { class: "mode on", type: "button", "data-cmode": "fg" }, "前景");
      const modeBg = h("button", { class: "mode", type: "button", "data-cmode": "bg" }, "背景");
      const setMode = on => { modeFg.classList.toggle("on", on === "fg"); modeBg.classList.toggle("on", on === "bg"); cmode = on; };
      modeFg.addEventListener("click", () => setMode("fg"));
      modeBg.addEventListener("click", () => setMode("bg"));
      bar.append(modeFg, modeBg, h("span", { class: "sep" }));
      const applyColor = color => {
        const { before, after, inner } = api.services.get("md.color").wrapSel(ctx.colorSel.value, cmode, color);
        ctx.wrap(before, after, inner);
      };
      for (const [color, title] of SWATCHES.fg.concat(SWATCHES.bg)) {
        const b = h("button", { class: "sw", type: "button", title, "data-color": color });
        b.style.background = color;
        b.addEventListener("click", () => applyColor(color));
        bar.appendChild(b);
      }
      bar.appendChild(h("span", { class: "sep" }));
      const custom = h("input", { class: "custom", type: "color", value: "#C0392B", title: "自定义颜色" });
      custom.addEventListener("change", () => applyColor(custom.value));
      bar.appendChild(custom);
      const clr = h("button", { class: "clr", type: "button" }, "清除");
      clr.addEventListener("click", () => {
        const stripped = api.services.get("md.color").stripTags(ctx.colorSel.value);
        if (stripped !== ctx.colorSel.value) ctx.replaceSel(stripped);
      });
      bar.appendChild(clr);
      return bar;
    }, { order: 10 });

    api.services.register("md.color", {
      safeColor,
      palette: SWATCHES,
      wrapSel(sel, mode, color, fallback = "文字") {
        const tag = mode === "bg" ? "bg" : "color";
        const inner = sel || fallback;
        return { before: `[${tag}=${color}]`, after: `[/${tag}]`, inner };
      },
      stripTags(text) { return String(text || "").replace(/\[\/?(?:color|bg)=?[^\]]*\]/gi, ""); }
    });
  }
};
