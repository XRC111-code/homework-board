import puppeteer from "puppeteer";
import { spawn } from "node:child_process";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
const servers = [];
for (const [port, dir] of [[8000, ROOT], [8001, path.resolve(ROOT, "../..")]]) {
  servers.push(spawn("python3", ["-m", "http.server", String(port), "--directory", dir], { stdio: "ignore" }));
}
await new Promise(r => setTimeout(r, 800));
const browser = await puppeteer.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const logs = [];
page.on("console", m => logs.push("[" + m.type() + "] " + m.text().slice(0, 160)));
page.on("pageerror", e => logs.push("[pageerror] " + String(e.message).slice(0, 200)));
page.on("response", r => { if (r.status() >= 400) logs.push("[HTTP " + r.status() + "] " + r.url().replace("http://127.0.0.1:8000/", "/")); });
await page.goto(process.argv[2] || "http://127.0.0.1:8000/", { waitUntil: "networkidle2", timeout: 30000 });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: process.argv[3] || "shot_new.png", fullPage: false });
const state = await page.evaluate(() => ({
  booted: !!window.__HB__,
  bootErr: !document.getElementById("boot-error")?.hidden ? document.getElementById("boot-error").textContent.slice(0, 200) : null,
  bodyChildren: [...document.body.children].map(e => e.tagName + "." + (e.className || "").toString().split(" ").slice(0, 2).join(".")).slice(0, 20),
  topbarHTML: (document.querySelector('[data-slot="topbar"]') || {}).innerHTML?.length || 0,
  mainHTML: (document.querySelector('[data-slot="main"]') || {}).innerHTML?.length || 0,
  stylesheets: [...document.styleSheets].length,
  links: [...document.querySelectorAll("link[rel=stylesheet]")].map(l => l.href.split("/").slice(-2).join("/")),
  failed: [],
}));
console.log(JSON.stringify(state, null, 1));
console.log("--- logs ---");
console.log(logs.slice(0, 40).join("\n"));
await browser.close();
servers.forEach(p => p.kill());
