/* 内核：扩展点（hooks）。功能之间通过挂载点组合，而不是硬编码调用链。
 * contribute(id, item, {order})：order 越小越先执行；同 order 按注册先后。
 * item 可以是函数（参与执行）或任意数据（参与收集）。 */

export function createHooks(logger) {
  const points = new Map();   // id -> { meta, items: [{order, seq, item}] }
  let seq = 0;

  function declare(id, meta = {}) {
    if (!points.has(id)) points.set(id, { meta, items: [] });
    return id;
  }

  function contribute(id, item, opts = {}) {
    declare(id);
    const p = points.get(id);
    const entry = { order: opts.order ?? 100, seq: seq++, item };
    p.items.push(entry);
    return () => {
      const i = p.items.indexOf(entry);
      if (i >= 0) p.items.splice(i, 1);
    };
  }

  /** 按 order 排序收集贡献物（数据型扩展点用） */
  function collect(id) {
    const p = points.get(id);
    if (!p) return [];
    return p.items
      .slice()
      .sort((a, b) => a.order - b.order || a.seq - b.seq)
      .map(x => x.item);
  }

  /** 依次调用函数型贡献物：适合“处理器列表” */
  function run(id, ...args) {
    for (const fn of collect(id)) {
      if (typeof fn === "function") {
        try { fn(...args); } catch (err) { logger.warn(`扩展点 "${id}" 处理器抛错`, err); }
      }
    }
  }

  /** 瀑布式改写：value 依次流过每个贡献函数 */
  function pipe(id, value, ...rest) {
    for (const fn of collect(id)) {
      if (typeof fn !== "function") continue;
      try {
        const next = fn(value, ...rest);
        if (next !== undefined) value = next;
      } catch (err) {
        logger.warn(`扩展点 "${id}" 变换器抛错`, err);
      }
    }
    return value;
  }

  /** 首个非 null 结果胜出（如内联语法匹配器） */
  function first(id, ...args) {
    for (const fn of collect(id)) {
      if (typeof fn !== "function") continue;
      const r = fn(...args);
      if (r != null) return r;
    }
    return null;
  }

  function meta(id) {
    const p = points.get(id);
    return p ? p.meta : null;
  }

  return { declare, contribute, collect, run, pipe, first, meta };
}
