import puppeteer from "puppeteer";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const APP = path.resolve(import.meta.dirname, "..");
const exe = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe","C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(p=>fs.existsSync(p));
const srv = spawn("python3",["-m","http.server","8132","--directory",APP],{stdio:"ignore"});
await new Promise(r=>setTimeout(r,700));
const b = await puppeteer.launch({executablePath:exe,args:["--no-sandbox"]});
const p = await b.newPage();
await p.setViewport({width:1320,height:880,deviceScaleFactor:2});
await p.goto("http://127.0.0.1:8132/",{waitUntil:"networkidle2"});
await new Promise(r=>setTimeout(r,1000));
await p.evaluate(()=>{
  const ta=document.querySelector(".panel textarea");
});
// 造一点数据让页面不空
await p.evaluate(()=>{
  const K=window.__HB__; const d=K.services.get("store.data");
  const m=JSON.parse(JSON.stringify(d.items()));
  m.chinese=["背诵《岳阳楼记》第三段，家长签字","整理错题本：病句类型 3 种"];
  m.math=["完成练习册 P12–P14","**重点**：二次函数顶点式 $y=a(x-h)^2+k$ 的平移规律"];
  m.english=["Unit 5 单词听写准备","写一篇 80 词短文：My Weekend"];
  d.commit(m);
});
await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:"tools/shot_plugins_board.png"});
await p.keyboard.press("KeyP");
await p.waitForSelector(".plg-modal.show",{timeout:3000});
await new Promise(r=>setTimeout(r,500));
await p.evaluate(()=>{
  const it=[...document.querySelectorAll(".plg-item")].find(i=>/board\.view/.test(i.textContent));
  it.click();
});
await new Promise(r=>setTimeout(r,400));
await p.screenshot({path:"tools/shot_plugins_cards.png"});
await p.evaluate(()=>[...document.querySelectorAll(".plg-tab")].find(b=>/依赖/.test(b.textContent)).click());
await new Promise(r=>setTimeout(r,400));
await p.screenshot({path:"tools/shot_plugins_graph.png"});
await b.close(); srv.kill();
console.log("shots done");
