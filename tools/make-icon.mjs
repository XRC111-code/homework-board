/* 生成应用图标与托盘图标。
 * 沿用项目风格：手绘线条、无 emoji、纯色。托盘图标 16px 需要透明背景，
 * 所以这里自己写一个最小 PNG 编码器（zlib + CRC32），不引第三方图形库。
 *
 * 输出：build/icon.ico（多尺寸）、build/tray.png（16x16）、build/icon.png（256x256）
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, "..", "build");

/* ---------------- 最小 PNG 编码器 ---------------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

/** rgba: Uint8Array 长度 w*h*4 */
function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 6;    // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  // 每行前面加一个 filter byte (0 = None)
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

/* ---------------- 极简 2D 光栅器 ---------------- */

/** 画布：RGBA 浮点缓冲，最后再合成 */
function makeCanvas(size) {
  const buf = new Float32Array(size * size * 4); // r,g,b,a 0..1
  return {
    size, buf,
    px(x, y, r, g, b, a) {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      const i = (y * size + x) * 4;
      const ia = 1 - a;
      buf[i] = r * a + buf[i] * ia;
      buf[i + 1] = g * a + buf[i + 1] * ia;
      buf[i + 2] = b * a + buf[i + 2] * ia;
      buf[i + 3] = a + buf[i + 3] * ia;
    },
    /** 有符号距离场描边：d<0 在内部，|d| 为到轮廓的距离（像素） */
    stroke(d, w, r, g, b, alpha = 1) {
      const half = w / 2;
      const lo = Math.floor(-half - 1), hi = Math.ceil(half + 1);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const v = d(x + 0.5, y + 0.5);
          if (Math.abs(v) > half + 0.5) continue;
          // 抗锯齿：按到边缘的覆盖率
          const cov = Math.max(0, Math.min(1, half + 0.5 - Math.abs(v)));
          if (cov <= 0) continue;
          this.px(x, y, r, g, b, alpha * cov);
        }
      }
    },
    fill(d, r, g, b, alpha = 1) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const v = d(x + 0.5, y + 0.5);
          const cov = Math.max(0, Math.min(1, 0.5 - v));
          if (cov <= 0) continue;
          this.px(x, y, r, g, b, alpha * cov);
        }
      }
    },
    toRGBA() {
      const out = new Uint8Array(size * size * 4);
      for (let i = 0; i < size * size; i++) {
        const a = Math.max(0, Math.min(1, this.buf[i * 4 + 3]));
        out[i * 4] = Math.round(this.buf[i * 4] * 255);
        out[i * 4 + 1] = Math.round(this.buf[i * 4 + 1] * 255);
        out[i * 4 + 2] = Math.round(this.buf[i * 4 + 2] * 255);
        out[i * 4 + 3] = Math.round(a * 255);
      }
      return out;
    }
  };
}

/* ---------------- 几何：写字板 + 完成勾（与页面品牌图标同形） ---------------- */

/** 圆角矩形的有符号距离场 */
function sdRoundRect(px, py, cx, cy, w, h, r) {
  const qx = Math.abs(px - cx) - (w / 2 - r);
  const qy = Math.abs(py - cy) - (h / 2 - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

/** 描写字板外形（圆角矩形 + 三条文本线 + 勾选圆） */
function drawBoard(c, S, opts) {
  const u = S / 40;           // 以 40 格为设计基准
  const green = opts.green;
  const dark = opts.dark;

  // 板身：圆角矩形
  c.stroke((x, y) => sdRoundRect(x, y, 15.6 * u, 19.8 * u, 24.6 * u, 31.2 * u, 4.4 * u), 2 * u, green[0], green[1], green[2], opts.alpha);

  // 三条文本线
  const lines = [[12.3, 19.5], [12.3, 27.2], [12.3, 35.0]];
  for (const [y0, y1] of lines) {
    c.stroke((x, y) => sdSegment(x, y, 10.4 * u, y0 * u, 22.6 * u, y0 * u), 2 * u, green[0], green[1], green[2], opts.alpha * 0.5);
  }

  // 勾选圆 + 勾
  const cx = 29.6 * u, cy = 27.4 * u, r = 6.6 * u;
  c.stroke((x, y) => sdCircle(x, y, cx, cy, r), 2 * u, green[0], green[1], green[2], opts.alpha);
  c.fill((x, y) => sdCircle(x, y, cx, cy, r - 1 * u), 0.949, 0.968, 0.953, opts.alpha);
  c.stroke((x, y) => Math.min(
    sdSegment(x, y, 26.9 * u, 27.5 * u, 28.9 * u, 29.5 * u),
    sdSegment(x, y, 28.9 * u, 29.5 * u, 32.5 * u, 25.6 * u)
  ), 2 * u, green[0], green[1], green[2], opts.alpha);
}

/* ---------------- 输出 ---------------- */

function renderBoard(size, opts) {
  const c = makeCanvas(size);
  drawBoard(c, size, opts);
  return encodePNG(size, size, c.toRGBA());
}

/* ---------------- ICO 封装 ---------------- */

/** png 数组 -> .ico（Vista+ 用 PNG 压缩条目） */
function buildIco(pngs) {
  const count = pngs.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);      // reserved
  header.writeUInt16LE(1, 2);      // type = icon
  header.writeUInt16LE(count, 4);

  const entries = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  pngs.forEach((png, i) => {
    const e = i * 16;
    entries[e] = png.size >= 256 ? 0 : png.size;      // width
    entries[e + 1] = png.size >= 256 ? 0 : png.size;  // height
    entries[e + 2] = 0;                              // 调色板
    entries[e + 3] = 0;                              // reserved
    entries.writeUInt16LE(1, e + 4);                  // planes
    entries.writeUInt16LE(32, e + 6);                 // bpp
    entries.writeUInt32LE(png.buf.length, e + 8);
    entries.writeUInt32LE(offset, e + 12);
    offset += png.buf.length;
  });
  return Buffer.concat([header, entries, ...pngs.map(p => p.buf)]);
}

/* ---------------- 主流程 ---------------- */

fs.mkdirSync(OUT, { recursive: true });

const GREEN = [0.165, 0.478, 0.373];   // #2A7A5F
const GREEN_DARK = [0.118, 0.431, 0.357];

// 托盘图标：透明背景 + 单色写字板（Windows 托盘会自己着色，这里保持清晰即可）
const traySizes = [16, 20, 24, 32];
const trayPngs = traySizes.map(s => {
  const buf = renderBoard(s, { green: GREEN_DARK, alpha: 1 });
  return { size: s, buf };
});
fs.writeFileSync(path.join(OUT, "tray.png"), trayPngs[0].buf);

// 应用图标：多尺寸 ICO
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = icoSizes.map(s => {
  const buf = renderBoard(s, { green: GREEN, alpha: 1 });
  return { size: s, buf };
});
fs.writeFileSync(path.join(OUT, "icon.ico"), buildIco(icoPngs));

// 单张大图（部分平台用 png）
fs.writeFileSync(path.join(OUT, "icon.png"), renderBoard(256, { green: GREEN, alpha: 1 }));

console.log("图标已生成：build/icon.ico (" + icoSizes.join("/") + ")、build/tray.png (16)、build/icon.png (256)");
