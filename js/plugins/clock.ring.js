/* 插件：响铃。倒计时与闹钟共用的“到点提醒”能力。
 * 服务键："clock.ring" = { show(title, sub), hide(), isRinging() }
 * 响铃 = 独立浮层（ui.overlay） + WebAudio 短音；标题栏加实心圆点提示。
 * “稍后 5 分钟”只触发命令 countdown.snooze5 —— 若倒计时插件未启用，该按钮自动隐藏。 */
import { h } from "../core/dom.js";

export default {
  id: "clock.ring",
  name: "响铃",
  setup(api) {
    let audioCtx = null;
    let ringTimer = null;
    let ringing = false;

    function beep() {
      try {
        if (!audioCtx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          audioCtx = new AC();
        }
        if (audioCtx.state === "suspended") audioCtx.resume();
        const t0 = audioCtx.currentTime;
        [0, 0.22, 0.44].forEach((off, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = "sine";
          osc.frequency.value = i === 1 ? 880 : 660;
          gain.gain.setValueAtTime(0, t0 + off);
          gain.gain.linearRampToValueAtTime(0.18, t0 + off + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + off + 0.18);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(t0 + off);
          osc.stop(t0 + off + 0.2);
        });
      } catch { /* 无音频环境 */ }
    }

    const title = h("div", { class: "big" }, "时间到");
    const sub = h("div", { class: "sub" });
    const stopBtn = h("button", { class: "fs-btn primary", type: "button" }, "停止");
    const snoozeBtn = h("button", { class: "fs-btn", type: "button" }, "稍后 5 分钟");
    const actions = h("div", { class: "fs-actions" }, [stopBtn, snoozeBtn]);
    const node = h("div", { class: "fs-ring", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "fsRingTitle" },
      [title, sub, actions]);

    stopBtn.addEventListener("click", hide);
    snoozeBtn.addEventListener("click", () => {
      hide();
      api.commands.run("countdown.snooze5");
    });

    function show(t, s) {
      title.textContent = String(t || "时间到");
      sub.textContent = String(s || "");
      ringing = true;
      api.services.get("ui.overlay").open("clock.ring", node);
      beep();
      if (ringTimer) clearInterval(ringTimer);
      ringTimer = setInterval(beep, 1400);
      if (document.title.indexOf("●") !== 0) document.title = "● " + document.title;
    }

    function hide() {
      if (!ringing) return;
      ringing = false;
      api.services.get("ui.overlay").close("clock.ring");
      if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
      document.title = document.title.replace(/^● /, "");
    }

    api.bus.on(api.events.APP_READY, () => {
      if (!api.commands.get("countdown.snooze5")) snoozeBtn.style.display = "none";
    });

    api.services.register("clock.ring", { show, hide, isRinging: () => ringing });
  }
};
