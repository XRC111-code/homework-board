import puppeteer from "puppeteer";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const APP = path.resolve(import.meta.dirname, "..");
const exe = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].find(p=>fs.existsSync(p));
const srv = spawn("python3",["-m","http.server","8133","--directory",APP],{stdio:"ignore"});
await new Promise(r=>setTimeout(r,700));
const b = await puppeteer.launch({executablePath:exe,args:["--no-sandbox"]});
const p = await b.newPage();
await p.setViewport({width:1320,height:880,deviceScaleFactor:2});
await p.goto("http://127.0.0.1:8133/",{waitUntil:"networkidle2"});
await new Promise(r=>setTimeout(r,900));
await p.evaluate(()=>{ window.__HB__.services.get("store.settings").set("theme","dark"); });
await new Promise(r=>setTimeout(r,400));
await p.keyboard.press("KeyP");
await p.waitForSelector(".plg-modal.show",{timeout:3000});
await new Promise(r=>setTimeout(r,500));
await p.evaluate(()=>{
  const it=[...document.querySelectorAll(".plg-item")].find(i=>/editor\.md/.test(i.textContent));
  if(it) it.click();
});
await new Promise(r=>setTimeout(r,400));
await p.screenshot({path:"tools/shot_plugins_dark.png"});
// 顺便量一下卡片是否溢出
const metrics = await p.evaluate(()=>{
  const card=document.querySelector(".plg-card");
  const det=document.querySelector(".plg-detail");
  const act=document.querySelector(".plg-detail-actions");
  const cr=card.getBoundingClientRect(), ar=act.getBoundingClientRect(), dr=det.getBoundingClientRect();
  return {cardBottom:Math.round(cr.bottom), actBottom:Math.round(ar.bottom), detBottom:Math.round(dr.bottom),
          actionsVisible: ar.bottom <= cr.bottom + 1 && ar.height > 0};
});
console.log(JSON.stringify(metrics));
await b.close(); srv.kill();
