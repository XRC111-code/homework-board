/* 插件：全局快捷键。
 * 只做一件事：把命令注册表里带 keybind 的命令绑到键盘。
 * 规则与原实现一致：
 *  - Esc 永远优先：关掉当前最上层浮层（含输入框内）；
 *  - 纯字母 / 数字 / 空格在输入框内不触发；带 Ctrl/Cmd 的组合键始终可用；
 *  - 冲突消解 = 命令自己的 when() 谓词（谁条件满足谁响应）。 */

function parseCombo(combo) {
  const parts = combo.toLowerCase().split("+");
  const key = parts[parts.length - 1];
  return {
    key,
    ctrl: parts.includes("ctrl"),
    shift: parts.includes("shift"),
    meta: parts.includes("meta")
  };
}

function match(kb, ev) {
  let k = ev.key;
  if (k === "Escape") k = "esc";
  if (k.length === 1) k = k.toLowerCase();
  if (k !== kb.key) return false;
  const mod = ev.ctrlKey || ev.metaKey;
  if (kb.ctrl) { if (!mod) return false; }
  else if (mod) return false;
  if (kb.shift !== ev.shiftKey) return false;
  if (kb.meta && !ev.metaKey) return false;
  return true;
}

export default {
  id: "ui.shortcuts",
  name: "全局快捷键",
  setup(api) {
    api.settings.declare([{
      key: "shortcutList", group: "shortcuts", groupTitle: "快捷键",
      type: "custom", default: "",
      render(node, api2) {
        const { h } = api2.dom;
        const list = api2.commands.keybinds();
        if (!list.length) { node.appendChild(h("div", { class: "kbd-empty" }, "暂无快捷键")); return; }
        for (const kb of list) {
          const keys = kb.combo.split("+").map(k => k === " " ? "Space" : k.toUpperCase());
          node.appendChild(h("div", { class: "kbd-row" }, [
            h("span", {}, kb.label || kb.title || kb.id),
            h("span", { class: "keys" }, keys.join(" + "))
          ]));
        }
      }
    }]);
    api.commands.register({
      id: "overlay.close.top", title: "关闭当前对话框",
      run: () => api.services.get("ui.overlay").closeTop(),
      keybind: { combo: "esc", label: "Esc" }
    });

    api.bus.on(api.events.APP_READY, () => {
      document.addEventListener("keydown", ev => {
        // 每次按键现取命令表：热导入/移除的插件，其快捷键立即生效或失效
        const binds = api.commands.keybinds()
          .map(kb => ({ kb: kb, spec: parseCombo(kb.combo) }))
          .filter(x => x.spec.key);

        const tag = (ev.target && ev.target.tagName) || "";
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag);
        const mod = ev.ctrlKey || ev.metaKey;

        for (const { kb, spec } of binds) {
          if (!match(spec, ev)) continue;
          if (typing && !mod && spec.key !== "esc") continue; // 输入时只放行组合键与 Esc
          if (kb.when && !kb.when()) continue;
          ev.preventDefault();
          try { api.commands.run(kb.id); } catch (err) { api.logger.warn("命令执行失败 " + kb.id, err); }
          return;
        }
      });
    });
  }
};
