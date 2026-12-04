/* 插件：外观与显示策略。把设置值映射成 CSS 变量与 body class（与原实现一致），
 * 并声明外观类 schema（主题 / 强调色 / 圆角 / 密度 / 显示开关）。 */
import { EVENTS } from "../core/kernel.js";

/* #RRGGBB 调亮 / 调暗 */
function shade(hex, amt) {
  let c = hex.replace("#", "");
  if (c.length === 3) c = c.charAt(0) + c.charAt(0) + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2);
  const n = parseInt(c, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, bl = n & 255;
  const f = v => {
    const x = amt < 0 ? v * (1 + amt) : v + (255 - v) * amt;
    return Math.max(0, Math.min(255, Math.round(x)));
  };
  return "#" + ((1 << 24) + (f(r) << 16) + (f(g) << 8) + f(bl)).toString(16).slice(1);
}

const ACCENTS = ["#2E8B74", "#3F6FA8", "#6B5FA8", "#A85B5B", "#A9631F", "#5F7A32", "#B03A72", "#2F6F86"];

/** 显示类开关：设置键 -> body class（沿用旧版“class 控制、无需重渲染”的低开销做法） */
const VISIBILITY = {
  clock: "no-clock", showDate: "no-date", showStats: "no-stats",
  showIcons: "no-icons", showCount: "no-count", showIndex: "no-index",
  allowScroll: "no-scroll", fsDate: "no-fs-date", fsWeek: "no-fs-week"
};

export default {
  id: "theme.ui",
  name: "外观与显示策略",
  setup(api) {
    const darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    api.settings.declare([
      { key: "theme", group: "appearance", groupTitle: "外观", label: "主题", control: "segment",
        default: "light", options: [["light", "浅色"], ["dark", "深色"], ["auto", "跟随系统"]],
        validate: v => /^(light|dark|auto)$/.test(String(v)) ? String(v) : "light" },
      { key: "accent", group: "appearance", label: "强调色", control: "colors", default: "#2E8B74",
        options: ACCENTS,
        validate: v => /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#2E8B74" },
      { key: "radius", group: "appearance", label: "卡片圆角", control: "range",
        default: 16, min: 0, max: 24, step: 2, unit: "px",
        validate: v => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(0, Math.min(24, n)) : 16; } },
      { key: "density", group: "appearance", label: "内容密度", control: "segment",
        default: "normal", options: [["compact", "紧凑"], ["normal", "标准"], ["roomy", "宽松"]],
        valueLabel: { compact: "紧凑", normal: "标准", roomy: "宽松" },
        validate: v => /^(compact|normal|roomy)$/.test(String(v)) ? String(v) : "normal" },
      { key: "showDate", group: "board", groupTitle: "看板显示", label: "显示日期", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "showStats", group: "board", label: "显示科数 / 项数", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "showIcons", group: "board", label: "显示学科图标", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "showCount", group: "board", label: "显示项目计数", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "showIndex", group: "board", label: "显示序号", control: "switch", default: false,
        validate: v => typeof v === "boolean" ? v : false }
    ]);

    function isDark(settings) {
      if (settings.theme === "dark") return true;
      if (settings.theme === "auto") return !!(darkQuery && darkQuery.matches);
      return false;
    }

    function apply() {
      const s = api.services.get("store.settings");
      const v = { theme: s.get("theme"), accent: s.get("accent"), radius: s.get("radius"), density: s.get("density") };
      const root = document.documentElement;
      root.setAttribute("data-theme", isDark(v) ? "dark" : "light");
      root.style.setProperty("--accent", v.accent);
      root.style.setProperty("--accent-deep", shade(v.accent, -0.22));
      root.style.setProperty("--accent-soft", shade(v.accent, 0.86));
      root.style.setProperty("--radius", v.radius + "px");

      const b = document.body;
      b.setAttribute("data-density", v.density);
      for (const [key, cls] of Object.entries(VISIBILITY)) {
        b.classList.toggle(cls, !s.get(key));
      }
    }

    // 暴露给需要判断深色的插件（如全屏时钟背景）
    api.services.register("theme.isDark", () => isDark({ theme: api.services.get("store.settings").get("theme") }));

    api.bus.on(EVENTS.SETTINGS_CHANGED, apply);
    api.bus.on(EVENTS.APP_READY, apply);
    if (darkQuery) {
      const onScheme = () => { if (api.services.get("store.settings").get("theme") === "auto") apply(); };
      if (darkQuery.addEventListener) darkQuery.addEventListener("change", onScheme);
      else if (darkQuery.addListener) darkQuery.addListener(onScheme);
    }
  }
};
