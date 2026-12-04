/* 内核：设置“机制”。内核只登记 schema（分组、控件、默认值、校验），
 * 值的持久化由 store.settings 插件负责，界面渲染由 ui.settings 插件负责。 */

export function createSettingsApi() {
  const groups = [];            // [{id,title,order}]
  const entries = [];           // [{key, group, label, control, default, ...}]

  function declareGroup(id, { title, order = 100 } = {}) {
    if (!groups.find(g => g.id === id)) groups.push({ id, title: title || id, order });
    groups.sort((a, b) => a.order - b.order);
  }

  /** 插件声明自己的设置项（schema），可重复调用；返回注销函数 */
  function declare(list) {
    const keys = [];
    for (const s of list || []) {
      if (!s || !s.key) continue;
      const i = entries.findIndex(e => e.key === s.key);
      if (i >= 0) entries[i] = { ...entries[i], ...s };
      else entries.push({ control: "switch", group: "general", ...s });
      declareGroup(s.group, { title: s.groupTitle });
      keys.push(s.key);
    }
    return () => {
      for (const k of keys) {
        const i = entries.findIndex(e => e.key === k);
        if (i >= 0) entries.splice(i, 1);
      }
    };
  }

  /** 全部 schema（可选按 group 过滤），保持声明顺序 */
  function list(group) {
    return group == null ? entries.slice() : entries.filter(e => e.group === group);
  }

  function get(key) { return entries.find(e => e.key === key) || null; }

  function groupTitles() {
    return groups.map(g => ({ ...g, items: entries.filter(e => e.group === g.id) }));
  }

  /** 默认值快照 */
  function defaults() {
    const out = {};
    for (const e of entries) out[e.key] = e.default;
    return out;
  }

  /** 按 schema 校验单项（未注册或无校验器则原样返回） */
  function validate(key, val) {
    const e = get(key);
    if (!e) return val;
    try {
      return typeof e.validate === "function" ? e.validate(val) : val;
    } catch { return e.default; }
  }

  return { declareGroup, declare, list, get, groupTitles, defaults, validate };
}
