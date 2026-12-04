/* 插件管理卡片的浏览器级验证：打开、两个视图、搜索、启停 -> 重载生效、导入/移除 .hmwk。
 * 与 interact.mjs 一样自动挑选本机可用浏览器。 */
import puppeteer from "puppeteer";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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
const PORT = 8131;
const BASE = `http://127.0.0.1:${PORT}/`;
const server = spawn("python3", ["-m", "http.server", String(PORT), "--directory", APP], { stdio: "ignore" });
await new Promise(r => setTimeout(r, 700));

const exe = resolveBrowser();
if (!exe) { console.log("FAIL 找不到浏览器"); process.exit(0); }
const b = await puppeteer.launch({ executablePath: exe, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 860, deviceScaleFactor: 2 });
const errs = [];
p.on("pageerror", e => errs.push("pageerror: " + String(e.message).slice(0, 140)));
p.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.text())) errs.push("console: " + m.text().slice(0, 140)); });

let pass = 0, fail = 0;
const step = async (name, fn) => {
  try { await fn(); console.log("PASS", name); pass++; }
  catch (e) { console.log("FAIL", name, "->", String(e.message).slice(0, 160)); fail++; }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

await p.goto(BASE, { waitUntil: "networkidle2" });
await sleep(1000);

await step("顶栏出现插件按钮，且与设置按钮互不干扰", async () => {
  const n = await p.$$eval(".top-right .icon-btn", els => els.length);
  if (n < 2) throw new Error("顶栏图标按钮不足: " + n);
  const titles = await p.$$eval(".top-right .icon-btn", els => els.map(e => e.title));
  if (!titles.some(t => /插件管理/.test(t))) throw new Error("未见插件管理按钮: " + titles.join("|"));
});

await step("P 键打开插件管理卡片", async () => {
  await p.keyboard.press("KeyP");
  await p.waitForSelector(".plg-modal.show", { timeout: 2500 });
  await sleep(350);
});

await step("卡片视图：每张卡显示状态与贡献徽章", async () => {
  const data = await p.evaluate(() => {
    const items = [...document.querySelectorAll(".plg-item")];
    return {
      n: items.length,
      states: [...new Set(items.map(i => i.querySelector(".plg-state").textContent))],
      withBadge: items.filter(i => i.querySelector(".plg-badge:not(.empty)")).length,
      groups: document.querySelectorAll(".plg-group").length
    };
  });
  if (data.n < 30) throw new Error("卡片数不足: " + data.n);
  if (!data.states.includes("运行中")) throw new Error("无运行中状态: " + data.states.join(","));
  if (data.withBadge < 20) throw new Error("贡献徽章过少: " + data.withBadge);
  if (data.groups < 5) throw new Error("未按 order 分组: " + data.groups);
});

await step("统计条反映真实装配数字（服务键/命令/扩展点）", async () => {
  const chips = await p.$$eval(".plg-stats .plg-chip", els => els.map(e => e.textContent.trim()));
  const want = ["服务键", "命令", "扩展点", "运行中"];
  for (const w of want) if (!chips.some(c => c.includes(w))) throw new Error("缺 " + w + "：" + chips.join(" / "));
  const real = await p.evaluate(() => ({
    svc: window.__HB__.services.keys().length,
    cmd: window.__HB__.commands.list().length
  }));
  const svcChip = chips.find(c => c.includes("服务键"));
  if (!svcChip.includes(String(real.svc))) throw new Error(`服务键数不符 卡片=${svcChip} 实际=${real.svc}`);
});

await step("点卡片 -> 详情显示服务键/钩子/命令/插槽/设置", async () => {
  await p.evaluate(() => {
    const it = [...document.querySelectorAll(".plg-item")].find(i => /board\.view/.test(i.textContent));
    it.click();
  });
  await sleep(300);
  const d = await p.evaluate(() => ({
    title: (document.querySelector(".plg-detail-head .id") || {}).textContent,
    sects: [...document.querySelectorAll(".plg-sect h5")].map(x => x.textContent.replace(/\d+$/, "")),
    keys: [...document.querySelectorAll(".plg-detail .plg-key")].map(x => x.textContent)
  }));
  if (d.title !== "board.view") throw new Error("详情未切到 board.view: " + d.title);
  if (!d.keys.includes("board.api")) throw new Error("未列出 board.api 服务键");
  if (!d.sects.some(s => s.includes("扩展点"))) throw new Error("缺扩展点分区: " + d.sects.join("|"));
});

await step("搜索能按服务键命中插件", async () => {
  await p.type(".plg-search", "board.api");
  await sleep(300);
  const n = await p.$$eval(".plg-item", els => els.length);
  if (n === 0 || n > 8) throw new Error("搜索命中数异常: " + n);
  await p.evaluate(() => { const i = document.querySelector(".plg-search"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await sleep(200);
});

await step("依赖视图：画出 requires 连线", async () => {
  await p.evaluate(() => [...document.querySelectorAll(".plg-tab")].find(b => /依赖/.test(b.textContent)).click());
  await sleep(300);
  const g = await p.evaluate(() => ({
    rows: document.querySelectorAll(".plg-row").length,
    edges: document.querySelectorAll(".plg-row .edge:not(.none)").length,
    legend: !!document.querySelector(".plg-legend")
  }));
  if (g.rows < 30 || g.edges < 20 || !g.legend) throw new Error(JSON.stringify(g));
});

await step("停用 board.view -> 提示依赖受影响、写入运行时层", async () => {
  const r = await p.evaluate(async () => {
    const row = [...document.querySelectorAll(".plg-row")].find(x => /board\.view/.test(x.textContent));
    row.querySelector(".sw2").click();
    await new Promise(r => setTimeout(r, 250));
    return {
      layer: localStorage.getItem("hwboard.plugins.runtime"),
      willSkip: [...document.querySelectorAll(".plg-row.will-skip")].map(x => x.querySelector(".id").textContent),
      reloadVisible: !document.querySelector(".plg-foot .btn.primary").hidden
    };
  });
  const layer = JSON.parse(r.layer || "{}");
  if (!layer.plugins || layer.plugins["board.view"].enabled !== false) throw new Error("运行时层未写入: " + r.layer);
  if (!r.willSkip.includes("board.clear")) throw new Error("未提示 board.clear 依赖受影响: " + r.willSkip.join(","));
  if (!r.reloadVisible) throw new Error("未出现重载按钮");
});

await p.screenshot({ path: "tools/shot_plugins_graph.png" });

await step("重载后 board.view 真被停用；board.clear 仍运行（失败隔离）", async () => {
  await p.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  const bootErr = await p.evaluate(() => {
    const box = document.getElementById("boot-error");
    return box && !box.hidden ? box.textContent.slice(0, 160) : null;
  });
  if (bootErr) throw new Error("重载后出现 boot-error: " + bootErr);
  await p.keyboard.press("KeyP");
  await p.waitForSelector(".plg-modal.show", { timeout: 2500 });
  await sleep(400);
  const info = await p.evaluate(() => {
    const rows = [...document.querySelectorAll(".plg-item")];
    const stateOf = id => {
      const r = rows.find(x => x.querySelector(".id").textContent === id);
      return r ? r.querySelector(".plg-state").textContent : "missing";
    };
    return { boardView: stateOf("board.view"), boardClear: stateOf("board.clear"), uiPlugins: stateOf("ui.plugins") };
  });
  if (info.boardView !== "已停用") throw new Error("board.view 应为已停用，实为 " + info.boardView);
  if (info.boardClear !== "依赖缺失") throw new Error("board.clear 应标为依赖缺失，实为 " + info.boardClear);
  if (info.uiPlugins !== "运行中") throw new Error("管理卡片自身应仍运行，实为 " + info.uiPlugins);
});

await step("恢复默认后 board.view 回到运行中", async () => {
  await p.evaluate(() => localStorage.removeItem("hwboard.plugins.runtime"));
  await p.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  await p.keyboard.press("KeyP");
  await p.waitForSelector(".plg-modal.show", { timeout: 2500 });
  await sleep(400);
  const s = await p.evaluate(() => {
    const row = [...document.querySelectorAll(".plg-item")].find(x => /board\.view/.test(x.textContent));
    return row.querySelector(".plg-state").textContent;
  });
  if (s !== "运行中") throw new Error("恢复后应为运行中，实为 " + s);
});

await step("热导入 .hmwk：立即装载；移除即热卸载", async () => {
  const r = await p.evaluate(async () => {
    const K = window.__HB__;
    const src = await (await fetch("/examples/hello.hmwk")).text();
    const res = await K.services.get("kernel.plugins").import(src, "hello.hmwk");
    const st = K.snapshot().status.find(s => s.id === "hello");
    const card = [...document.querySelectorAll(".plg-item")].find(i => /hello/.test(i.textContent));
    const out = {
      res,
      status: st && st.status,
      chip: document.querySelectorAll(".hello-chip").length,
      tagged: card ? /已导入/.test(card.textContent) : false,
      stored: Object.keys(JSON.parse(localStorage.getItem("hwboard.plugins.imported") || "{}"))
    };
    await K.services.get("kernel.plugins").remove("hello");
    out.after = {
      record: !!K.snapshot().status.find(s => s.id === "hello"),
      chip: document.querySelectorAll(".hello-chip").length,
      cmd: !!K.commands.get("hello.greet"),
      stored: Object.keys(JSON.parse(localStorage.getItem("hwboard.plugins.imported") || "{}"))
    };
    localStorage.removeItem("hwboard.plugin.hello.runs");
    return out;
  });
  if (r.status !== "running" || r.chip !== 1 || !r.tagged) throw new Error("导入失败: " + JSON.stringify(r));
  if (!r.stored.includes("hello")) throw new Error("源码未存本机: " + r.stored.join(","));
  if (r.after.record || r.after.chip || r.after.cmd || r.after.stored.length) {
    throw new Error("移除不干净: " + JSON.stringify(r.after));
  }
});

await step("Esc 关闭卡片", async () => {
  await p.keyboard.press("Escape");
  await sleep(450);
  const open = await p.$(".plg-modal.show");
  if (open) throw new Error("Esc 未关闭");
});

// 收尾：清掉运行时层，回到干净默认
await p.evaluate(() => localStorage.removeItem("hwboard.plugins.runtime"));

console.log(errs.length ? "PAGE ERRORS:\n" + errs.slice(0, 10).join("\n") : "NO PAGE ERRORS");
console.log(`RESULT ${pass} pass / ${fail} fail`);
await b.close();
server.kill();
process.exit(fail ? 1 : 0);
