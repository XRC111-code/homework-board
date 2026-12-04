/* 插件：顶栏骨架。品牌（手绘图标）+ 三个贡献区：
 *   - 信息片（topbar.meta：日期 / 统计，由其它插件贡献）
 *   - 动作按钮（topbar.actions：编辑 / 设置 / 清空，由对应功能插件贡献）
 *   - 中心区（插槽 topbar.center：顶栏时钟贡献）
 * 本插件不认识“编辑作业”“设置”是什么，只负责渲染贡献列表并触发命令。 */
import { h } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";

export default {
  id: "ui.topbar",
  name: "顶栏骨架",
  setup(api) {
    api.hooks.declare(HOOKS.TOPBAR_META, { desc: "顶栏信息小片" });
    api.hooks.declare(HOOKS.TOPBAR_ACTIONS, { desc: "顶栏动作按钮" });

    const brand = h("div", { class: "brand" }, [
      h("span", { class: "mark", html: iconMarkup("brand", { class: "mark" }) }),
      h("div", {}, [
        h("h1", {}, "今日作业"),
        h("div", { class: "sub" }, "HOMEWORK BOARD · PLUGIN")
      ])
    ]);

    const center = h("div", { class: "slot-center", "data-slot": "topbar.center" });
    api.slots.bind("topbar.center", center); // 嵌套插槽：顶栏时钟等往这里贡献
    const metaChip = h("div", { class: "meta", "aria-live": "polite" });
    const actions = h("div", { class: "top-right" }, [metaChip]);

    api.slots.mount("topbar", brand, { order: 10 });
    api.slots.mount("topbar", center, { order: 20 });
    api.slots.mount("topbar", actions, { order: 30 }); // 原版结构：meta 与按钮同为 .top-right 的子项

    function button(spec) {
      const el = h("button", {
        class: `btn ${spec.kind || ""}`.trim(),
        type: "button",
        title: spec.title || spec.label || "",
        "aria-label": spec.label || undefined
      });
      if (spec.icon) el.insertAdjacentHTML("afterbegin", iconMarkup(spec.icon, {}));
      if (spec.label) el.appendChild(h("span", { class: "lbl" }, spec.label));
      el.addEventListener("click", () => api.commands.run(spec.command, { button: el }));
      if (spec.onMount) spec.onMount(el); // 贡献者可拿到按钮引用（如“清空”改文案）
      return el;
    }

    function iconButton(spec) {
      const el = h("button", {
        class: `icon-btn ${spec.cls || ""}`.trim(), type: "button",
        title: spec.title || "", "aria-label": spec.label || ""
      });
      el.innerHTML = iconMarkup(spec.icon, {});
      el.addEventListener("click", () => api.commands.run(spec.command, { button: el }));
      if (spec.onMount) spec.onMount(el);
      return el;
    }

    const metaCache = new Map();
    const actionCache = new Map();

    function rebuild() {
      metaChip.textContent = "";
      for (const item of api.hooks.collect(HOOKS.TOPBAR_META)) {
        // 同一贡献物只实例化一次；rebuild 仅重新排布，避免监听器泄漏
        if (!metaCache.has(item)) metaCache.set(item, typeof item === "function" ? item() : item);
        const node = metaCache.get(item);
        if (node) metaChip.appendChild(node);
      }
      [...actions.querySelectorAll("button")].forEach(b => b.remove());
      for (const spec of api.hooks.collect(HOOKS.TOPBAR_ACTIONS)) {
        if (!actionCache.has(spec)) {
          actionCache.set(spec, spec.iconOnly ? iconButton(spec) : button(spec));
        }
        actions.appendChild(actionCache.get(spec));
      }
    }

    // 插件运行中仍可增删贡献：广播要求顶栏重建（热导入/移除插件时内核也会广播）
    api.bus.on("topbar.rebuild", rebuild);
    api.bus.on(EVENTS.APP_READY, rebuild);
    api.bus.on(EVENTS.PLUGINS_CHANGED, rebuild);

    api.services.register("ui.topbar.actions", {
      /** 让贡献者能改自己按钮的文案/状态（如“清空”二次确认） */
      findEl(commandId) {
        return [...actions.querySelectorAll("button")].find(b => {
          const spec = api.hooks.collect(HOOKS.TOPBAR_ACTIONS).find(s => s.command === commandId);
          return spec && b.title === (spec.title || spec.label);
        }) || null;
      }
    });
  }
};
