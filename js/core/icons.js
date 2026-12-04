/* 内核：图标库。全部为项目内手绘的线性 SVG（stroke 风格，16/20/24/40 网格），
 * 不引用 emoji、图标字体或任何外部图标资源。插件也可通过 registerIcon 贡献新图标。 */
import { esc, svg } from "./dom.js";

const S = 'stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

const REGISTRY = {
  /* 品牌：写字板 + 完成勾选（40 格） */
  brand: { viewBox: "0 0 40 40", markup: `
    <rect x="4.2" y="3.4" width="24.6" height="31.2" rx="4.4" stroke="currentColor" stroke-width="2"/>
    <path d="M10.4 12.2h12.2M10.4 18h12.2M10.4 23.8h7.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".5"/>
    <circle cx="29.6" cy="27.4" r="6.6" fill="#F1F7F3" stroke="currentColor" stroke-width="2"/>
    <path d="M26.9 27.5l2 2 3.6-3.9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` },
  pencil: { viewBox: "0 0 16 16", markup:
    `<path d="M10.8 2.6l2.6 2.6-7.3 7.3-3.3.7.7-3.3 7.3-7.3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>` },
  gear: { viewBox: "0 0 20 20", markup:
    `<circle cx="10" cy="10" r="2.6" stroke="currentColor" stroke-width="1.6"/>
     <path d="M10 2.6v2.1M10 15.3v2.1M17.4 10h-2.1M4.7 10H2.6M15.2 4.8l-1.5 1.5M6.3 13.7l-1.5 1.5M15.2 15.2l-1.5-1.5M6.3 6.3L4.8 4.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>` },
  trash: { viewBox: "0 0 16 16", markup:
    `<path d="M3.2 4.6h9.6M6.4 4.6V3.3h3.2v1.3M4.6 4.6l.6 8.1h5.6l.6-8.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>` },
  expand: { viewBox: "0 0 20 20", markup:
    `<path d="M3.4 7.4V3.4h4M16.6 7.4V3.4h-4M3.4 12.6v4h4M16.6 12.6v4h-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>` },
  collapse: { viewBox: "0 0 20 20", markup:
    `<path d="M7.6 3.4v3.2H4.4M12.4 3.4v3.2h3.2M7.6 16.6v-3.2H4.4M12.4 16.6v-3.2h3.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` },
  close: { viewBox: "0 0 16 16", markup: `<path d="M4 4l8 8M12 4l-8 8" ${S} stroke-width="1.6"/>` },
  plus: { viewBox: "0 0 16 16", markup: `<path d="M8 3.4v9.2M3.4 8h9.2" ${S} stroke-width="1.6"/>` },
  plusLg: { viewBox: "0 0 16 16", markup: `<path d="M8 3.2v9.6M3.2 8h9.6" ${S} stroke-width="1.7"/>` },
  tick: { viewBox: "0 0 12 12", markup: `<path d="M2.4 6.3l2.3 2.3 4.9-5.2" ${S} stroke-width="1.8"/>` },
  mde: { viewBox: "0 0 16 16", markup:
    `<rect x="1.8" y="3.2" width="12.4" height="9.6" rx="1.6" stroke="currentColor" stroke-width="1.3"/>
     <path d="M4 6.4v3.2M4 9.6l1.3-1.3M4 9.6L2.9 8.4M7.4 9.6V6.4l1.7 1.9 1.7-1.9v3.2M12.2 6.4v3.2M11 8.4l1.2 1.2 1.2-1.2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>` },
  fx: { viewBox: "0 0 16 16", markup:
    `<path d="M6.2 3.2H4.4l2.5 4.8-2.5 4.8h1.8l1.7-3.4 1.7 3.4h1.8L8.9 8l2.5-4.8H9.6L8.1 6.4 6.2 3.2z" fill="currentColor"/>
     <path d="M11.4 10.4h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>` },
  /* 空状态插画（200x170，手绘线稿） */
  emptyArt: { viewBox: "0 0 200 170", markup: `
    <ellipse cx="98" cy="156" rx="48" ry="5" fill="currentColor" opacity=".08"/>
    <rect x="52" y="18" width="92" height="122" rx="14" fill="#FBFDFC" stroke="currentColor" stroke-width="2" opacity=".3" transform="rotate(8 98 79)"/>
    <rect x="46" y="22" width="96" height="122" rx="14" fill="#fff" stroke="currentColor" stroke-width="2.4"/>
    <rect x="58" y="34" width="24" height="6" rx="3" fill="currentColor" opacity=".16"/>
    <path d="M60 56h68M60 74h68M60 92h44M60 110h52" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".18"/>
    <circle cx="140" cy="132" r="15" fill="#EAF4EF" stroke="currentColor" stroke-width="2.4"/>
    <path d="M133 132.3l4.6 4.6 9.2-9.8" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M28 60c-3.4 5-3.4 10 0 15" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".2"/>
    <path d="M20 52c-5.6 8-5.6 18 0 26" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".1"/>` },
};

export function registerIcon(name, { markup, viewBox }) {
  REGISTRY[name] = { markup, viewBox: viewBox || "0 0 16 16" };
}

export function iconMarkup(name, attrs = {}) {
  const it = REGISTRY[name];
  if (!it) return "";
  const extra = Object.entries(attrs)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}="${esc(String(v))}"`)
    .join(" ");
  return `<svg viewBox="${it.viewBox}" fill="none" aria-hidden="true"${extra ? " " + extra : ""}>${it.markup}</svg>`;
}

export function hasIcon(name) { return !!REGISTRY[name]; }
