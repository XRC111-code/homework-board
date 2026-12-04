/* 插件：脚注语法。[^id] 引用 + [^id]: 定义 -> 上标 + 文末列表。
 * 挂载点：md.line.pre（抽定义）、md.inline（引用标记）、md.post（追加列表）。
 * marked 原生不支持脚注，全部在本插件内改写。 */
import { HOOKS } from "../core/kernel.js";
import { esc } from "../core/dom.js";

export default {
  id: "md.footnotes",
  name: "脚注语法",
  setup(api) {
    /* 行级预处理：收集定义，引用换成内部标记 \u0003fn:id\u0004 */
    function extractFootnotes(src, ctx) {
      const defs = {};
      const order = [];

      // 定义：行首 [^id]: 后接内容，允许缩进续行
      let text = src.replace(/^[ \t]*\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n[ \t]{2,}[^\n]*)*)/gm,
        (m, id, body) => {
          const clean = body.replace(/\n[ \t]+/g, " ").replace(/\s+/g, " ").trim();
          if (!(id in defs)) { defs[id] = clean; order.push(id); }
          return "";
        });

      if (!order.length) return src;

      const seen = {};
      let n = 0;
      text = text.replace(/\[\^([^\]\s]+)\]/g, (m, id) => {
        if (!(id in defs)) return m;
        if (!(id in seen)) { n++; seen[id] = n; }
        return "\u0003fn:" + id + "\u0004";
      });

      const items = order.filter(id => id in seen).map(id =>
        `<li id="fn-${esc(id)}"><span class="fn-num">${seen[id]}.</span> ${esc(defs[id])}` +
        ` <a class="fn-back" href="#fnref-${esc(id)}" aria-label="返回正文"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M13.5 8.5H3.2M6.8 4.2 2.6 8.5l4.2 4.3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></a>`);

      ctx.footnotesHtml = items.length
        ? `<section class="footnotes"><hr><ol>${items.join("")}</ol></section>`
        : "";
      return text;
    }

    api.hooks.contribute(HOOKS.MD_LINE_PRE, extractFootnotes, { order: 20 });

    /* 引用标记 -> 上标 */
    api.hooks.contribute(HOOKS.MD_INLINE, (src, i, ctx) => {
      if (src.charAt(i) !== "\u0003") return null;
      const fend = src.indexOf("\u0004", i + 1);
      if (fend <= i) return null;
      const fid = src.slice(i + 4, fend);
      ctx.state.fnSeen = ctx.state.fnSeen || {};
      ctx.state.fnSeen[fid] = ctx.state.fnSeen[fid] || (++ctx.state.fnCount);
      return {
        html: `<sup class="fn-ref" id="fnref-${esc(fid)}"><a href="#fn-${esc(fid)}">${ctx.state.fnSeen[fid]}</a></sup>`,
        len: fend + 1 - i
      };
    }, { order: 20 });

    api.hooks.contribute(HOOKS.MD_POST, (html, ctx) => html + (ctx.footnotesHtml || ""), { order: 20 });

    // 计数：脚注引用标记与定义整行不计（定义行由内核已剥离）
    api.hooks.contribute(HOOKS.MD_PLAIN_STRIP, t => t.replace(/\[\^[^\]\s]+\]/g, ""), { order: 20 });
  }
};
