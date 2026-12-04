/* 插件：图片查看。点击 .md 里的图片放大；加载完成触发看板重排；加载失败换占位符。
 * 用 ui.overlay 管理浮层（Esc 由快捷键插件统一退栈）。 */
import { h } from "../core/dom.js";
import { EVENTS } from "../core/kernel.js";

export default {
  id: "viewer.image",
  name: "图片查看",
  setup(api) {
    const pic = h("img", { alt: "" });
    const viewer = h("div", { class: "img-viewer", role: "dialog", "aria-modal": "true", "aria-label": "查看图片" }, [pic]);
    const overlay = () => api.services.get("ui.overlay");

    viewer.addEventListener("click", () => {
      overlay().close("viewer.image");
      pic.removeAttribute("src");
    });

    // 点击放大（图片链接除外，交给链接本身）
    document.addEventListener("click", ev => {
      const img = ev.target;
      if (!img || img.tagName !== "IMG") return;
      if (img === pic) return;
      if (!img.closest || !img.closest(".md")) return;
      if (img.closest("a")) return;
      ev.preventDefault();
      pic.src = img.src;
      pic.alt = img.getAttribute("alt") || "";
      overlay().open("viewer.image", viewer);
    });

    // 图片是异步撑高度的：加载完重排一次
    let refitTimer = null;
    function scheduleRefit() {
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => api.bus.emit(EVENTS.BOARD_REFIT), 140);
    }
    document.addEventListener("load", ev => {
      const el = ev.target;
      if (el && el.tagName === "IMG" && el.closest && el.closest(".md")) scheduleRefit();
    }, true);

    // 加载失败：换成占位符
    document.addEventListener("error", ev => {
      const el = ev.target;
      if (!el || el.tagName !== "IMG" || !el.closest || !el.closest(".md")) return;
      const ph = h("span", { class: "md-img-bad" }, (el.getAttribute("alt") || "图片") + " · 无法加载");
      if (el.parentNode) el.parentNode.replaceChild(ph, el);
      scheduleRefit();
    }, true);
  }
};
