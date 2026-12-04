/* 插件：闹钟（全屏时钟标签页贡献者 + 全页每分钟巡检）。
 * 注意：巡检不依赖全屏时钟是否打开——页面开着就生效（与原实现一致）。 */
import { h, pad2, esc } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS } from "../core/kernel.js";

const DAY = ["日", "一", "二", "三", "四", "五", "六"];

export default {
  id: "clock.alarm",
  name: "闹钟",
  setup(api) {
    const st = () => api.services.get("clock.fs.state").read();
    const save = () => api.services.get("clock.fs.state").save();
    const toast = msg => api.services.get("ui.toast")(msg);

    const timeIn = h("input", { type: "time", value: "07:00", "aria-label": "闹钟时间" });
    const labelIn = h("input", { type: "text", maxlength: "20", placeholder: "备注（可选）", "aria-label": "备注" });
    const daysBox = h("div", { class: "alarm-days", "aria-label": "重复" },
      [1, 2, 3, 4, 5, 6, 0].map(d => {
        const b = h("button", { type: "button", "data-d": String(d), "aria-pressed": "false" }, DAY[d]);
        b.addEventListener("click", () => {
          const on = b.getAttribute("aria-pressed") === "true";
          b.setAttribute("aria-pressed", on ? "false" : "true");
        });
        return b;
      }));
    const addBtn = h("button", { class: "fs-btn primary", type: "button" }, "添加");
    addBtn.addEventListener("click", addAlarm);

    const listUl = h("ul", { class: "alarm-list" });
    const panel = h("div", { class: "fs-panel", "data-panel": "alarm" }, [
      h("div", { class: "alarm-add" }, [timeIn, labelIn, daysBox, addBtn]),
      listUl,
      h("div", { class: "fs-hint", style: { position: "static", margin: "0" } }, "不选星期表示只响一次 · 闹钟需保持页面打开")
    ]);

    listUl.addEventListener("click", ev => {
      const t = ev.target.closest ? ev.target.closest("[data-alarm-toggle]") : null;
      if (t) {
        const a = st().alarms[+t.getAttribute("data-alarm-toggle")];
        if (a) { a.on = !a.on; a.lastFired = ""; save(); render(); }
        return;
      }
      const d = ev.target.closest ? ev.target.closest("[data-alarm-del]") : null;
      if (d) {
        st().alarms.splice(+d.getAttribute("data-alarm-del"), 1);
        save();
        render();
      }
    });

    function addAlarm() {
      const t = timeIn.value;
      if (!/^\d{2}:\d{2}$/.test(t)) { toast("请选择有效时间"); return; }
      const label = (labelIn.value || "").trim().slice(0, 20);
      const days = [];
      daysBox.querySelectorAll("button").forEach(b => {
        if (b.getAttribute("aria-pressed") === "true") days.push(+b.getAttribute("data-d"));
      });
      const o = st();
      o.alarms.push({ time: t, label, days, on: true, lastFired: "" });
      o.alarms.sort((a, b) => (a.time < b.time ? -1 : 1));
      save();
      render();
      labelIn.value = "";
      toast("已添加闹钟 " + t);
    }

    function render() {
      const alarms = st().alarms;
      if (!alarms.length) { listUl.innerHTML = ""; return; }
      listUl.innerHTML = alarms.map((a, i) => {
        const days = a.days && a.days.length
          ? a.days.slice().sort().map(d => DAY[d]).join(" ")
          : "仅一次";
        return '<li class="alarm-item' + (a.on ? "" : " off") + '">' +
          '<span class="at">' + esc(a.time) + "</span>" +
          '<span class="meta">' + days + (a.label ? " · <b>" + esc(a.label) + "</b>" : "") + "</span>" +
          '<button class="sw2" role="switch" aria-checked="' + (a.on ? "true" : "false") +
          '" data-alarm-toggle="' + i + '" aria-label="启用"></button>' +
          '<button class="del" data-alarm-del="' + i + '" aria-label="删除">' +
          iconMarkup("close", {}) + "</button></li>";
      }).join("");
    }

    /* ---- 每分钟巡检 ---- */
    let lastMinute = "";
    function check() {
      const alarms = st().alarms;
      if (!alarms.length) return;
      const d = new Date();
      const key = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
      if (key === lastMinute) return;
      lastMinute = key;
      const dow = d.getDay();
      for (const a of alarms) {
        if (!a.on || a.time !== key) continue;
        if (a.days && a.days.length && !a.days.includes(dow)) continue;
        if (a.lastFired === key) continue;
        a.lastFired = key;
        if (!a.days || !a.days.length) a.on = false; // 一次性闹钟响过就关
        save();
        render();
        api.services.get("clock.ring").show("闹钟 " + a.time, a.label || "时间到了");
        break;
      }
    }

    api.bus.on(api.events.APP_READY, () => {
      check();
      setInterval(check, 15000);
    });

    api.hooks.contribute(HOOKS.FS_TABS, {
      id: "alarm", title: "闹钟", panel,
      onShow: render
    }, { order: 40 });
  }
};
