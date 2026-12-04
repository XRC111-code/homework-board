/* 内核：DOM 工具。全部图标用 SVG 手绘路径，禁止 emoji 与外部图标库。 */

export function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  // 允许第二参直接传 class 字符串：h(tag, "cls", kids)；第三参为纯对象时按属性合并：h(tag, "cls", {html})
  if (typeof attrs === "string") {
    if (children && typeof children === "object" && !Array.isArray(children) && !(children instanceof Node)) {
      attrs = { class: attrs, ...children };
      children = [];
    } else attrs = { class: attrs };
  }
  // 允许 h(tag, [children]) / h(tag, childNode) 直接以第二参传子节点
  else if (Array.isArray(attrs) || attrs instanceof Node) { children = attrs; attrs = {}; }
  for (const [k, v] of Object.entries(attrs)) {
    if (/^\d+$/.test(k)) continue; // 容错：数组被误当 attrs 时不抛 InvalidCharacterError
    if (v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "text") el.textContent = v;
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false) el.setAttribute(k, String(v));
  }
  const kids = Array.isArray(children) ? children : [children];
  for (const c of kids) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function svg(markup, { viewBox = "0 0 16 16", cls = "" } = {}) {
  return `<svg viewBox="${viewBox}" fill="none"${cls ? ` class="${cls}"` : ""} aria-hidden="true">${markup}</svg>`;
}

export function pad2(n) { return (n < 10 ? "0" : "") + n; }

/** 注入一段样式（字符串或数组），返回撤销函数；owner 写进 data-plugin 便于定位来源 */
export function injectStyle(css, owner = "") {
  const list = Array.isArray(css) ? css : [css];
  const nodes = [];
  for (const text of list) {
    if (!text) continue;
    const el = document.createElement("style");
    if (owner) el.setAttribute("data-plugin", owner);
    el.textContent = String(text);
    document.head.appendChild(el);
    nodes.push(el);
  }
  return () => nodes.forEach(n => n.remove());
}

export function debounce(fn, ms = 120) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function throttleRaf(fn) {
  let queued = false, lastArgs = null;
  return (...args) => {
    lastArgs = args;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fn(...lastArgs); });
  };
}
