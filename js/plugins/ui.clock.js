/* 插件：顶栏时钟。秒针对齐到整秒、12/24 小时、日期信息片。
 * “全屏时钟”按钮只是触发命令 clock.fs.toggle —— 本插件并不认识全屏时钟。 */
import { h, pad2 } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";

export default {
  id: "ui.clock",
  name: "顶栏时钟",
  setup(api) {
    let timer = null, alignTimer = null;

    const clock = h("div", { class: "clock", role: "timer", "aria-live": "off", title: "当前时间" });
    const hm = h("span", { class: "hm" }, "--:--");
    const sec = h("span", { class: "sec" }, ":--");
    const mer = h("span", { class: "mer" });
    clock.append(hm, sec, mer);

    const fsBtn = h("button", { class: "icon-btn", type: "button", title: "全屏时钟（F）", "aria-label": "全屏时钟" });
    fsBtn.innerHTML = iconMarkup("expand", { viewBox: "0 0 20 20" });
    fsBtn.addEventListener("click", () => api.commands.run("clock.fs.toggle"));

    const center = h("div", { class: "clock-center" }, [clock, fsBtn]);

    api.settings.declare([
      { key: "clock", group: "clock", groupTitle: "时钟", label: "在看板顶栏显示时钟", control: "switch",
        default: true, validate: v => typeof v === "boolean" ? v : true },
      { key: "clockSec", group: "clock", label: "显示秒数", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true },
      { key: "clock24", group: "clock", label: "24 小时制", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true }
    ]);

    function s(key) { return api.services.get("store.settings").get(key); }

    function updateClock(force) {
      if (!s("clock") && !force) return;
      const d = new Date();
      let hh = d.getHours();
      const m = d.getMinutes(), ss = d.getSeconds();
      let suffix = "";
      if (!s("clock24")) {
        suffix = hh < 12 ? "AM" : "PM";
        hh = hh % 12;
        if (hh === 0) hh = 12;
      }
      hm.textContent = pad2(hh) + ":" + pad2(m);
      sec.textContent = ":" + pad2(ss);
      mer.textContent = suffix;
    }

    function startClock() {
      stopClock();
      updateClock(true);
      if (!s("clock")) return;
      // 对齐到整秒再走，避免秒数跳格
      const delay = 1000 - new Date().getMilliseconds();
      alignTimer = setTimeout(() => {
        alignTimer = null;
        if (!s("clock")) return;
        updateClock(true);
        timer = setInterval(updateClock, 1000);
      }, delay);
    }

    function stopClock() {
      if (alignTimer) { clearTimeout(alignTimer); alignTimer = null; }
      if (timer) { clearInterval(timer); timer = null; }
    }

    // 日期信息片（贡献给顶栏 meta 区）：跨天时自己刷新文本，不重建顶栏
    api.hooks.contribute(HOOKS.TOPBAR_META, () => {
      const el = h("span", { class: "dateline" });
      let lastDay = -1;
      const paint = () => {
        const d = new Date();
        if (d.getDate() === lastDay) return;
        lastDay = d.getDate();
        const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
        el.innerHTML = '<span class="dot"></span>' + (d.getMonth() + 1) + "月" + d.getDate() + "日 · " + week;
      };
      paint();
      setInterval(paint, 30000);
      return el;
    }, { order: 10 });

    api.slots.mount("topbar.center", center, { order: 10 });

    // 供全屏时钟等复用：把 Date 转成 {h, m, s, mer} 显示部件
    api.services.register("clock.format", d => {
      let hh = d.getHours();
      let suffix = "";
      if (!s("clock24")) {
        suffix = hh < 12 ? "AM" : "PM";
        hh = hh % 12;
        if (hh === 0) hh = 12;
      }
      return { h: hh, m: d.getMinutes(), s: d.getSeconds(), mer: suffix, hh: pad2(hh), mm: pad2(d.getMinutes()), ss: pad2(d.getSeconds()) };
    });

    api.bus.on(EVENTS.SETTINGS_CHANGED, ({ key }) => {
      if (key === "clock" || key === "clock24" || key === "clockSec") {
        sec.style.display = s("clockSec") ? "" : "none";
        mer.style.display = s("clock24") ? "none" : "";
        if (s("clock")) startClock();
        else stopClock();
      }
    });

    api.bus.on(EVENTS.APP_READY, () => {
      sec.style.display = s("clockSec") ? "" : "none";
      mer.style.display = s("clock24") ? "none" : "";
      startClock();
    });
}
};
