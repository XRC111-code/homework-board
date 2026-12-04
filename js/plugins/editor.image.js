/* 插件：图片上传。本地文件 -> canvas 等比压缩 -> base64 内嵌。
 * 纯离线：不发任何请求；只贡献一个“上传”按钮 + 隐藏 file input + 拖拽/粘贴处理。
 * 服务键："image.compress"(file -> {url,w,h}) */
import { h } from "../core/dom.js";
import { HOOKS } from "../core/kernel.js";

export default {
  id: "editor.image",
  name: "图片上传",
  requires: ["editor.md", "md.media"],
  setup(api) {
    const cfg = {
      maxEdge: api.config.maxEdge || 1000,
      quality: api.config.quality || 0.78,
      maxBytes: api.config.maxBytes || 260 * 1024
    };

    const toast = msg => api.services.get("ui.toast")(msg);
    const fileInput = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true });

    function readFileAsDataURL(file) {
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = () => reject(fr.error || new Error("读取失败"));
        fr.readAsDataURL(file);
      });
    }

    function loadImage(src) {
      return new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error("图片解码失败"));
        im.src = src;
      });
    }

    /* 等比缩小 + 重新编码；透明图保留 PNG，其余转 JPEG */
    async function compressImage(file) {
      const dataUrl = await readFileAsDataURL(file);
      const im = await loadImage(dataUrl);
      let w = im.naturalWidth || im.width;
      let hh = im.naturalHeight || im.height;
      if (!w || !hh) throw new Error("图片尺寸无效");

      const scale = Math.min(1, cfg.maxEdge / Math.max(w, hh));
      let tw = Math.max(1, Math.round(w * scale));
      let th = Math.max(1, Math.round(hh * scale));

      const canvas = document.createElement("canvas");
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("无法创建画布");
      ctx.drawImage(im, 0, 0, tw, th);

      const keepAlpha = /^image\/(png|gif|webp)$/i.test(file.type);
      let out = keepAlpha ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", cfg.quality);

      if (out.length > cfg.maxBytes && keepAlpha) { // PNG 太大就退回 JPEG（透明填白）
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, tw, th);
        out = canvas.toDataURL("image/jpeg", cfg.quality);
      }
      let guard = 0; // 仍然太大：继续降分辨率
      while (out.length > cfg.maxBytes && guard++ < 5 && tw > 160) {
        tw = Math.round(tw * 0.75);
        th = Math.round(th * 0.75);
        const c2 = document.createElement("canvas");
        c2.width = tw; c2.height = th;
        const x2 = c2.getContext("2d");
        x2.drawImage(im, 0, 0, tw, th);
        out = c2.toDataURL("image/jpeg", cfg.quality);
      }
      return { url: out, w: tw, h: th };
    }

    /* 把一批文件逐个压好插到光标处 */
    async function uploadFiles(files) {
      let list = [...files].filter(f => f && /^image\//i.test(f.type || ""));
      if (!list.length) { toast("请选择图片文件"); return; }
      if (list.length > 6) list = list.slice(0, 6);
      toast("正在处理 " + list.length + " 张图片…");
      const ed = api.services.get("editor.md");
      for (const f of list) {
        try {
          const r = await compressImage(f);
          const alt = (f.name || "").replace(/\.[^.]+$/, "").replace(/[\[\]|]/g, "") || "图片";
          ed.insertRaw(`![${alt}](${r.url})`);
        } catch (err) {
          toast("图片处理失败：" + (err && err.message ? err.message : "未知错误"));
        }
      }
    }

    fileInput.addEventListener("change", function () {
      if (this.files && this.files.length) uploadFiles(this.files);
    });

    // 工具栏按钮：走编辑器提供的 requestFile 通道
    api.hooks.contribute(HOOKS.MD_EDITOR_TOOLS, {
      label: "上传", title: "上传本地图片（也可直接拖入或粘贴）",
      order: 10,
      run: () => { fileInput.value = ""; fileInput.click(); }
    });

    // 拖拽 / 粘贴：只在 Markdown 编辑器打开时接管
    api.bus.on("overlay:opened", id => {
      if (id !== "editor.md") return;
      const modal = document.querySelector(".md-modal");
      if (!modal || modal.dataset.imgBound === "1") return;
      modal.dataset.imgBound = "1";
      const ta = modal.querySelector("textarea");
      const main = modal.querySelector(".md-main");

      ["dragenter", "dragover"].forEach(t => main.addEventListener(t, ev => {
        if (!ev.dataTransfer || !([...(ev.dataTransfer.types || [])].includes("Files"))) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "copy";
        main.classList.add("dragover");
      }));
      ["dragleave", "dragend"].forEach(t => main.addEventListener(t, () => main.classList.remove("dragover")));
      main.addEventListener("drop", ev => {
        main.classList.remove("dragover");
        if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) return;
        ev.preventDefault();
        uploadFiles(ev.dataTransfer.files);
      });
      if (ta) ta.addEventListener("paste", ev => {
        const files = ev.clipboardData && ev.clipboardData.files;
        if (!files || !files.length) return;
        if (![...files].some(f => /^image\//i.test(f.type || ""))) return;
        ev.preventDefault();
        uploadFiles(files);
      });
    });

    // file input 挂到浮层根，随编辑器存在
    api.bus.on(api.events.APP_READY, () => {
      api.slots.mount("overlays", () => fileInput, { order: 1 }); // 隐藏 input 常驻浮层槽，供工具栏按钮程序化 click
      api.bus.on("md.editor.requestFile", () => { fileInput.value = ""; fileInput.click(); });
    });

    api.services.register("image.compress", compressImage);
  }
};
