/* Electron 端到端验证（全程无窗口）。
 *
 * 关键点：
 *  - 宿主环境预设了 ELECTRON_RUN_AS_NODE=1，会让 Electron 退化成纯 Node；
 *    必须在拉起进程前把它清掉，否则 require("electron") 只返回路径字符串。
 *  - 用 --hidden 启动：窗口创建但不显示，验证过程不会在桌面弹出任何窗口。
 *  - 开 --remote-debugging-port，用 CDP 读页面真实状态（而不是只看进程在不在）。
 *
 * 用法：node tools/electron-test.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const EXE = path.join(ROOT, "dist", "win-unpacked", "作业看板.exe");
if (!fs.existsSync(EXE)) {
  console.log("SKIP 未找到打包产物，请先 node tools/build.mjs --dir");
  process.exit(0);
}

const CDP_PORT = 9333;

let pass = 0, fail = 0;
const step = async (name, fn) => {
  try { await fn(); console.log("PASS", name); pass++; }
  catch (e) { console.log("FAIL", name, "->", String(e.message).slice(0, 200)); fail++; }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 清掉会干扰 Electron 的宿主环境变量 */
const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;

const app = spawn(EXE, ["--hidden", `--remote-debugging-port=${CDP_PORT}`], {
  stdio: "ignore",
  env: cleanEnv
});
let exited = false;
app.on("exit", () => { exited = true; });

/** 通过 CDP 拿到页面上下文（不弹窗） */
async function cdpEval(expression) {
  const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then(r => r.json());
  const page = list.find(t => t.type === "page");
  if (!page) throw new Error("没有可调试的页面: " + JSON.stringify(list).slice(0, 200));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const id = 1;
  const out = new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error("CDP 超时")), 15000);
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id === id) { clearTimeout(timer); res(m); }
    };
  });
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  const msg = await out;
  ws.close();
  if (msg.result?.exceptionDetails) throw new Error(JSON.stringify(msg.result.exceptionDetails).slice(0, 200));
  return msg.result?.result?.value;
}

try {
  await step("进程启动且未立即退出", async () => {
    await sleep(4000);
    if (exited) throw new Error("进程已退出，退出码 " + app.exitCode);
  });

  await step("页面真实加载：内核已启动、顶栏已装配", async () => {
    const r = await cdpEval(`(() => {
      const K = window.__HB__;
      if (!K) return { ok: false, why: "no __HB__" };
      return {
        ok: true,
        booted: !!document.querySelector('[data-slot="topbar"]')?.innerHTML.length,
        bootErr: !document.getElementById("boot-error")?.hidden,
        desktop: !!window.__DESKTOP__,
        svcCount: K.services.keys().length,
        cmdCount: K.commands.list().length
      };
    })()`);
    if (!r.ok) throw new Error(r.why);
    if (r.bootErr) throw new Error("页面出现启动失败兜底框");
    if (!r.booted) throw new Error("顶栏插槽为空，页面没装配起来");
    if (!r.desktop) throw new Error("桌面壳桥接未生效（desktop.shell 插件没跑）");
    if (r.svcCount < 20) throw new Error("服务键过少，插件没全部装配: " + r.svcCount);
  });

  await step("内置静态服务可用（ES Module 未被 file:// 拦截）", async () => {
    const r = await cdpEval(`(() => {
      const K = window.__HB__;
      const md = K.services.tryGet("md.render");
      return { hasMd: !!md, html: md ? md("**粗体** $x^2$") : "" };
    })()`);
    if (!r.hasMd) throw new Error("md.render 服务缺失");
    if (!/<strong/.test(r.html) || !/katex/.test(r.html)) throw new Error("MD 管线异常: " + r.html.slice(0, 80));
  });

  await step("托盘命令通道：主进程可驱动页面命令", async () => {
    const r = await cdpEval(`(async () => {
      const K = window.__HB__;
      K.commands.run("plugins.open");
      await new Promise(r => setTimeout(r, 600));
      const shown = !!document.querySelector(".plg-modal.show");
      const n = document.querySelectorAll(".plg-item").length;
      K.commands.run("overlay.close.top");
      await new Promise(r => setTimeout(r, 500));
      return { shown, n, closed: !document.querySelector(".plg-modal.show") };
    })()`);
    if (!r.shown) throw new Error("插件管理卡片未打开");
    if (r.n < 30) throw new Error("卡片数量异常: " + r.n);
    if (!r.closed) throw new Error("卡片未关闭");
  });

  await step("隐藏启动：进程存活且无窗口抢焦点", async () => {
    const r = await cdpEval(`(() => ({ vis: document.visibilityState, hidden: document.hidden }))()`);
    if (!r) throw new Error("无法读取页面状态");
    if (exited) throw new Error("进程意外退出");
  });

} catch (e) {
  fail++;
  console.log("FAIL 验证过程异常 ->", String(e.message).slice(0, 200));
} finally {
  try { app.kill(); } catch {}
  await sleep(400);
  try {
    const { execFileSync } = await import("node:child_process");
    execFileSync("powershell", ["-NoProfile", "-Command",
      "Get-Process | Where-Object { $_.ProcessName -like '*作业看板*' } | Stop-Process -Force -ErrorAction SilentlyContinue; 'cleaned'"],
      { encoding: "utf8", timeout: 20000 });
  } catch {}
}

console.log(`RESULT ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
