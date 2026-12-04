/* 插件：桌面壳桥接（Electron）。
 * 只在 Electron 里生效：把托盘菜单的「插件管理 / 设置 / 编辑作业」接到命令总线上。
 * 检测不到 window.harness 时整个插件静默退出——纯网页运行时零影响。 */
export default {
  id: "desktop.shell",
  name: "桌面壳桥接",
  setup(api) {
    const h = typeof window !== "undefined" ? window.harness : null;
    if (!h || !h.desktop) {
      api.logger.info("非桌面环境，跳过桌面壳桥接");
      return;
    }

    /* 托盘菜单 -> 命令总线 */
    h.onCommand(cmd => {
      try {
        api.commands.run(cmd);
      } catch (err) {
        api.logger.warn("托盘命令执行失败：" + cmd, err);
      }
    });

    /* 桌面壳信息挂到设置页可见的地方（控制台可查） */
    h.info().then(info => {
      api.logger.info("桌面壳就绪", info);
      window.__DESKTOP__ = info;
    }).catch(() => {});

    /* 桌面端不需要浏览器的滚动穿透问题：给 body 加个标记，便于样式微调 */
    document.documentElement.setAttribute("data-desktop", "1");
  }
};
