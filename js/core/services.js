/* 内核：服务容器。dsh 式“按服务键发现”：插件 provide 服务、按名字消费，永不互相 import。
 * register / factory 都返回注销函数，供插件热卸载时收回自己提供的服务。 */

export function createServices(logger) {
  const entries = new Map(); // name -> { value, factory, made }

  function register(name, value) {
    if (entries.has(name)) throw new Error(`服务重复注册：${name}`);
    const e = { value };
    entries.set(name, e);
    return () => { if (entries.get(name) === e) entries.delete(name); };
  }

  /** 惰性服务：首次 get 时才构造，避免插件间初始化顺序死锁 */
  function factory(name, make) {
    if (entries.has(name)) throw new Error(`服务重复注册：${name}`);
    const e = { factory: make, made: false };
    entries.set(name, e);
    return () => { if (entries.get(name) === e) entries.delete(name); };
  }

  function get(name) {
    const e = entries.get(name);
    if (!e) throw new Error(`找不到服务 "${name}"：提供它的插件未启用或加载失败`);
    if (e.factory && !e.made) {
      e.value = e.factory();
      e.made = true;
      e.factory = null;
    }
    return e.value;
  }

  function tryGet(name) {
    return entries.has(name) ? get(name) : null;
  }

  function has(name) { return entries.has(name); }

  function keys() { return [...entries.keys()]; }

  return { register, factory, get, tryGet, has, keys };
}
