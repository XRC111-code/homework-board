/* 内核：命令注册表。按钮、快捷键、浮层关闭等都是“命令”，
 * 插件贡献 {id, title, run, keybind}，由快捷键插件统一绑定，互不认识。 */

export function createCommands(logger) {
  const map = new Map();

  function register(cmd) {
    if (!cmd || !cmd.id || typeof cmd.run !== "function") {
      throw new Error("命令必须包含 id 和 run 函数");
    }
    if (map.has(cmd.id)) logger.warn(`命令重复注册：${cmd.id}`);
    const entry = { group: "", ...cmd };
    map.set(cmd.id, entry);
    return () => { if (map.get(cmd.id) === entry) map.delete(cmd.id); };
  }

  function run(id, arg) {
    const cmd = map.get(id);
    if (!cmd) { logger.warn(`未注册的命令：${id}`); return undefined; }
    return cmd.run(arg);
  }

  function get(id) { return map.get(id) || null; }
  function list() { return [...map.values()]; }

  /** 所有带键位的命令（供 ui.shortcuts 绑定与帮助页展示） */
  function keybinds() {
    return list().filter(c => c.keybind).map(c => ({ id: c.id, title: c.title, ...c.keybind }));
  }

  return { register, run, get, list, keybinds };
}
