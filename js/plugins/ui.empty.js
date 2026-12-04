/* 插件：空状态。看板没有作业时的手绘插画与引导；监听 board 状态做显隐。 */
import { h } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";

export default {
  id: "ui.empty",
  name: "空状态",
  setup(api) {
    const empty = h("div", { class: "empty", id: "empty" });
    empty.innerHTML = iconMarkup("emptyArt", { class: "art" });
    empty.appendChild(h("h2", {}, "还没有添加作业"));
    empty.appendChild(h("p", {},
      "按学科逐条添加作业项目，支持 Markdown。板块大小会随字数自动分配，没有作业的学科自动隐藏，整块看板始终铺满一屏。"));
    const actions = h("div", { class: "actions" });
    const start = h("button", { class: "btn primary lg", type: "button" });
    start.innerHTML = iconMarkup("plusLg", {}) + '<span class="lbl">开始添加</span>';
    start.addEventListener("click", () => api.commands.run("editor.open"));
    actions.appendChild(start);
    empty.appendChild(actions);
    empty.appendChild(h("span", { class: "hint", html: '按 <kbd>E</kbd> 随时编辑 · 内容自动保存在本机' }));

    api.slots.mount("main", empty, { order: 20 });

    api.bus.on("board:state", ({ has }) => {
      empty.style.display = has ? "none" : "flex";
      const board = api.services.get("board.api").boardEl();
      board.style.display = has ? "" : "none";
    });

    api.bus.on("board:stats", ({ subjects: n, items: k }) => {
      if (!n) empty.style.display = "flex";
    });
  }
};
