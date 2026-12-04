/* 插件：倒计时（全屏时钟的一个标签页，挂到 clock.fs.tabs 扩展点）。 */
import { h, pad2 } from "../core/dom.js";
import { HOOKS } from "../core/kernel.js";

export default {
  id: "clock.countdown",
  name: "倒计时",
  requires: ["clock.fs", "clock.ring"],
  setup(api) {
    const st = () => api.services.get("clock.fs.state").read();
    const save = () => api.services.get("clock.fs.state").save();
    const toast = msg => api.services.get("ui.toast")(msg);

    let cdLeft = st().cdTotal, cdRunning = false, cdEndAt = 0;

    const hm = h("span", { class: "fs-hm" }, "00:00");
    const secEl = h("span", { class: "fs-sec" }, ":00");
    const bar = h("i");
    const progress = h("div", { class: "cd-progress" }, [bar]);

    const presets = [60, 180, 300, 600, 900, 1800, 2700, 3600];
    const presetNames = ["1 分钟", "3 分钟", "5 分钟", "10 分钟", "15 分钟", "30 分钟", "45 分钟", "1 小时"];
    const presetBox = h("div", { class: "cd-presets", id: "cdPresets" },
      presets.map((p, i) => {
        const b = h("button", { type: "button", "data-sec": String(p) }, presetNames[i]);
        b.addEventListener("click", () => cdSetTotal(p));
        return b;
      }));

    const inH = h("input", { type: "number", min: "0", max: "99", value: "0", "aria-label": "小时" });
    const inM = h("input", { type: "number", min: "0", max: "59", value: "5", "aria-label": "分钟" });
    const inS = h("input", { type: "number", min: "0", max: "59", value: "0", "aria-label": "秒" });
    const setBtn = h("button", { class: "fs-btn", type: "button" }, "设定");
    setBtn.addEventListener("click", () => {
      const total = Math.max(0, Math.min(99, +inH.value || 0)) * 3600 +
        Math.max(0, Math.min(59, +inM.value || 0)) * 60 +
        Math.max(0, Math.min(59, +inS.value || 0));
      if (total <= 0) { toast("请设置大于 0 的时间"); return; }
      cdSetTotal(total);
    });
    const custom = h("div", { class: "cd-custom" }, [
      h("span", {}, "自定义"), inH, h("span", {}, "时"), inM, h("span", {}, "分"), inS, h("span", {}, "秒"), setBtn
    ]);

    const startBtn = h("button", { class: "fs-btn primary", type: "button" }, "开始");
    const pauseBtn = h("button", { class: "fs-btn", type: "button", disabled: true }, "暂停");
    const resetBtn = h("button", { class: "fs-btn warn", type: "button" }, "重置");
    startBtn.addEventListener("click", cdStart);
    pauseBtn.addEventListener("click", cdPause);
    resetBtn.addEventListener("click", cdReset);

    const panel = h("div", { class: "fs-panel fs-count", "data-panel": "count" }, [
      h("div", { class: "fs-time" }, [hm, secEl]),
      progress, presetBox, custom,
      h("div", { class: "fs-actions" }, [startBtn, pauseBtn, resetBtn]),
      h("div", { class: "fs-hint", style: { position: "static", margin: "0" } }, "倒计时结束时响铃提示")
    ]);

    function fmt(totalSec) {
      const s = Math.max(0, Math.floor(totalSec));
      const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
      return { hm: pad2(hh) + ":" + pad2(m), sec: ":" + pad2(ss) };
    }

    function render() {
      const t = fmt(cdLeft);
      hm.textContent = t.hm;
      secEl.textContent = t.sec;
      const total = st().cdTotal;
      const pct = total > 0 ? (1 - cdLeft / total) * 100 : 0;
      bar.style.width = Math.max(0, Math.min(100, pct)) + "%";
      progress.classList.toggle("done", cdLeft <= 0);
    }

    function syncButtons() {
      const total = st().cdTotal;
      startBtn.disabled = cdRunning || cdLeft <= 0;
      pauseBtn.disabled = !cdRunning;
      resetBtn.disabled = false;
      startBtn.textContent = cdRunning ? "运行中" : (cdLeft < total ? "继续" : "开始");
    }

    function cdSetTotal(sec) {
      sec = Math.max(1, Math.min(359999, Math.floor(sec)));
      const o = st();
      o.cdTotal = sec;
      save();
      cdLeft = sec;
      cdRunning = false;
      cdEndAt = 0;
      render();
      syncButtons();
    }

    function cdStart() {
      if (cdLeft <= 0) return;
      cdRunning = true;
      cdEndAt = Date.now() + cdLeft * 1000;
      syncButtons();
    }

    function cdPause() {
      if (!cdRunning) return;
      cdLeft = Math.max(0, Math.round((cdEndAt - Date.now()) / 1000));
      cdRunning = false;
      cdEndAt = 0;
      render();
      syncButtons();
    }

    function cdReset() {
      cdRunning = false;
      cdEndAt = 0;
      cdLeft = st().cdTotal;
      api.services.get("clock.ring").hide();
      render();
      syncButtons();
    }

    /** 稍后 5 分钟：显式重置为 300 秒并立即开始（顺序不能反） */
    function snooze5() {
      const o = st();
      o.cdTotal = 300;
      save();
      cdLeft = 300;
      cdEndAt = Date.now() + 300 * 1000;
      cdRunning = true;
      render();
      syncButtons();
      api.services.get("clock.fs").setTab("count");
      toast("已设置 5 分钟后再提醒");
    }

    function tick() {
      // 倒计时在任何标签页下都要走，才能按时响铃
      if (!cdRunning) return;
      const left = Math.round((cdEndAt - Date.now()) / 1000);
      if (left <= 0) {
        cdLeft = 0;
        cdRunning = false;
        cdEndAt = 0;
        syncButtons();
        render();
        api.services.get("clock.ring").show("时间到", "倒计时结束");
      } else if (left !== cdLeft) {
        cdLeft = left;
        if (api.services.get("clock.fs").currentTab() === "count") render();
      }
    }

    api.commands.register({ id: "countdown.snooze5", title: "稍后 5 分钟再提醒", run: snooze5 });

    api.hooks.contribute(HOOKS.FS_TABS, {
      id: "count", title: "倒计时", panel,
      tick,
      onShow: () => { render(); syncButtons(); },
      spaceRun: () => (cdRunning ? cdPause() : cdStart())
    }, { order: 20 });
  }
};
