/* 内核：事件总线。所有跨插件通信必须经由此处（dsh：插件间不直接互相引用）。 */

export function createBus(logger) {
  const listeners = new Map(); // evt -> Set<fn>

  function on(evt, fn, opts = {}) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    if (opts.once) {
      const wrapped = (...args) => { off(evt, wrapped); fn(...args); };
      listeners.get(evt).delete(fn);
      listeners.get(evt).add(wrapped);
      return () => off(evt, wrapped);
    }
    return () => off(evt, fn);
  }

  function off(evt, fn) {
    const set = listeners.get(evt);
    if (set) set.delete(fn);
  }

  function emit(evt, ...args) {
    const set = listeners.get(evt);
    if (!set || !set.size) return;
    for (const fn of [...set]) {
      try {
        fn(...args);
      } catch (err) {
        logger.warn(`总线 "${evt}" 的监听器抛错`, (err && err.stack) || err);
      }
    }
  }

  return { on, off, emit };
}
