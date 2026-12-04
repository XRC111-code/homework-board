/* 插件：秒表（全屏时钟标签页贡献者）。 */
import { h, pad2 } from "../core/dom.js";
import { HOOKS } from "../core/kernel.js";

export default {
  id: "clock.stopwatch",
  name: "秒表",
  setup(api) {
    let elapsed = 0, startAt = 0, running = false;
    let laps = [];

    const hm = h("span", { class: "fs-hm" }, "00:00");
    const secEl = h("span", { class: "fs-sec" }, ":00");
    const msEl = h("span", { class: "fs-mer" }, ".00");
    const lapsUl = h("ul", { class: "sw-laps" });

    const startBtn = h("button", { class: "fs-btn primary", type: "button" }, "开始");
    const lapBtn = h("button", { class: "fs-btn", type: "button", disabled: true }, "计次");
    const resetBtn = h("button", { class: "fs-btn warn", type: "button", disabled: true }, "重置");
    startBtn.addEventListener("click", () => (running ? swPause() : swStart()));
    lapBtn.addEventListener("click", swLap);
    resetBtn.addEventListener("click", swReset);

    const panel = h("div", { class: "fs-panel", "data-panel": "stopwatch" }, [
      h("div", { class: "fs-time" }, [hm, secEl, msEl]),
      h("div", { class: "fs-actions" }, [startBtn, lapBtn, resetBtn]),
      lapsUl
    ]);

    function now() { return running ? elapsed + (Date.now() - startAt) : elapsed; }

    function fmt(ms) {
      const total = Math.max(0, Math.floor(ms));
      const cs = Math.floor(total / 10) % 100;
      const s = Math.floor(total / 1000) % 60;
      const m = Math.floor(total / 60000) % 60;
      const hh = Math.floor(total / 3600000);
      return { hm: pad2(hh) + ":" + pad2(m), sec: ":" + pad2(s), ms: "." + pad2(cs) };
    }

    function syncButtons() {
      startBtn.textContent = running ? "暂停" : (elapsed > 0 ? "继续" : "开始");
      lapBtn.disabled = !running;
      resetBtn.disabled = elapsed === 0 && !running;
    }

    function render() {
      const t = fmt(now());
      hm.textContent = t.hm;
      secEl.textContent = t.sec;
      msEl.textContent = t.ms;
    }

    function renderLaps() {
      lapsUl.innerHTML = laps.map((lap, i) => {
        const t = fmt(lap);
        const diff = i < laps.length - 1 ? lap - laps[i + 1] : lap;
        const dt = fmt(diff);
        return "<li><b>#" + (laps.length - i) + "</b>" +
          "<span>" + t.hm + t.sec + t.ms + "</span>" +
          '<span class="lap-diff">+' + dt.hm + dt.sec + dt.ms + "</span></li>";
      }).join("");
    }

    function swStart() {
      if (running) return;
      running = true;
      startAt = Date.now();
      syncButtons();
    }

    function swPause() {
      if (!running) return;
      elapsed = now();
      running = false;
      startAt = 0;
      render();
      syncButtons();
    }

    function swReset() {
      running = false;
      elapsed = 0;
      startAt = 0;
      laps = [];
      renderLaps();
      render();
      syncButtons();
    }

    function swLap() {
      if (!running) return;
      laps.unshift(now());
      if (laps.length > 100) laps.pop();
      renderLaps();
    }

    api.hooks.contribute(HOOKS.FS_TABS, {
      id: "stopwatch", title: "秒表", panel,
      tick: () => { if (running) render(); },
      onShow: () => { render(); syncButtons(); renderLaps(); },
      spaceRun: () => (running ? swPause() : swStart())
    }, { order: 30 });
  }
};
