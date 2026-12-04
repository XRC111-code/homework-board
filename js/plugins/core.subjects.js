/* 插件：学科数据。六科定义 + 手绘线性 SVG 图标；图标也注册进内核图标库。
 * 其它插件（看板 / 编辑面板 / 备份）只通过服务键 "subjects.list" 消费它。 */
import { registerIcon } from "../core/icons.js";

const SUBJECTS = [
  { key: "chinese", name: "语文", ink: "var(--r-ink)", soft: "var(--r-soft)", icon: "subj-chinese",
    svg: `<path d="M5 4.5h10.5L19 8v11.5H5z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 4.5V8h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.2 11.4h7.4M8.2 14.6h7.4M8.2 17.2h4.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>` },
  { key: "math", name: "数学", ink: "var(--m-ink)", soft: "var(--m-soft)", icon: "subj-math",
    svg: `<path d="M4 12.5l5.2-5.2M4 7.3l5.2 5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M14.2 8.2h6M17.2 5.2v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="16.9" cy="16.9" r="3.1" stroke="currentColor" stroke-width="1.7"/>` },
  { key: "english", name: "英语", ink: "var(--e-ink)", soft: "var(--e-soft)", icon: "subj-english",
    svg: `<path d="M4.4 5.2h8.4c1 0 1.6.6 1.6 1.6v11.4c0-.9-.6-1.4-1.6-1.4H4.4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M19.6 5.2h-3.6c-1 0-1.6.6-1.6 1.6v11.4c0-.9.6-1.4 1.6-1.4h3.6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7 9h4.4M7 12.2h4.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>` },
  { key: "physics", name: "物理", ink: "var(--p-ink)", soft: "var(--p-soft)", icon: "subj-physics",
    svg: `<circle cx="12" cy="12" r="2.1" fill="currentColor"/><ellipse cx="12" cy="12" rx="9" ry="3.9" stroke="currentColor" stroke-width="1.6"/><ellipse cx="12" cy="12" rx="9" ry="3.9" stroke="currentColor" stroke-width="1.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.9" stroke="currentColor" stroke-width="1.6" transform="rotate(120 12 12)"/>` },
  { key: "chemistry", name: "化学", ink: "var(--c-ink)", soft: "var(--c-soft)", icon: "subj-chemistry",
    svg: `<path d="M9.4 3.4h5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M10.3 3.6v5.6L5.6 17.9c-.7 1.3.2 2.7 1.7 2.7h9.4c1.5 0 2.4-1.4 1.7-2.7l-4.7-8.7V3.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.6 14.6h8.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10.8" cy="17.4" r=".95" fill="currentColor"/><circle cx="13.6" cy="19" r=".75" fill="currentColor"/>` },
  { key: "biology", name: "生物", ink: "var(--b-ink)", soft: "var(--b-soft)", icon: "subj-biology",
    svg: `<path d="M6.4 17.6c-2.6-4 .4-10.6 5.6-11.2 5.2-.6 7.6 3.4 5.6 7.2-2 3.8-7.4 4.6-11.2 4z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.2 16.6c1.4-3.4 4-6 7.4-7.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M11.6 13.2c.1-1.4-.2-2.6-.9-3.7M14.2 11.1c1.1 0 2.1.4 3 1.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>` }
];

SUBJECTS.forEach(s => registerIcon(s.icon, { markup: s.svg, viewBox: "0 0 24 24" }));

export default {
  id: "core.subjects",
  name: "学科数据",
  setup(api) {
    api.services.register("subjects.list", SUBJECTS.map(s => ({ ...s })));
    // 供其它插件把 key 换成定义
    const byKey = new Map(SUBJECTS.map(s => [s.key, s]));
    api.services.register("subjects.byKey", k => byKey.get(k) || null);
  }
};
