/* 入口：装配内核、装载插件、把装载结果挂到 window.__HB__（供调试与自检）。 */
import { createKernel, EVENTS } from "./core/kernel.js";

const kernel = createKernel();
window.__HB__ = kernel;

function showFatal(title, detail) {
  const box = document.getElementById("boot-error");
  if (!box) return;
  box.hidden = false;
  box.querySelector(".be-title").textContent = title;
  box.querySelector(".be-detail").textContent = detail;
}

kernel.boot().then(info => {
  const failed = info.status.filter(s => s.status === "failed" || s.status === "skipped");
  if (failed.length) {
    showFatal("部分插件加载失败", failed.map(f => `${f.id}: ${f.error || f.status}`).join("；"));
  }
  // 空状态与看板的最小壳由插槽渲染，这里只做兜底提示
  if (info.status.every(s => s.status === "disabled")) {
    showFatal("没有启用任何插件", "请检查 config/plugins.json");
  }
  document.dispatchEvent(new CustomEvent("hb:booted", { detail: info }));
}).catch(err => {
  console.error("[kernel] 启动失败", err);
  showFatal("启动失败", String(err && err.message ? err.message : err));
});
