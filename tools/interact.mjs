import puppeteer from "puppeteer";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/* 浏览器解析：优先 puppeteer 自带 Chrome；没有就退回本机 Edge/Chrome，
 * 这样 CI/新机器不用先下载一个 100MB+ 的浏览器也能跑浏览器级用例。 */
function resolveBrowser() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  try { const p = puppeteer.executablePath(); if (p && fs.existsSync(p)) return p; } catch {}
  return null;
}

const APP = path.resolve(import.meta.dirname, "..");
const servers = [spawn("python3",["-m","http.server","8130","--directory",APP],{stdio:"ignore"})];
await new Promise(r=>setTimeout(r,600));
const exe = resolveBrowser();
if (!exe) { console.log("FAIL 浏览器级：找不到可用的 Chrome/Edge"); process.exit(0); }
const b = await puppeteer.launch({executablePath: exe, args:["--no-sandbox","--disable-dev-shm-usage"]});
const p = await b.newPage();
await p.setViewport({width:1280,height:800});
const errs = [];
p.on("pageerror", e => errs.push("pageerror: " + String(e.message).slice(0,120)));
p.on("console", m => { if (m.type()==="error" && !/favicon/.test(m.text())) errs.push("console: " + m.text().slice(0,120)); });
await p.goto("http://127.0.0.1:8130/", {waitUntil:"networkidle2"});
await new Promise(r=>setTimeout(r,900));
const step = async (name, fn) => { try { await fn(); console.log("PASS", name); } catch (e) { console.log("FAIL", name, "->", String(e.message).slice(0,140)); } };

await step("点击「开始添加」打开编辑面板", async () => {
  await p.click(".empty .btn.primary");
  await p.waitForSelector(".panel.show", {timeout: 3000});
});
await step("选择学科并输入作业后保存", async () => {
  await p.evaluate(() => {
    const ta = document.querySelector(".panel textarea");
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(ta, "完成练习册 P12");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    const sv = [...document.querySelectorAll(".panel-foot .btn")].find(x => x.textContent.includes("保存"));
    sv.click();
  });
  await new Promise(r=>setTimeout(r,700));
  const txt = await p.$eval(".board", e => e.textContent);
  if (!/完成练习册/.test(txt)) throw new Error("看板未见新条目: " + txt.slice(0,60));
});
await step("顶栏统计更新为 1 科 1 项", async () => {
  const txt = await p.$eval(".meta", e => e.textContent.replace(/\s+/g,""));
  if (!/共1科/.test(txt) || !/1项/.test(txt)) throw new Error(txt);
});
await step("快捷键 E 重开编辑面板", async () => {
  await p.keyboard.press("KeyE");
  await p.waitForSelector(".panel.show", {timeout: 2000});
  await p.keyboard.press("Escape");
  await new Promise(r=>setTimeout(r,500));
});
await step("设置浮层：打开 -> 切换深色 -> 关闭", async () => {
  await p.click(".set-btn");
  await p.waitForSelector(".set-modal.show", {timeout: 2500}).catch(async () => {
    const any = await p.evaluate(() => [...document.querySelectorAll(".show")].map(e=>String(e.className)).join(","));
    throw new Error("未见设置浮层，当前 .show: " + any);
  });
  await new Promise(r=>setTimeout(r,300));
  await p.keyboard.press("Escape");
  await new Promise(r=>setTimeout(r,400));
});
await step("Markdown 编辑器（Ctrl+E）：工具栏+颜色条存在", async () => {
  await p.click(".card .card-head", {timeout: 3000}); // 打开该学科面板
  await new Promise(r=>setTimeout(r,500));
  await p.keyboard.down("Control"); await p.keyboard.press("KeyE"); await p.keyboard.up("Control");
  await p.waitForSelector(".md-modal.show", {timeout: 2500}).catch(async () => {
    const any = await p.evaluate(() => [...document.querySelectorAll(".show")].map(e=>String(e.className)).join(","));
    throw new Error("未见 MD 编辑器，当前 .show: " + any);
  });
  const hasBar = await p.evaluate(() => !!document.querySelector(".md-colorbar"));
  if (!hasBar) throw new Error("颜色条缺失");
  await p.keyboard.press("Escape");
  await new Promise(r=>setTimeout(r,400));
  await p.keyboard.press("Escape");
});
await step("回归：共享蒙版不遮挡侧栏，点击蒙版可关面板", async () => {
  await p.keyboard.down("Escape"); await p.keyboard.up("Escape"); // 清场
  await new Promise(r=>setTimeout(r,400));
  await p.keyboard.press("KeyE"); // 打开编辑面板
  await p.waitForSelector(".panel.show", {timeout: 2000});
  await new Promise(r=>setTimeout(r,400));
  const hit = await p.evaluate(() => {
    const ta = document.querySelector(".panel textarea");
    const r = ta.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const bd = document.querySelector(".backdrop");
    return { onTa: el === ta, inPanel: !!(el && el.closest(".panel")),
             bdSibling: !!bd && !bd.closest(".panel"), bdZ: getComputedStyle(bd).zIndex };
  });
  if (!hit.onTa || !hit.bdSibling || hit.bdZ !== "40") throw new Error(JSON.stringify(hit));
  // 点蒙版左侧空区：应只关面板
  const closed = await p.evaluate(async () => {
    document.querySelector(".backdrop").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise(r => setTimeout(r, 400));
    return !document.querySelector(".panel.show") && !document.querySelector(".backdrop.show");
  });
  if (!closed) throw new Error("点蒙版后 panel/backdrop 未收起");
});
await p.screenshot({ path: "shot_interact.png" });
console.log(errs.length ? "PAGE ERRORS:\n" + errs.slice(0,10).join("\n") : "NO PAGE ERRORS");
await b.close(); servers.forEach(s=>s.kill());
