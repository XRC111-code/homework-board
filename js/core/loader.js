/* 内核：插件装载器。
 * - 读主清单 config/plugins.json，再按顺序套用 layers（dsh/Cordis 的分层 patch）；
 * - 追加本机导入的 .hmwk 插件行（同样吃分层与运行时开关）；
 * - 依赖拓扑排序（requires 硬依赖，optional 软排序）；
 * - 解析模块：清单里的相对路径，或 .hmwk 源码的 Blob URL。
 * 单个插件失败只影响它的依赖链（故障隔离），装配细节在 kernel.js。 */
import { get as kvGet, set as kvSet } from "./kv.js";
import { readImported, compileSource } from "./hmwk.js";

/* 运行时装配覆盖层：ui.plugins 卡片上的开关不写配置文件，落在本机（桌面壳写 data.json，
 * 浏览器写 localStorage），作为所有静态层之后的最后一层 patch（与 dsh 的“用户层”同一语义）。 */
export const RUNTIME_LAYER_KEY = "hwboard.plugins.runtime";

export function readRuntimeLayer() {
  const obj = kvGet(RUNTIME_LAYER_KEY);
  return obj && typeof obj === "object" && obj.plugins && typeof obj.plugins === "object" ? obj : { plugins: {} };
}

export function writeRuntimeLayer(layer) {
  return kvSet(RUNTIME_LAYER_KEY, { version: 1, plugins: layer.plugins || {} });
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`读取 ${url} 失败（HTTP ${res.status}）`);
  return res.json();
}

export async function loadConfig({ base = "config/plugins.json" } = {}) {
  const main = await fetchJson(base);
  const rows = (main.plugins || []).map(r => ({ enabled: true, config: {}, ...r }));
  const layers = main.layers || [];
  // 运行时选层（演示分层装配）：index.html?layer=staging 追加 config/layers/staging.json
  try {
    const q = new URLSearchParams(location.search).get("layer");
    if (q && /^[a-z0-9_-]+$/i.test(q)) layers.push("config/layers/" + q + ".json");
  } catch { /* 无 location（如 Node 自检）*/ }
  for (const layerPath of layers) {
    let layer = null;
    try { layer = await fetchJson(layerPath); }
    catch { console.warn(`[kernel] 覆盖层 ${layerPath} 不存在，跳过`); continue; }
    applyPatch(rows, layer.plugins || {}, layerPath);
  }
  // 快照“清单 + 静态层”算出的默认值，供 ui.plugins 区分「默认」与「运行时改写」
  for (const row of rows) row.manifestEnabled = row.enabled !== false;
  // 本机导入的 .hmwk 插件：作为附加行参与同一套分层与启停
  for (const rec of Object.values(readImported())) {
    if (!rec || typeof rec.id !== "string" || typeof rec.source !== "string") continue;
    if (rows.some(r => r.id === rec.id)) {
      console.warn(`[kernel] 导入的插件 ${rec.id} 与清单 id 冲突，已跳过`);
      continue;
    }
    rows.push({ ...rec, manifestEnabled: rec.enabled !== false });
  }
  // 最后一层：本机运行时开关（可视化插件管理卡片写入）
  applyPatch(rows, readRuntimeLayer().plugins || {}, "运行时层");
  return { meta: main.meta || {}, rows };
}

function applyPatch(rows, patchSet, label) {
  for (const [id, patch] of Object.entries(patchSet || {})) {
    const row = rows.find(r => r.id === id);
    if (!row) { console.warn(`[kernel] 覆盖层 ${label} 引用了未知插件 ${id}`); continue; }
    if (typeof patch.enabled === "boolean") row.enabled = patch.enabled;
    if (patch.config) row.config = { ...row.config, ...patch.config };
    if (typeof patch.order === "number") row.order = patch.order;
  }
}

export function topoSort(rows) {
  const byId = new Map(rows.map(r => [r.id, r]));
  const seen = new Set(), done = new Set(), out = [];
  function visit(id, chain) {
    if (done.has(id)) return;
    if (seen.has(id)) throw new Error(`插件依赖成环：${[...chain, id].join(" -> ")}`);
    seen.add(id);
    const row = byId.get(id);
    if (row) {
      for (const dep of [...(row.requires || []), ...(row.optional || [])]) {
        if (byId.has(dep) && byId.get(dep).enabled !== false) visit(dep, new Set([...chain, id]));
      }
    }
    seen.delete(id);
    if (row) { done.add(id); out.push(row); }
  }
  // 先按声明 order 排稳定序，再在 DFS 中保证依赖先行
  [...rows].sort((a, b) => (a.order ?? 100) - (b.order ?? 100)).forEach(r => visit(r.id, new Set()));
  return out;
}

export function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`脚本加载失败：${src}`));
    document.head.appendChild(s);
  });
}

export function loadStyle(href) {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  document.head.appendChild(l);
}

/** 取回一行清单对应的插件对象：.hmwk 走 Blob URL，普通行按相对路径 import */
export async function resolveModule(row) {
  if (typeof row.source === "string") return compileSource(row.source);
  const mod = await import(new URL(row.module, new URL("../../", import.meta.url)).href);
  return { plugin: mod.default, url: null };
}
