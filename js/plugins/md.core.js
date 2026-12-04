/* 插件：Markdown 渲染内核。
 * 它自己不认公式、颜色、高亮、脚注——这些全部是其它插件通过扩展点
 * md.line.pre / md.inline / md.post / md.plain.strip 挂进来的（dsh：能力来自注册，不来自 import）。
 * 服务键："md.render"(src->html)、"md.renderInline"(src->html)、"text.visibleLen"(src->字数) */
import { esc, h } from "../core/dom.js";
import { HOOKS } from "../core/kernel.js";
import { iconMarkup } from "../core/icons.js";

const PH_A = "\u0001T";
const PH_B = "\u0002";

export default {
  id: "md.core",
  name: "Markdown 渲染内核",
  setup(api) {
    let markedReady = false;

    function mediaSanitizer() {
      // 图片/链接的净化规则由 md.media 插件提供；未启用时退化为“只允许 http(s)/mailto”
      return api.services.tryGet("media.sanitize") || {
        safeImgSrc: v => (/^https?:\/\//i.test(String(v || "").trim()) ? String(v).trim() : null),
        parseImgAlt: () => ({ text: "", w: 0, h: 0 })
      };
    }

    function setupMarked() {
      if (markedReady || typeof marked === "undefined") return;
      markedReady = true;
      marked.use({
        gfm: true,
        breaks: true,
        renderer: {
          html: token => esc(token.text || ""),
          link(token) {
            const href = String(token.href || "");
            const label = this.parser.parseInline(token.tokens || []);
            if (!/^(https?:|mailto:)/i.test(href)) return label;
            return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
          },
          image(token) {
            const { safeImgSrc, parseImgAlt } = mediaSanitizer();
            const src = safeImgSrc(token.href);
            const info = parseImgAlt(token.text);
            if (!src) return `<span class="md-img-bad">${esc(info.text || "图片")}</span>`;
            let style = "";
            if (info.w) style += `width:${info.w}px;`;
            if (info.h) style += `height:${info.h}px;`;
            const title = token.title ? ` title="${esc(token.title)}"` : "";
            return `<span class="md-img"><img src="${esc(src)}" alt="${esc(info.text)}"${title}` +
              (style ? ` style="${style}"` : "") +
              ' loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>';
          },
          listitem(token) {
            let body = this.parser.parse(token.tokens || [], !!token.loose);
            if (!token.loose) body = body.replace(/^<p>/, "").replace(/<\/p>\s*$/, "");
            body = body.replace(/<p>\s*<\/p>\s*/g, "");
            if (token.task) {
              const on = token.checked ? " on" : "";
              const tick = token.checked ? iconMarkup("tick", {}) : "";
              return `<li class="task"><span class="cb${on}">${tick}</span><span class="tx">${body}</span></li>\n`;
            }
            return `<li>${body}</li>\n`;
          }
        }
      });
    }

    /* ---------- 单次扫描核心：只认「骨架」，具体语法交给匹配器 ---------- */
    function extractInline(src, ctx) {
      const out = [];
      const tokens = ctx.tokens;
      let i = 0;
      const n = src.length;
      let inFence = false, inCode = false;
      ctx.state.markOpen = false;
      ctx.state.colorDepth = 0;
      ctx.state.fnSeen = {};
      ctx.state.fnCount = 0;

      const matchers = api.hooks.collect(HOOKS.MD_INLINE);

      while (i < n) {
        const c = src.charAt(i);

        // 代码围栏：行首 ``` 或 ~~~，围栏内原样
        if ((i === 0 || src.charAt(i - 1) === "\n") &&
            (src.substr(i, 3) === "```" || src.substr(i, 3) === "~~~")) {
          inFence = !inFence;
          out.push(src.substr(i, 3));
          i += 3;
          continue;
        }
        if (inFence) { out.push(c); i++; continue; }

        // \$ 与 \\ 转义直传
        if (c === "\\" && (src.charAt(i + 1) === "$" || src.charAt(i + 1) === "\\")) {
          out.push(src.substr(i, 2));
          i += 2;
          continue;
        }
        // 行内代码：反引号成对切换，其间不解析
        if (c === "`") { inCode = !inCode; out.push(c); i++; continue; }
        if (inCode) { out.push(c); i++; continue; }

        // setext 标题下划线：整行只有 =
        if (c === "=" && (i === 0 || src.charAt(i - 1) === "\n")) {
          const setext = /^={2,}\s*(?:\n|$)/.exec(src.slice(i, i + 80));
          if (setext) { out.push(setext[0]); i += setext[0].length; continue; }
        }

        let hit = null;
        for (const m of matchers) {
          hit = m(src, i, ctx);
          if (hit) break;
        }
        if (hit) {
          if (hit.out != null) out.push(hit.out);
          else if (hit.html != null) {
            tokens.push(hit.html);
            out.push(PH_A + (tokens.length - 1) + PH_B);
          }
          i += hit.len;
          continue;
        }

        out.push(c);
        i++;
      }

      // 未闭合的高亮 / 颜色：各语法插件往 md.closer 扩展点注册收尾函数
      api.hooks.run("md.closer", ctx);
      return { text: out.join(""), tokens };
    }

    /** 中文常见序号写法统一成 Markdown 有序列表 */
    function normalizeMarkers(text) {
      return text
        .replace(/^([ \t]*)(\d+)[、）]\s*/gm, "$1$2. ")
        .replace(/^([ \t]*)[（(](\d+)[）)]\s*/gm, "$1$2. ");
    }

    function mdRender(src) {
      setupMarked();
      // 去掉控制字符：防止手输 \u0001/\u0003 等内部占位符串进渲染流程
      let text = String(src)
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

      const ctx = { tokens: [], state: {}, closers: [], footnotesHtml: "", push(html) { ctx.tokens.push(html); } };
      text = api.hooks.pipe(HOOKS.MD_LINE_PRE, text, ctx);

      const ex = extractInline(text, ctx);
      const body = normalizeMarkers(ex.text);

      let out;
      if (typeof marked === "undefined") {
        out = "<p>" + esc(body).replace(/\n/g, "<br>") + "</p>";
      } else {
        out = marked.parse(body);
      }
      out = out.replace(/\u0001T(\d+)\u0002/g, (_, k) => (ex.tokens[+k] != null ? ex.tokens[+k] : ""));
      out = api.hooks.pipe(HOOKS.MD_POST, out, ctx);
      return out;
    }

    /* ---------- 可见字数（排版权重）：语法剥离规则同样来自插件 ---------- */
    function plainLen(s) {
      let t = String(s == null ? "" : s).replace(/\r\n?/g, "\n");
      // 内核基础剥离：整行的块级记号与注释
      t = t.replace(/^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gm, "");
      t = t.replace(/^[ \t]*\[[^\]]+\]:[ \t]*\S.*$/gm, "");
      t = t.replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+\|?[ \t]*$/gm, "");
      t = t.replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "");
      t = t.replace(/^[ \t]*={2,}[ \t]*$/gm, "");
      t = t.replace(/<!--[\s\S]*?-->/g, "");

      // 语法插件各自的剥离规则（颜色标签、图片权重、公式符号、高亮记号……）
      t = api.hooks.pipe(HOOKS.MD_PLAIN_STRIP, t);

      // 行首块级标记
      t = t.replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?)/gm, "");
      t = t.replace(/^[ \t]*(?:[-*+][ \t]+\[[ xX]\][ \t]*|[-*+][ \t]+|\d{1,9}[.)][ \t]+)/gm, "");
      // 行内记号与残留
      t = t.replace(/`+/g, "");
      t = t.replace(/(\*\*|__|~~|==|\*|_)/g, "");
      t = t.replace(/<[/]?[a-zA-Z][^>]*>/g, "");
      t = t.replace(/&[a-zA-Z]{2,8};|&#\d{1,6};/g, "x");
      t = t.replace(/[|$\\{}^]/g, "");
      t = t.replace(/\s+/g, "");
      return t.length;
    }

    api.services.register("md.render", mdRender);
    api.services.register("md.renderInline", src => {
      setupMarked();
      if (typeof marked === "undefined") return esc(src);
      try { return marked.parseInline(String(src || "")); } catch { return esc(src); }
    });
    api.services.register("text.visibleLen", plainLen);
    api.services.register("md.escape", esc);
    api.services.register("md.h", h);
  }
};
