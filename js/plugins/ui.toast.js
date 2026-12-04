/* 插件：轻提示。服务键："ui.toast" —— 任何插件都可 toast，不必认识彼此。 */
import { h } from "../core/dom.js";

export default {
  id: "ui.toast",
  name: "轻提示",
  setup(api) {
    const node = h("div", { class: "toast", role: "status", "aria-live": "polite" }, "已保存");
    api.slots.mount("status", node, { order: 200 });
    let timer = null;

    function show(msg) {
      node.textContent = String(msg == null ? "" : msg);
      node.classList.add("show");
      clearTimeout(timer);
      timer = setTimeout(() => node.classList.remove("show"), 1900);
    }

    api.services.register("ui.toast", show);
  }
};
