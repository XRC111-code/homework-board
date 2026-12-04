/* 插件：==高亮== 语法。成对切换 <mark>，未闭合自动收尾。 */
import { HOOKS } from "../core/kernel.js";

export default {
  id: "md.highlight",
  name: "高亮语法",
  setup(api) {
    api.hooks.contribute(HOOKS.MD_INLINE, (src, i, ctx) => {
      if (src.charAt(i) === "=" && src.charAt(i + 1) === "=") {
        ctx.state.markOpen = !ctx.state.markOpen;
        return { html: ctx.state.markOpen ? "<mark>" : "</mark>", len: 2 };
      }
      return null;
    }, { order: 50 });

    api.hooks.contribute(HOOKS.MD_CLOSER, ctx => {
      if (ctx.state.markOpen) ctx.push("</mark>");
    }, { order: 50 });

    api.hooks.contribute(HOOKS.MD_PLAIN_STRIP, t => t.replace(/==/g, ""), { order: 50 });
  }
};
