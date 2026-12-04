/* 插件：备份与恢复。导出 / 导入 / 恢复默认 / 清空 —— 作为“设置面板 · 数据区”的贡献者，
 * 设置面板本身不认识这些动作（dsh：能力挂在扩展点上，面板只是宿主）。 */
import { pad2 } from "../core/dom.js";

export default {
  id: "data.backup",
  name: "备份与恢复",
  setup(api) {
    function download(name, text) {
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    function exportBackup() {
      const store = api.services.get("store.data");
      const settings = api.services.get("store.settings");
      const payload = JSON.stringify({ v: 2, settings: settings.all(), items: store.items() }, null, 2);
      const d = new Date();
      download(`作业看板备份-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}.json`, payload);
      api.services.get("ui.toast")("已导出备份");
    }

    function importBackup(file) {
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const o = JSON.parse(String(fr.result));
          if (!o || !o.items) { api.services.get("ui.toast")("文件格式不正确"); return; }
          const store = api.services.get("store.data");
          store.applyPayload(o);
          if (o.settings) api.services.get("store.settings").absorb(o.settings);
          store.commit(store.items()); // 落盘 + 广播 data:changed
          api.services.get("ui.toast")("已导入备份");
          api.services.get("ui.overlay").close("settings");
        } catch {
          api.services.get("ui.toast")("读取失败：不是有效的备份文件");
        }
      };
      fr.onerror = () => api.services.get("ui.toast")("读取失败");
      fr.readAsText(file);
    }

    function resetSettings() {
      api.services.get("store.settings").reset();
      api.bus.emit("settings.ui.resync");
      api.services.get("ui.toast")("设置已恢复默认");
    }

    function wipeAll() {
      if (!window.confirm("确定清空所有作业吗？此操作不可撤销。")) return;
      api.services.get("store.data").wipe();
      api.services.get("ui.overlay").close("settings");
      api.services.get("ui.toast")("已清空所有作业");
    }

    // 贡献到设置面板的“数据”区
    api.hooks.contribute(api.HOOKS.SETTINGS_ACTIONS, () => ([
      { label: "导出备份", note: "下载 JSON 文件", control: "action", text: "导出", run: exportBackup },
      { label: "导入备份", note: "选择 JSON 文件", control: "file", accept: "application/json,.json", run: importBackup },
      { label: "重置全部设置", control: "action", text: "恢复默认", run: resetSettings },
      { label: "清空所有作业", control: "action", text: "清空", danger: true, run: wipeAll },
      { label: "存储占用", control: "stat",
        read() {
          const info = api.services.get("store.data").storageInfo();
          if (info.mode === "file") return "存储占用：data.json " + Math.round(info.bytes / 1024) + " KB";
          return "存储占用：本地 " + Math.round(info.bytes / 1024) + " KB" + (info.hasIdb ? " · 含本地数据库图片" : "");
        } }
    ]), { order: 10 });
  }
};
