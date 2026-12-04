/* 插件：浮层栈。统一管理对话框 / 抽屉 / 全屏页的打开关闭与 Esc 退栈，
 * 替代原来按 z-index 硬编码的“Esc 关闭链”。服务键："ui.overlay"。 */

/* 各浮层的视觉层级参考（与 CSS z-index 保持一致），仅供调试与排序 */
const Z_NOTES = {
  "editor.panel": 41, "editor.md": 68, "editor.latex": 70,
  "clock.fs": 80, "settings": 92, "viewer.image": 94, "clock.ring": 96
};

export default {
  id: "ui.overlay",
  name: "浮层栈",
  setup(api) {
    const root = api.slots.el("overlays") || document.body;
    /* 全局共享蒙版：与原版一致，作为浮层兄弟层（z40），
     * 谁需要蒙版在 open(id, node, {backdrop:true}) 里声明，由栈统一开关 */
    const sharedBd = document.createElement("div");
    sharedBd.className = "backdrop";
    sharedBd.addEventListener("click", () => {
      const user = [...openStack].reverse().find(f => f.usesBd);
      if (user) close(user.id);
    });
    root.appendChild(sharedBd); // 立即可见（boot 的 flush 会重排插槽，见下 mount）
    api.slots.mount("overlays", () => sharedBd, { order: 0 }); // 作为所有浮层节点之前的兄弟
    let seq = 0;
    const openStack = []; // [{id, node, onClose, token}]
    const byId = new Map();

    function isOpen(id) { return byId.has(id); }

    const pendingRemoval = new Map();

    function removeFrame(id) {
      const frame = byId.get(id);
      if (!frame) return;
      byId.delete(id);
      const i = openStack.indexOf(frame);
      if (i >= 0) openStack.splice(i, 1);
      frame.node.classList.remove("show");
      if (frame.usesBd && !openStack.some(f => f.usesBd)) sharedBd.classList.remove("show");
      // 等过渡结束再摘除；若期间被重新打开，旧定时器作废（见 open）
      const t = setTimeout(() => {
        pendingRemoval.delete(id);
        if (!byId.has(id)) frame.node.remove();
      }, 280);
      pendingRemoval.set(id, t);
    }

    /** 打开浮层。是否先收起其它层由调用方决定（例如全屏时钟会显式关掉编辑器） */
    function open(id, node, opts = {}) {
      if (byId.has(id)) removeFrame(id); // 重开：先摘旧节点
      if (pendingRemoval.has(id)) { clearTimeout(pendingRemoval.get(id)); pendingRemoval.delete(id); }
      const token = ++seq;
      if (opts.cls) node.classList.add(opts.cls);
      root.appendChild(node);
      /* 双帧后加 .show，保证进入动画生效（与原 CSS 行为一致）。
       * 但窗口未显示时（桌面端 --hidden 启动 / 后台标签页）rAF 会被节流甚至不触发，
       * 于是浮层永远停在 opacity:0 —— 这时用定时器兜底，保证"打开"这件事一定可见。 */
      let shown = false;
      const reveal = () => {
        if (shown) return;
        shown = true;
        node.classList.add("show");
        if (opts.backdrop) sharedBd.classList.add("show");
      };
      requestAnimationFrame(() => requestAnimationFrame(reveal));
      setTimeout(reveal, 120);
      const frame = { id, node, onClose: opts.onClose || null, token, usesBd: !!opts.backdrop };
      openStack.push(frame);
      byId.set(id, frame);
      api.bus.emit(api.events.OVERLAY_OPENED, id);
      if (opts.focus !== false && opts.focusEl) {
        setTimeout(() => { try { opts.focusEl.focus({ preventScroll: true }); } catch {} }, opts.focusDelay ?? 200);
      }
      return id;
    }

    /** 只负责收场：移除节点、回调、通知 */
    function close(id) {
      const frame = byId.get(id);
      if (!frame) return false;
      removeFrame(id);
      api.bus.emit(api.events.OVERLAY_CLOSED, id);
      if (frame.onClose) { try { frame.onClose(); } catch (err) { api.logger.warn("onClose 抛错", err); } }
      return true;
    }

    /** 关闭最上层（Esc 用）；返回被关的 id，栈空返回 null */
    function closeTop() {
      const frame = openStack[openStack.length - 1];
      if (!frame) return null;
      close(frame.id);
      return frame.id;
    }

    /** 除 keepId 外全部关闭（全屏时钟打开时收起其它浮层，与原逻辑一致） */
    function closeOthers(keepId) {
      [...openStack].map(f => f.id).filter(id => id !== keepId).forEach(close);
    }

    api.services.register("ui.overlay", {
      open, close, isOpen, closeTop, closeOthers,
      top: () => (openStack.length ? openStack[openStack.length - 1].id : null)
    });
  }
};
