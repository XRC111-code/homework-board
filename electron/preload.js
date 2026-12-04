/* Electron 预加载脚本：在隔离上下文里开一条极窄的桥。
 * 只暴露三件事：接收主进程发来的命令、报告版本信息、把本机数据读写到 data.json。
 * 不把 node 能力暴露给页面，页面仍按纯静态站点的方式运行（内核零 Electron 依赖）。 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("harness", {
  /** 是否运行在桌面壳里 */
  desktop: true,
  /** 主进程 -> 页面的命令通道 */
  onCommand: fn => {
    ipcRenderer.on("harness:command", (_e, cmd) => {
      try { fn(cmd); } catch (err) { console.warn("[harness] 命令执行失败", cmd, err); }
    });
  },
  /** 桌面壳版本信息（只读） */
  info: () => ipcRenderer.invoke("harness:info"),
  /** 本机数据文件（data.json）的同步读写：页面里的插件照常同步取数，不用改异步时序 */
  store: {
    read: () => ipcRenderer.sendSync("harness:store:read"),
    write: (key, value) => ipcRenderer.sendSync("harness:store:write", { key, value }),
    remove: key => ipcRenderer.sendSync("harness:store:remove", key)
  }
});
