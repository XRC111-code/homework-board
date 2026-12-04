import fs from "node:fs";
import zlib from "node:zlib";
// 解 PNG 并统计非透明像素分布，确认图标不是空白
const buf = fs.readFileSync("build/icon.png");
let p = 8, idat = [], w=0,h=0;
while (p < buf.length) {
  const len = buf.readUInt32BE(p); const type = buf.toString("ascii", p+4, p+8);
  const data = buf.subarray(p+8, p+8+len);
  if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); }
  if (type === "IDAT") idat.push(data);
  p += 12 + len;
}
const raw = zlib.inflateSync(Buffer.concat(idat));
const stride = w*4+1;
let nonEmpty=0, minX=w, maxX=0, minY=h, maxY=0;
const rows = [];
for (let y=0;y<h;y++){
  let rowInk=0;
  for (let x=0;x<w;x++){
    const a = raw[y*stride+1+x*4+3];
    if (a>10){ nonEmpty++; rowInk++; if(x<minX)minX=x; if(x>maxX)maxX=x; if(y<minY)minY=y; if(y>maxY)maxY=y; }
  }
  rows.push(rowInk);
}
console.log("size", w+"x"+h, "非透明像素", nonEmpty, "占比", (nonEmpty/(w*h)*100).toFixed(1)+"%");
console.log("包围盒 x:["+minX+","+maxX+"] y:["+minY+","+maxY+"]");
// 每行墨量分布：应该中间多、上下少（图形居中）
const sample = rows.filter((_,i)=>i%32===0).map(v=>String(v).padStart(3));
console.log("每32行墨量:", sample.join(" "));
