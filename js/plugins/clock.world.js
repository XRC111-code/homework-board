/* 插件：世界时钟（全屏时钟标签页贡献者）。 */
import { h, esc } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS } from "../core/kernel.js";

const WORLD_CITIES = [
  { id: "Asia/Shanghai", name: "北京", sub: "中国" },
  { id: "Asia/Tokyo", name: "东京", sub: "日本" },
  { id: "Asia/Seoul", name: "首尔", sub: "韩国" },
  { id: "Asia/Singapore", name: "新加坡", sub: "新加坡" },
  { id: "Asia/Bangkok", name: "曼谷", sub: "泰国" },
  { id: "Asia/Dubai", name: "迪拜", sub: "阿联酋" },
  { id: "Asia/Kolkata", name: "新德里", sub: "印度" },
  { id: "Europe/London", name: "伦敦", sub: "英国" },
  { id: "Europe/Paris", name: "巴黎", sub: "法国" },
  { id: "Europe/Berlin", name: "柏林", sub: "德国" },
  { id: "Europe/Moscow", name: "莫斯科", sub: "俄罗斯" },
  { id: "America/New_York", name: "纽约", sub: "美国" },
  { id: "America/Chicago", name: "芝加哥", sub: "美国" },
  { id: "America/Los_Angeles", name: "洛杉矶", sub: "美国" },
  { id: "America/Sao_Paulo", name: "圣保罗", sub: "巴西" },
  { id: "Australia/Sydney", name: "悉尼", sub: "澳大利亚" },
  { id: "Pacific/Auckland", name: "奥克兰", sub: "新西兰" },
  { id: "UTC", name: "UTC", sub: "协调世界时" }
];

function cityTime(tz) {
  try {
    const fmt = new Intl.DateTimeFormat("zh-CN", {
      timeZone: tz, hour: "2-digit", minute: "2-digit",
      hour12: false, weekday: "short"
    });
    let hh = "", mm = "", wd = "";
    fmt.formatToParts(new Date()).forEach(p => {
      if (p.type === "hour") hh = p.value;
      if (p.type === "minute") mm = p.value;
      if (p.type === "weekday") wd = p.value;
    });
    if (hh === "24") hh = "00";
    // 与本地日期比较，判断是否跨天
    const local = new Date();
    const localKey = local.getFullYear() * 10000 + (local.getMonth() + 1) * 100 + local.getDate();
    const there = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const diff = parseInt(there.replace(/-/g, ""), 10) - localKey;
    return { hm: hh + ":" + mm, wd, diff };
  } catch {
    return { hm: "--:--", wd: "", diff: 0 };
  }
}

export default {
  id: "clock.world",
  name: "世界时钟",
  setup(api) {
    const st = () => api.services.get("clock.fs.state").read();
    const save = () => api.services.get("clock.fs.state").save();
    const toast = msg => api.services.get("ui.toast")(msg);
    const maxCities = api.config.maxCities || 12;

    const sel = h("select", { "aria-label": "选择城市" },
      WORLD_CITIES.map(c => h("option", { value: c.id }, c.name + " · " + c.sub)));
    const addBtn = h("button", { class: "fs-btn primary", type: "button" }, "添加城市");
    addBtn.addEventListener("click", () => {
      const id = sel.value;
      if (!id) return;
      const o = st();
      if (o.world.includes(id)) { toast("该城市已在列表中"); return; }
      if (o.world.length >= maxCities) { toast("最多添加 " + maxCities + " 个城市"); return; }
      o.world.push(id);
      save();
      render();
    });

    const listUl = h("ul", { class: "world-list" });
    const panel = h("div", { class: "fs-panel", "data-panel": "world" }, [
      h("div", { class: "world-add" }, [sel, addBtn]),
      listUl
    ]);

    listUl.addEventListener("click", ev => {
      const d = ev.target.closest ? ev.target.closest("[data-world-del]") : null;
      if (!d) return;
      const o = st();
      o.world.splice(+d.getAttribute("data-world-del"), 1);
      save();
      render();
    });

    function render() {
      const world = st().world;
      if (!world.length) { listUl.innerHTML = ""; return; }
      listUl.innerHTML = world.map((id, i) => {
        const city = WORLD_CITIES.find(c => c.id === id);
        if (!city) return "";
        const t = cityTime(id);
        const dayTag = t.diff > 0 ? "明天" : t.diff < 0 ? "昨天" : "";
        return '<li class="world-item">' +
          '<span class="city"><b>' + esc(city.name) + "</b><span>" + esc(city.sub) + " · " + t.wd + "</span></span>" +
          (dayTag ? '<span class="day">' + dayTag + "</span>" : "") +
          '<span class="t">' + t.hm + "</span>" +
          '<button class="del" data-world-del="' + i + '" aria-label="删除">' +
          iconMarkup("close", {}) + "</button></li>";
      }).join("");
    }

    // 世界时钟页：每 10 秒刷新一次
    let lastWorld = 0;
    api.hooks.contribute(HOOKS.FS_TABS, {
      id: "world", title: "世界时钟", panel,
      tick: () => {
        const now = Date.now();
        if (now - lastWorld > 10000) { lastWorld = now; render(); }
      },
      onShow: () => { lastWorld = Date.now(); render(); }
    }, { order: 50 });
  }
};
