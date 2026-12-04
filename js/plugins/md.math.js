/* 插件：LaTeX 公式语法（KaTeX + mhchem）。
 * 挂载点：md.inline（$$ / $…$ / \[…\] / \(…\)）、md.plain.strip；
 * 服务键："math.render"(tex, display) —— 公式编辑器插件也用它做预览。 */
import { HOOKS } from "../core/kernel.js";
import { esc } from "../core/dom.js";

let katexWarned = false;

export default {
  id: "md.math",
  name: "公式语法",
  setup(api) {
    const escapeHtml = esc;

    function hasKatex() { return typeof katex !== "undefined"; }

    function renderMath(tex, display) {
      if (!hasKatex()) {
        if (!katexWarned) { katexWarned = true; api.logger.warn("KaTeX 未加载，公式按原文显示"); }
        return escapeHtml((display ? "$$" : "$") + tex + (display ? "$$" : "$"));
      }
      try {
        return katex.renderToString(tex, {
          displayMode: !!display, throwOnError: false, strict: "ignore", trust: false,
          output: "html"
        });
      } catch {
        return escapeHtml((display ? "$$" : "$") + tex + (display ? "$$" : "$"));
      }
    }

    /** 判断一段文本是否像公式：有 LaTeX 命令，或纯 ASCII 无空格且非中文 */
    function looksLikeMath(body) {
      if (!body || body.length > 300) return false;
      if (/^\s|\s$/.test(body)) return false;
      const hasCmd = /[\\^_{}=+\-*/<>]/.test(body);
      const cjk = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(body);
      const asciiOnly = !cjk && !/\s/.test(body) && /^[\x20-\x7e]+$/.test(body);
      return hasCmd || asciiOnly;
    }

    api.hooks.contribute(HOOKS.MD_INLINE, (src, i) => {
      // $$ 行间
      if (src.charAt(i) === "$" && src.charAt(i + 1) === "$") {
        const e = src.indexOf("$$", i + 2);
        if (e > -1) return { html: renderMath(src.slice(i + 2, e), true), len: e + 2 - i };
      }
      // \[ \] 行间（内容必须像公式，否则按转义方括号处理）
      if (src.charAt(i) === "\\" && src.charAt(i + 1) === "[") {
        const e = src.indexOf("\\]", i + 2);
        if (e > -1) {
          const b = src.slice(i + 2, e);
          if (looksLikeMath(b)) return { html: renderMath(b, true), len: e + 2 - i };
        }
      }
      // \( \) 行内
      if (src.charAt(i) === "\\" && src.charAt(i + 1) === "(") {
        const e = src.indexOf("\\)", i + 2);
        if (e > -1) {
          const b = src.slice(i + 2, e);
          if (looksLikeMath(b)) return { html: renderMath(b, false), len: e + 2 - i };
        }
      }
      // $…$ 行内
      if (src.charAt(i) === "$") {
        let j = i + 1, end = -1;
        const n = src.length;
        while (j < n) {
          const ch = src.charAt(j);
          if (ch === "\n") break;
          if (ch === "\\") { j += 2; continue; }
          if (ch === "$") { end = j; break; }
          j++;
        }
        if (end > i + 1) {
          const body = src.slice(i + 1, end);
          if (body.indexOf("$") < 0 && looksLikeMath(body)) {
            return { html: renderMath(body, false), len: end + 1 - i };
          }
        }
      }
      return null;
    }, { order: 10 });

    // 可见字数：\command 属于语法不计；$、^、{}、\\ 由内核统一清理
    api.hooks.contribute(HOOKS.MD_PLAIN_STRIP, t =>
      t.replace(/\\[a-zA-Z]+/g, "").replace(/\\(.)/g, "$1"), { order: 45 });

    api.services.register("math.render", renderMath);
    api.services.register("math.looksLike", looksLikeMath);
    api.services.register("math.available", () => hasKatex());
  }
};
