import puppeteer from "puppeteer";
import { spawn } from "node:child_process";
import path from "node:path";
const APP = path.resolve(import.meta.dirname, "..");
const servers = [spawn("python3",["-m","http.server","8000","--directory",APP],{stdio:"ignore"}),
                 spawn("python3",["-m","http.server","8001","--directory",path.resolve(APP,"..")],{stdio:"ignore"})];
await new Promise(r=>setTimeout(r,700));
const b = await puppeteer.launch({args:["--no-sandbox","--disable-dev-shm-usage"]});
for (const [url, out, openKey] of [["http://127.0.0.1:8001/uploads/%E4%BD%9C%E4%B8%9A%E7%9C%8B%E6%9D%BF.html","panel_ref.png","KeyE"],
                                    ["http://127.0.0.1:8000/","panel_new.png","KeyE"]]) {
  const p = await b.newPage(); await p.setViewport({width:1280,height:800});
  await p.goto(url,{waitUntil:"networkidle2"}); await new Promise(r=>setTimeout(r,900));
  await p.keyboard.press(openKey); await new Promise(r=>setTimeout(r,800));
  await p.screenshot({path:out});
  await p.close();
}
await b.close(); servers.forEach(s=>s.kill()); console.log("DONE");
