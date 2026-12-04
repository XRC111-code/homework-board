/* 内核：DOM 插槽（shell slots）。index.html 只留占位节点，界面全部由插件贡献。
 * bind / mount 都返回注销函数：插件热卸载时只摘掉它自己那一段，不重排别人的节点。 */

const MARK = "hw-slot";

export function createSlots(logger) {
  const slots = new Map(); // id -> { el, items:[{order, seq, make, marker}] }
  let seq = 0;

  function bind(id, el) {
    if (!el) { logger.warn(`插槽 "${id}" 未在壳页面中找到`); return; }
    slots.set(id, { el, items: [] });
    return () => { if (slots.get(id) && slots.get(id).el === el) slots.delete(id); };
  }

  /** 自动扫描 [data-slot] 元素 */
  function bindAll(root = document) {
    root.querySelectorAll("[data-slot]").forEach(el => bind(el.getAttribute("data-slot"), el));
  }

  /** mount(id, node|fn, {order})：fn 在 flush 时执行 (api 无关)，返回 Node/string/null */
  function mount(id, make, opts = {}) {
    const s = slots.get(id);
    if (!s) { logger.warn(`插槽 "${id}" 不存在`); return; }
    const entry = { order: opts.order ?? 100, seq: seq++, make, marker: null };
    s.items.push(entry);
    return () => removeEntry(s, entry);
  }

  /** 摘掉一条贡献：它自己那个注释标记之后、到下一个标记之前的内容都属于它 */
  function removeEntry(s, entry) {
    const i = s.items.indexOf(entry);
    if (i >= 0) s.items.splice(i, 1);
    const start = entry.marker;
    entry.marker = null;
    if (!start || !start.parentNode) return;
    let n = start;
    while (n) {
      const next = n.nextSibling;
      if (n !== start && n.nodeType === 8 && n.data === MARK) break;
      n.remove();
      n = next;
    }
  }

  /** 按 order 实例化并挂进插槽 */
  function flush(id) {
    const s = slots.get(id);
    if (!s) return;
    const items = s.items.slice().sort((a, b) => a.order - b.order || a.seq - b.seq);
    s.el.textContent = "";
    for (const it of items) {
      const marker = document.createComment(MARK);
      s.el.appendChild(marker);
      it.marker = marker;
      let node = null;
      try { node = typeof it.make === "function" ? it.make() : it.make; }
      catch (err) { logger.warn(`插槽 "${id}" 的贡献物构造抛错`, err); continue; }
      if (node == null) continue;
      if (typeof node === "string") s.el.insertAdjacentHTML("beforeend", node);
      else s.el.appendChild(node);
    }
  }

  function flushAll() {
    for (const id of slots.keys()) flush(id);
  }

  function el(id) {
    const s = slots.get(id);
    return s ? s.el : null;
  }

  return { bind, bindAll, mount, flush, flushAll, el };
}
