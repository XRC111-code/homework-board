/* 插件：图片 / 链接 / 内联标签白名单语法。
 * 挂载点：md.inline（![alt|宽x高](url)、[label](url)、<https://…>、<u><sup> 等白名单标签）。
 * 服务键："media.sanitize"（md.core 的 marked 渲染器在运行期取用——注册时序无关）。 */
import { HOOKS } from "../core/kernel.js";
import { esc } from "../core/dom.js";

/** 图片地址白名单：http(s)、协议相对、相对路径、base64 位图（不含 svg，避免脚本） */
function safeImgSrc(v) {
  let s = String(v == null ? "" : v).trim();
  if (!s || s.length > 3000000) return null;
  if (/\s/.test(s) && !/^data:/i.test(s)) s = s.replace(/\s+/g, "%20");
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^\/\/[^\s"'<>]+$/.test(s)) return s;
  if (/^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^(\.{0,2}\/)/.test(s) && !/[\s"'<>]/.test(s)) return s;
  return null;
}

/** ![说明|宽](url) 或 ![说明|宽x高](url) 里的尺寸后缀 */
function parseImgAlt(alt) {
  const s = String(alt == null ? "" : alt);
  const m = /^(.*?)\|\s*(\d{1,4})(?:\s*[xX×]\s*(\d{1,4}))?\s*$/.exec(s);
  if (!m) return { text: s, w: 0, h: 0 };
  let w = +m[2];
  const h = m[3] ? +m[3] : 0;
  if (w < 8 || w > 1600) w = 0;
  if (h < 8 || h > 1600) h = 0;
  return { text: m[1].replace(/\s+$/, ""), w, h };
}

/** 扫描 [label](url "title") 结构；URL 里带括号也能正确处理 */
function scanLinkAt(src, i) {
  if (src.charAt(i) !== "[") return null;
  const n = src.length;
  let j = i + 1, depth = 0, labelEnd = -1;
  while (j < n) {
    const ch = src.charAt(j);
    if (ch === "\\") { j += 2; continue; }
    if (ch === "[") depth++;
    else if (ch === "]") {
      if (depth === 0) { labelEnd = j; break; }
      depth--;
    } else if (ch === "\n" && j - i > 4000) return null;
    j++;
  }
  if (labelEnd < 0) return null;
  if (src.charAt(labelEnd + 1) !== "(") return null;

  let k = labelEnd + 2, pd = 1;
  while (k < n) {
    const c2 = src.charAt(k);
    if (c2 === "\\") { k += 2; continue; }
    if (c2 === "(") pd++;
    else if (c2 === ")") { pd--; if (pd === 0) break; }
    k++;
  }
  if (k >= n) return null;

  const inner = src.slice(labelEnd + 2, k);
  let url = inner, title = "";
  const tm = /^(\S*?)(?:\s+["']([^"']*)["']|\s+\(([^)]*)\))?\s*$/.exec(inner);
  if (tm) { url = tm[1]; title = tm[2] || tm[3] || ""; }
  return { label: src.slice(i + 1, labelEnd), url: url.replace(/^<|>$/g, ""), title, end: k + 1 };
}

export default {
  id: "md.media",
  name: "图片链接语法",
  setup(api) {
    let parseInline = null; // 运行期从 md.core 取

    api.hooks.contribute(HOOKS.MD_INLINE, (src, i, ctx) => {
      const c = src.charAt(i);

      // 图片：整体吃掉，URL 里的 == 不会落进高亮判定（base64 补位就是 ==）
      if (c === "!" && src.charAt(i + 1) === "[") {
        const img = scanLinkAt(src, i + 1);
        if (img) {
          const isrc = safeImgSrc(img.url);
          const info = parseImgAlt(img.label);
          if (isrc) {
            let style = "";
            if (info.w) style += `width:${info.w}px;`;
            if (info.h) style += `height:${info.h}px;`;
            return {
              html: `<span class="md-img"><img src="${esc(isrc)}" alt="${esc(info.text)}"` +
                (img.title ? ` title="${esc(img.title)}"` : "") +
                (style ? ` style="${style}"` : "") +
                ' loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>',
              len: img.end - i
            };
          }
          return { html: `<span class="md-img-bad">${esc(info.text || "图片")}</span>`, len: img.end - i };
        }
      }

      // 链接：颜色标记不是链接，避让
      if (c === "[" && !/^\[\/?\s*(?:color|bg)/i.test(src.slice(i, i + 12))) {
        const lk = scanLinkAt(src, i);
        if (lk) {
          const href = String(lk.url || "");
          const label = lk.label || href;
          let labelHtml = esc(label);
          try { if (parseInline) labelHtml = parseInline(label); } catch {}
          if (/^(https?:|mailto:)/i.test(href)) {
            return {
              html: `<a href="${esc(href)}"${lk.title ? ` title="${esc(lk.title)}"` : ""}` +
                ' target="_blank" rel="noopener noreferrer">' + labelHtml + "</a>",
              len: lk.end - i
            };
          }
          return { html: labelHtml, len: lk.end - i };
        }
      }

      // 白名单内联标签：<u> <sup> <sub> <mark> <b> <i> <small> <kbd> <code> <br>（其余 HTML 会被转义）
      if (c === "<") {
        const tagM = /^<(u|sup|sub|mark|b|i|small|kbd|code|br\s*\/?)>/i.exec(src.slice(i, i + 12));
        if (tagM) {
          const tagName = tagM[1].toLowerCase().replace(/\s*\/?$/, "");
          return { html: `<${tagName}${tagName === "br" ? "/" : ""}>`, len: tagM[0].length };
        }
        const closeM = /^<\/(u|sup|sub|mark|b|i|small|kbd|code)>/i.exec(src.slice(i, i + 12));
        if (closeM) return { html: `</${closeM[1].toLowerCase()}>`, len: closeM[0].length };
      }

      return null;
    }, { order: 30 });

    // 计数：图片按固定权重（语法与 URL 不计），链接只算可见文字
    api.hooks.contribute(HOOKS.MD_PLAIN_STRIP, t => {
      t = t.replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, "\u56fe\u56fe\u56fe");
      t = t.replace(/!\[[^\]]*\]\[[^\]]*\]/g, "\u56fe\u56fe\u56fe");
      t = t.replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1");
      t = t.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1");
      t = t.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, "$1");
      return t;
    }, { order: 30 });

    api.bus.on(api.events.APP_READY, () => {
      parseInline = api.services.get("md.renderInline");
    });

    api.services.register("media.sanitize", { safeImgSrc, parseImgAlt, scanLinkAt });
  }
};
