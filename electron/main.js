/* Electron 主进程：把「作业看板」包成桌面应用。
 *
 * 设计要点：
 *  - 静态站点用 file:// 打开会因 ES Module 的 CORS 限制失败（file:// 下模块脚本被拦），
 *    所以这里起一个内置的本地静态服务（只服务打包进来的文件，不开目录浏览）。
 *  - 关闭窗口 = 最小化到托盘（Windows 习惯），托盘菜单可再显示 / 打开插件管理 / 退出；
 *    真正退出要走托盘菜单的「退出」，避免误关后进程残留。
 *  - 单实例：重复启动时把已有窗口唤到前台，而不是开第二个。
 */

/* 某些宿主环境（如 IDE / CI 的子进程）会预设 ELECTRON_RUN_AS_NODE=1，
 * 那会让 Electron 在进程启动阶段就退化成纯 Node 运行时：
 * require("electron") 只返回可执行文件路径字符串，app / BrowserWindow 全是 undefined。
 * 这个变量在 Electron 初始化「之前」就被读取，运行中再 delete 是无效的，
 * 所以只能由启动方在拉起进程前清掉——见 tools/electron-test.mjs 与 tools/run.mjs。
 * 这里只做一次兜底自检，发现异常就明确报错，而不是让 require 静默返回字符串。 */
if (process.env.ELECTRON_RUN_AS_NODE) {
  console.error(
    "[electron] 检测到 ELECTRON_RUN_AS_NODE=" + process.env.ELECTRON_RUN_AS_NODE +
    "，Electron 会退化成纯 Node 而无法启动。请在启动前清除该环境变量。"
  );
}

const electronApi = require("electron");
if (typeof electronApi !== "object" || !electronApi.app) {
  console.error("[electron] 无法取得 Electron API（可能是 ELECTRON_RUN_AS_NODE 影响了进程启动）");
  process.exit(1);
}
const { app, BrowserWindow, Tray, Menu, shell, nativeImage, ipcMain } = electronApi;
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const APP_ROOT = path.join(__dirname, "..");
const IS_PORTABLE = !!process.env.PORTABLE_EXECUTABLE_DIR;
const TRAY_ICON = path.join(APP_ROOT, "build", "tray.png");

let mainWindow = null;
let tray = null;
let server = null;
let serverPort = 0;
let quitting = false;

/* ---------------- 静态文件服务（只读打包产物） ---------------- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8"
};

/** 把 URL 路径安全地映射到磁盘路径：挡住 .. 穿越 */
function resolveSafe(urlPath) {
  let p = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  if (p === "/" || p === "") p = "/index.html";
  const target = path.normalize(path.join(APP_ROOT, p));
  const rel = path.relative(APP_ROOT, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return target;
}

function startServer() {
  return new Promise(resolve => {
    server = http.createServer((req, res) => {
      const file = resolveSafe(req.url || "/");
      if (!file) { res.writeHead(403).end("forbidden"); return; }
      fs.readFile(file, (err, buf) => {
        if (err) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("404");
          return;
        }
        res.writeHead(200, {
          "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-cache"
        });
        res.end(buf);
      });
    });
    server.on("error", err => {
      console.error("[electron] 本地服务出错:", err);
    });
    server.listen(0, "127.0.0.1", () => {
      serverPort = server.address().port;
      resolve(serverPort);
    });
  });
}

/* ---------------- 窗口 ---------------- */

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 720,
    minHeight: 520,
    show: false,
    backgroundColor: "#F2F6F3",
    title: "作业看板",
    icon: path.join(APP_ROOT, "build", "icon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, "preload.js")
    }
  });

  mainWindow.loadURL(`http://127.0.0.1:${serverPort}/`);

  /* --hidden：窗口建好但完全不显示（开机自启 / 后台驻留 / 自动化验证）。
   * 托盘图标照常出现，用户可从托盘把窗口叫出来。 */
  const START_HIDDEN = process.argv.includes("--hidden");
  if (START_HIDDEN) {
    mainWindow.once("ready-to-show", () => { /* 保持隐藏 */ });
  } else {
    mainWindow.once("ready-to-show", () => {
      mainWindow.show();
      if (process.argv.includes("--startup")) mainWindow.minimize();
    });
  }

  // 关闭 = 收进托盘，而不是退出（不弹任何提示气泡，避免打扰）
  mainWindow.on("close", ev => {
    if (quitting) return;
    ev.preventDefault();
    mainWindow.hide();
    if (process.platform === "darwin") app.dock?.hide();
  });

  mainWindow.on("closed", () => { mainWindow = null; });

  // 外部链接交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (ev, url) => {
    if (!url.startsWith(`http://127.0.0.1:${serverPort}`)) {
      ev.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  return mainWindow;
}

/* ---------------- 托盘 ---------------- */

function trayImage() {
  if (fs.existsSync(TRAY_ICON)) {
    const img = nativeImage.createFromPath(TRAY_ICON);
    if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
  }
  // 没有图标文件时用内联小图兜底（16x16 写字板轮廓）
  return nativeImage.createFromBuffer(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAaklEQVR42mNkYPhfz0AEYBxVSF" +
    "+F/xkYGBgYGP4TowG8DwDgcjkGkAwDgcj4D4QAAbEH/8/9mZkZAAAicnwFPAAAAAElFTkSuQmCC",
    "base64"
  ));
}

function showMainWindow() {
  if (!mainWindow) createWindow();
  if (process.platform === "darwin") app.dock?.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** 让页面执行一条命令（托盘菜单用：打开插件管理卡片） */
function runCommand(cmd) {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send("harness:command", cmd);
}

function createTray() {
  tray = new Tray(trayImage());
  tray.setToolTip("作业看板");
  refreshTrayMenu();
  tray.on("click", () => {
    if (!mainWindow) return showMainWindow();
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) mainWindow.hide();
    else showMainWindow();
  });
  tray.on("double-click", showMainWindow);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示作业看板", click: showMainWindow },
    { type: "separator" },
    { label: "插件管理", click: () => runCommand("plugins.open") },
    { label: "设置", click: () => runCommand("settings.open") },
    { label: "编辑作业", click: () => runCommand("editor.open") },
    { type: "separator" },
    {
      label: "退出",
      click: () => { quitting = true; app.quit(); }
    }
  ]));
}

/* ---------------- 单实例 ---------------- */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showMainWindow());

  app.whenReady().then(async () => {
    await startServer();
    createWindow();
    createTray();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showMainWindow();
    });
  });

  app.on("window-all-closed", ev => {
    // 收进托盘后窗口数为 0，但进程要留着；只有真正退出才走这里
    if (quitting || process.platform !== "darwin") { /* 保持在托盘 */ }
  });

  app.on("before-quit", () => { quitting = true; });

  app.on("will-quit", () => {
    if (server) { try { server.close(); } catch {} server = null; }
  });
}

/* ---------------- 数据文件（data.json） ---------------- */

/* 桌面版不把本机数据存在浏览器里（内置服务的端口每次随机，localStorage 的 origin 跟着变，
 * 重启即丢），统一落到程序目录的 data.json：便携版写在 exe 旁边，拷走整个目录即迁移。 */
const DATA_DIR = IS_PORTABLE
  ? process.env.PORTABLE_EXECUTABLE_DIR
  : (app.isPackaged ? path.dirname(app.getPath("exe")) : APP_ROOT);
const DATA_FILE = path.join(DATA_DIR, "data.json");

let storeData = null;

function readStore() {
  if (storeData) return storeData;
  try {
    const obj = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    storeData = obj && typeof obj === "object" && obj.data && typeof obj.data === "object" ? obj.data : {};
  } catch { storeData = {}; } // 文件不存在或损坏：按空数据起步
  return storeData;
}

function writeStore() {
  try {
    const body = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), data: readStore() }, null, 2);
    const tmp = DATA_FILE + ".tmp";
    fs.writeFileSync(tmp, body, "utf8");
    fs.renameSync(tmp, DATA_FILE);
    return true;
  } catch (err) {
    console.error("[electron] 写入 data.json 失败:", err);
    return false;
  }
}

/* ---------------- IPC：托盘菜单 -> 页面命令 ---------------- */

ipcMain.handle("harness:info", () => ({
  version: app.getVersion(),
  portable: IS_PORTABLE,
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  port: serverPort,
  dataFile: DATA_FILE
}));

/* 页面同步读写本机数据：主进程持有整份数据，每次改动落一次盘 */
ipcMain.on("harness:store:read", ev => { ev.returnValue = readStore(); });

ipcMain.on("harness:store:write", (ev, { key, value }) => {
  readStore()[key] = value;
  ev.returnValue = writeStore();
});

ipcMain.on("harness:store:remove", (ev, key) => {
  delete readStore()[key];
  ev.returnValue = writeStore();
});
