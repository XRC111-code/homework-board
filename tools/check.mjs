/* 自检套件：静态检查 -> 运行时导入检查 -> HTTP 冒烟检查。 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const results = [];
const fails = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  if (!ok) fails.push({ name, detail });
}

function walk(dir, filter) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, filter));
    else if (!filter || filter(p)) out.push(p);
  }
  return out;
}
const rel = p => path.relative(ROOT, p);

/* ---------- 0. 配置 ---------- */
const plugins = JSON.parse(fs.readFileSync(path.join(ROOT, "config/plugins.json"), "utf8"));
const layerFiles = fs.readdirSync(path.join(ROOT, "config/layers")).filter(f => f.endsWith(".json"));
record("config/plugins.json 可解析且有 " + plugins.plugins.length + " 个插件", plugins.plugins.length >= 31);

const ids = plugins.plugins.map(p => p.id);
record("插件 id 无重复", new Set(ids).size === ids.length);
record("所有 module 文件存在", plugins.plugins.every(p => fs.existsSync(path.join(ROOT, p.module))),
  plugins.plugins.filter(p => !fs.existsSync(p.module)).map(p => p.module).join(", "));
record("所有 requires 指向清单内 id", plugins.plugins.every(p => (p.requires || []).every(r => ids.includes(r))),
  plugins.plugins.flatMap(p => (p.requires || []).filter(r => !ids.includes(r))).join(", "));
const assetMissing = [];
for (const p of plugins.plugins) {
  for (const list of [(p.assets || {}).scripts || [], (p.assets || {}).styles || []])
    for (const a of list) if (!fs.existsSync(path.join(ROOT, a))) assetMissing.push(a);
}
record("所有 UMD 资源存在", assetMissing.length === 0, assetMissing.join(", "));
const unknownLayer = [];
for (const lf of layerFiles) {
  const layer = JSON.parse(fs.readFileSync(path.join(ROOT, "config/layers", lf), "utf8"));
  for (const id of Object.keys(layer.plugins || {})) if (!ids.includes(id)) unknownLayer.push(lf + ":" + id);
}
record("分层 patch 只引用已知插件", unknownLayer.length === 0, unknownLayer.join(", "));

/* ---------- 1. 语法（node --check，按 ESM） ---------- */
const jsFiles = walk(path.join(ROOT, "js"), p => p.endsWith(".js"));
let syntaxBad = [];
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hbcheck-"));
for (const f of jsFiles) {
  const tmp = path.join(tmpDir, path.basename(f) + ".mjs");
  fs.copyFileSync(f, tmp);
  try { execFileSync("node", ["--check", tmp], { stdio: "pipe" }); } catch (e) { syntaxBad.push(rel(f)); }
}
fs.rmSync(tmpDir, { recursive: true, force: true });
record(`语法检查 ${jsFiles.length} 个模块`, syntaxBad.length === 0, syntaxBad.join(", "));

/* ---------- 2. import 路径解析 ---------- */
const importFail = [];
for (const f of jsFiles) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
    const target = path.resolve(path.dirname(f), m[1]);
    if (!fs.existsSync(target)) importFail.push(rel(f) + " -> " + m[1]);
  }
}
record("所有相对 import 可解析", importFail.length === 0, importFail.join(", "));

/* ---------- 3. CSS url() 资源 ---------- */
const cssFiles = walk(path.join(ROOT, "css"), p => p.endsWith(".css"))
  .concat([path.join(ROOT, "assets/vendor/katex.css")]);
const cssFail = [];
for (const f of cssFiles) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
    const u = m[1];
    if (/^(data:|https?:|blob:)/.test(u)) continue;
    const target = path.resolve(path.dirname(f), u.split("?")[0].split("#")[0]);
    if (!fs.existsSync(target)) cssFail.push(rel(f) + " -> " + u);
  }
}
record("CSS url() 引用全部存在", cssFail.length === 0, cssFail.slice(0, 8).join(", "));

/* ---------- 4. 扩展点/事件/服务 词汇表 ---------- */
const { HOOKS, EVENTS } = await import(pathToFileURL(path.join(ROOT, "js/core/kernel.js")));
const hookRefs = new Set();
const eventRefs = new Set();
const svcGet = new Set();
const svcReg = new Set();
for (const f of jsFiles) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/HOOKS\.([A-Z0-9_]+)/g)) hookRefs.add(m[1]);
  for (const m of src.matchAll(/events\.([A-Z0-9_]+)/g)) eventRefs.add(m[1]);
  for (const m of src.matchAll(/services\.get\(["']([^"']+)["']/g)) svcGet.add(m[1]);
  for (const m of src.matchAll(/services\.register\(["']([^"']+)["']/g)) svcReg.add(m[1]);
}
const hookBad = [...hookRefs].filter(k => !(k in HOOKS));
record(`钩子名都在内核声明（用 ${hookRefs.size} 个）`, hookBad.length === 0, hookBad.join(", "));
const evBad = [...eventRefs].filter(k => !(k in EVENTS));
record(`事件名都在内核声明（用 ${eventRefs.size} 个）`, evBad.length === 0, evBad.join(", "));
const svcBad = [...svcGet].filter(k => !svcReg.has(k));
record(`services.get 都有对应 register（${svcGet.size} 个键）`, svcBad.length === 0, svcBad.join(", "));

/* ---------- 5. emoji 扫描（约定：0 emoji） ---------- */
const textFiles = jsFiles.concat(cssFiles, [path.join(ROOT, "index.html")],
  walk(path.join(ROOT, "config")), [path.join(ROOT, "README.md")]);
const emojiHit = [];
const re = /\p{Extended_Pictographic}/u;
for (const f of textFiles) {
  const src = fs.readFileSync(f, "utf8");
  if (re.test(src)) emojiHit.push(rel(f));
}
record("全项目无 emoji", emojiHit.length === 0, emojiHit.join(", "));

/* ---------- 6. 运行时导入（Node 中 import 全部模块，验证无顶层浏览器访问） ---------- */
const importErrors = [];
for (const f of jsFiles.filter(f => !f.endsWith(path.join("js", "main.js")))) {
  try { await import(pathToFileURL(f).href + "?t=" + Date.now()); }
  catch (e) { importErrors.push(rel(f) + ": " + String(e.message || e).slice(0, 80)); }
}
record("全部插件/内核模块可被独立导入（入口 main.js 除外，由 jsdom 启动测试覆盖）", importErrors.length === 0, importErrors.slice(0, 6).join(" | "));

/* ---------- 7. HTTP 冒烟 + jsdom 装配启动 ---------- */
import { createRequire } from "node:module";
const PORT = 8123;
const BASE = `http://127.0.0.1:${PORT}/`;
const server = spawn("python3", ["-m", "http.server", String(PORT), "--directory", ROOT], { stdio: "pipe" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const urls = ["/", "/css/core.css", "/js/main.js", "/config/plugins.json",
  ...jsFiles.map(f => "/" + rel(f)),
  ...walk(path.join(ROOT, "css/plugins"), p => p.endsWith(".css")).map(f => "/" + rel(f)),
  ...layerFiles.map(f => "/config/layers/" + f).concat(["/config/layers/staging.json"]).filter((v, i, a) => a.indexOf(v) === i),
  "/assets/vendor/marked.min.js", "/assets/vendor/katex.min.js",
  "/assets/vendor/katex-mhchem.min.js", "/assets/vendor/katex.css"];
let httpBad = [];
try {
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    await sleep(150);
    try { const r = await fetch(BASE); up = r.ok; } catch { /* 再等 */ }
  }
  if (!up) record("HTTP 服务器启动", false);
  else {
    for (const u of urls) {
      try { const r = await fetch(BASE.slice(0, -1) + u); if (!r.ok) httpBad.push(u + " " + r.status); }
      catch { httpBad.push(u + " ERR"); }
    }
    record(`HTTP 冒烟 ${urls.length} 个 URL 全 200`, httpBad.length === 0, httpBad.slice(0, 8).join(", "));

    /* ---- 装配启动：jsdom 里跑 main.js，验证内核把 31 个插件真正装起来 ---- */
    let jsdomPkg = null;
    try { jsdomPkg = createRequire(import.meta.url)("jsdom"); } catch { /* 未安装 */ }
    if (!jsdomPkg) record("装配启动（jsdom 缺失，未执行）", true, "SKIP");
    else {
      const { JSDOM, VirtualConsole } = jsdomPkg;
      const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
      const vcErrors = [];
      const vc = new VirtualConsole();
      vc.on("jsdomError", e => { if (!/module|css/i.test(String(e.message || e))) vcErrors.push(String(e.message).slice(0, 90)); });
      const dom = new JSDOM(html, {
        url: BASE, pretendToBeVisual: true, runScripts: "dangerously",
        resources: "usable", virtualConsole: vc
      });
      const w = dom.window;
      const g = globalThis;
      /* Node 21+ 把 navigator 变成只读 getter，直接赋值会抛；统一用 defineProperty 覆盖并记录原描述符 */
      const savedDesc = {};
      const GLOBALS = ["window", "document", "location", "localStorage", "navigator",
        "requestAnimationFrame", "cancelAnimationFrame", "matchMedia", "CustomEvent", "Event", "Node", "getComputedStyle"];
      function setGlobal(k, v) {
        if (!(k in savedDesc)) savedDesc[k] = Object.getOwnPropertyDescriptor(g, k) || { absent: true };
        Object.defineProperty(g, k, { value: v, configurable: true, writable: true, enumerable: true });
      }
      for (const k of GLOBALS) if (k in g) savedDesc[k] = Object.getOwnPropertyDescriptor(g, k);
      setGlobal("window", w);
      setGlobal("document", w.document);
      setGlobal("location", w.location);
      setGlobal("localStorage", w.localStorage);
      setGlobal("navigator", w.navigator);
      setGlobal("requestAnimationFrame", (cb) => w.requestAnimationFrame(cb));
      setGlobal("cancelAnimationFrame", (id) => w.cancelAnimationFrame(id));
      setGlobal("CustomEvent", w.CustomEvent);
      setGlobal("Event", w.Event);
      setGlobal("Node", w.Node);
      setGlobal("getComputedStyle", (...a) => w.getComputedStyle(...a));
      if (!w.matchMedia) g.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      for (const k of ["marked", "katex"])
        Object.defineProperty(g, k, { get: () => g.window[k], configurable: true });
      const of = g.fetch;
      g.fetch = (u, o) => of(new URL(String(u).replace(/^\.\//, ""), BASE), o);

      try {
        const booted = new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error("15s 内未收到 hb:booted")), 15000);
          w.document.addEventListener("hb:booted", ev => { clearTimeout(t); res(ev.detail); });
        });
        await import(pathToFileURL(path.join(ROOT, "js/main.js")).href + "?boot=" + Date.now());
        let info = null, bootErr = null;
        try { info = await booted; } catch (e) { bootErr = e; }

        if (bootErr) {
          const box = w.document.getElementById("boot-error");
          const hint = box && !box.hidden ? " | boot-error: " + box.textContent.slice(0, 120) : "";
          record("装配启动", false, String(bootErr.message) + hint);
        }
        else {
          const st = info.status || [];
          const okN = st.filter(s => s.status === "running").length;
          const bad = st.filter(s => s.status === "failed" || s.status === "skipped");
          record(`装配启动：${okN}/${st.length} 插件 ok`, bad.length === 0,
            bad.map(b => `${b.id}(${b.error || b.status})`).join(", "));
          const topFilled = w.document.querySelector('[data-slot="topbar"]').children.length > 0;
          const mainFilled = w.document.querySelector('[data-slot="main"]').children.length > 0;
          record("topbar / main 槽位已被插件填充", topFilled && mainFilled, `topbar=${topFilled} main=${mainFilled}`);
          const bootBox = w.document.getElementById("boot-error");
          record("boot-error 兜底未触发", bootBox.hidden);
          record("内核 API 挂载（window.__HB__）", !!w.__HB__ && !!w.__HB__.services.get("board.api"));
          const cols = w.document.querySelectorAll(".hw-col").length;
          record("看板列已渲染（空数据 -> 空状态）", w.document.querySelector(".hw-board, .hw-col, .empty") !== null, "cols=" + cols);
          /* ---- 行为冒烟：数据 -> 渲染 -> 命令 -> 清空 ---- */
          try {
            const K = w.__HB__;
            const svc = K.services;
            const key = svc.get("subjects.list")[0].key;
            const data = svc.get("store.data");
            const map = JSON.parse(JSON.stringify(data.items()));
            map[key] = ["自检条目"];
            data.commit(map);
            await sleep(450);
            const boardTxt = (w.document.querySelector(".board") || {}).textContent || "";
            record("行为：新增作业后看板重渲染", boardTxt.includes("自检条目"));
            const html = svc.get("md.render")("**粗体** $x^2$ [^a]\n\n[^a]: 脚注定义");
            record("行为：MD 管线（marked+KaTeX）", /<strong/.test(html) && /katex/.test(html));
            K.commands.run("settings.open");
            await sleep(300);
            const ovShown = [...w.document.querySelectorAll(".show")].some(n => /设置|快捷键|外观/.test(n.textContent || ""));
            record("行为：settings.open 打开浮层", !!ovShown);
            const kbdListed = [...w.document.querySelectorAll(".show")].some(n => (n.textContent || "").includes("Esc"));
            record("行为：ui.shortcuts 贡献的快捷键清单可见", !!kbdListed);
            K.commands.run("overlay.close.top");
            await sleep(450);
            const still = [...w.document.querySelectorAll(".show")].some(n => /看板显示|外观/.test(n.textContent || ""));
            record("行为：overlay.close.top 关闭浮层", !still);
            K.commands.run("board.clear");
            K.commands.run("board.clear");
            await sleep(80);
            const left = Object.values(data.items()).filter(a => a && a.length).length;
            record("行为：board.clear 两步确认后清空", left === 0);

            /* ---- 插件管理卡片：账本 -> 卡片投影 ---- */
            const ledgerInfo = (K.ledger && K.ledger.summary("board.view")) || null;
            record("装配账本：记录了插件贡献（服务/钩子/命令/槽位/设置）",
              !!ledgerInfo && ledgerInfo.services.includes("board.api") &&
              ledgerInfo.hooks.some(h => h.point === "topbar.meta"),
              ledgerInfo ? JSON.stringify({ svc: ledgerInfo.services, hooks: ledgerInfo.hooks.map(h => h.point) }) : "无账本");

            K.commands.run("plugins.open");
            await sleep(320);
            const plgRoot = w.document.querySelector(".plg-modal.show");
            record("行为：plugins.open 打开插件管理卡片", !!plgRoot);
            const cardN = w.document.querySelectorAll(".plg-item").length;
            record("卡片视图渲染全部插件", cardN === st.length, `卡片=${cardN} 清单=${st.length}`);
            const chipTxt = (w.document.querySelector(".plg-stats") || {}).textContent || "";
            record("统计条数字来自真实注册表",
              chipTxt.includes(String(svc.keys().length)) && chipTxt.includes(String(K.commands.list().length)),
              chipTxt.slice(0, 80));
            const noNull = !/null/.test(chipTxt);
            record("统计条无 null 泄漏", noNull, chipTxt.slice(0, 80));

            // 停用 board.view：写入运行时层，并提示依赖者
            K.services.get("plugins.ui").close();
            await sleep(260);
            const layerW = w.localStorage.getItem("hwboard.plugins.runtime");
            record("运行时层初始为空", !layerW || JSON.parse(layerW).plugins["board.view"] === undefined, String(layerW));
            K.commands.run("plugins.open");
            await sleep(260);
            const sw = [...w.document.querySelectorAll(".plg-item")].find(el => /board\.view/.test(el.textContent))
              ?.querySelector(".sw2");
            if (!sw) throw new Error("未找到 board.view 的开关");
            sw.click();
            await sleep(150);
            const layerAfter = JSON.parse(w.localStorage.getItem("hwboard.plugins.runtime") || "{}");
            record("启停写入运行时层（不写文件）", layerAfter.plugins && layerAfter.plugins["board.view"].enabled === false,
              JSON.stringify(layerAfter));
            const affected = [...w.document.querySelectorAll(".plg-item.will-skip")].map(e => e.textContent);
            record("卡片提示依赖受影响（失败隔离语义，非连带跳过）",
              affected.some(t => /board\.clear/.test(t)), affected.join(" | ").slice(0, 100));
            w.localStorage.removeItem("hwboard.plugins.runtime");
          } catch (e) {
            record("行为冒烟", false, String(e && e.message).slice(0, 140));
          }

          /* ---- 分层装配：?layer=staging 应额外启用 clock.ring ---- */
          try {
            const dom2 = new JSDOM(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), {
              url: BASE + "?layer=staging", pretendToBeVisual: true, runScripts: "dangerously", resources: "usable"
            });
            const w2 = dom2.window;
            setGlobal("window", w2); setGlobal("document", w2.document);
            setGlobal("location", w2.location); setGlobal("localStorage", w2.localStorage);
            for (const k of ["marked", "katex"]) Object.defineProperty(g, k, { get: () => w2[k], configurable: true });
            setGlobal("CustomEvent", w2.CustomEvent); setGlobal("Event", w2.Event); setGlobal("Node", w2.Node);
            setGlobal("getComputedStyle", (...a) => w2.getComputedStyle(...a));
            g.fetch = (u, o) => of(new URL(String(u).replace(/^\.\//, ""), BASE));
            const booted2 = new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error("timeout")), 15000);
              w2.document.addEventListener("hb:booted", ev => { clearTimeout(t); res(ev.detail); });
            });
            await import(pathToFileURL(path.join(ROOT, "js/main.js")).href + "?layer2=" + Date.now());
            const info2 = await booted2;
            const fn = info2.status.find(x => x.id === "md.footnotes");
            const fnOk = fn && fn.status === "running";
            const html2 = w2.__HB__ && w2.__HB__.services.get("md.render")("引用[^z]\n\n[^z]: 定义");
            record("分层装配：?layer=staging 打开 md.footnotes 并即时生效",
              !!fnOk && info2.status.filter(x => x.status === "failed").length === 0 && /fn-back/.test(html2 || ""),
              "md.footnotes=" + (fn ? fn.status : "missing"));
            try { w2.close(); } catch {}
          } catch (e) {
            record("分层装配启动", false, String(e && e.message).slice(0, 120));
          }
          record("无脚本错误（jsdomError）", vcErrors.length === 0, vcErrors.slice(0, 4).join(" | "));
        }
      } finally {
        for (const [k, desc] of Object.entries(savedDesc)) {
          if (desc.absent) delete g[k];
          else Object.defineProperty(g, k, desc);
        }
        g.fetch = of;
        try { w.close(); } catch {}
      }
    }
  }
} finally {
  server.kill();
}

/* ---------- 8. 浏览器级（puppeteer + 本机 Chrome/Edge）---------- */
let puppeteerOk = false;
try { await import(createRequire(import.meta.url)("puppeteer/package.json").replace ? "puppeteer" : "puppeteer"); puppeteerOk = true; }
catch { try { await import("puppeteer"); puppeteerOk = true; } catch { puppeteerOk = false; } }
if (!puppeteerOk) record("浏览器级交互自检（puppeteer 未安装，未执行）", true, "SKIP: cd tools && npm i puppeteer");
else {
  for (const [name, script] of [["交互", "interact.mjs"], ["插件管理卡片", "plugins.mjs"]]) {
    try {
      const out = execFileSync("node", [path.join("tools", script)], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
      const lines = out.split("\n").filter(l => l.startsWith("PASS") || l.startsWith("FAIL"));
      const bad = lines.filter(l => l.startsWith("FAIL"));
      record(`浏览器级：${name} ${lines.length - bad.length}/${lines.length} 步通过且无页面错误`,
        bad.length === 0 && lines.length > 0 && !/\nPAGE ERRORS:/.test(out), bad.join(" | "));
    } catch (e) {
      record(`浏览器级${name}自检`, false, String(e.message).slice(0, 140));
    }
  }
}

/* ---------- 9. 桌面级（Electron 打包产物，无窗口静默验证）---------- */
const electronExe = path.join(ROOT, "dist", "win-unpacked", "作业看板.exe");
if (!fs.existsSync(electronExe)) {
  record("桌面级：Electron 打包产物自检（未打包，未执行）", true, "SKIP: node tools/build.mjs --dir");
} else {
  try {
    const out = execFileSync("node", [path.join("tools", "electron-test.mjs")], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
    const lines = out.split("\n").filter(l => l.startsWith("PASS") || l.startsWith("FAIL"));
    const bad = lines.filter(l => l.startsWith("FAIL"));
    record(`桌面级：Electron ${lines.length - bad.length}/${lines.length} 步通过（窗口隐藏，不打扰桌面）`,
      bad.length === 0 && lines.length > 0, bad.join(" | "));
  } catch (e) {
    record("桌面级 Electron 自检", false, String(e.message).slice(0, 140));
  }
}

/* ---------- 汇总 ---------- */
const passN = results.filter(r => r.ok).length;
console.log("\n自检结果");
console.log("=".repeat(72));
for (const r of results) console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.detail ? "\n      -> " + r.detail : ""));
console.log("=".repeat(72));
console.log(`${passN}/${results.length} 通过`);
process.exit(fails.length ? 1 : 0);
