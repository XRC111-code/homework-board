/* 内核：.hmwk 插件文件（热导入）。
 * 一个 .hmwk 就是一个 UTF-8 的 ES 模块文本，default 导出插件对象；
 * 导入后源码存在本机（桌面壳 data.json / 浏览器 localStorage），下次启动时按 Blob URL 动态 import，
 * 所以“导入”不需要改清单、不需要重编译，刷新即生效。 */
import { get as kvGet, set as kvSet } from "./kv.js";

export const HMWK_KEY = "hwboard.plugins.imported";

const ID_RE = /^[a-z0-9][a-z0-9._-]*$/i;

/** 本机已导入的插件：{ [id]: row（含 source / fileName / importedAt）} */
export function readImported() {
  const o = kvGet(HMWK_KEY);
  return o && typeof o === "object" ? o : {};
}

export function saveImported(id, row) {
  const all = readImported();
  all[id] = row;
  return kvSet(HMWK_KEY, all);
}

export function removeImported(id) {
  const all = readImported();
  if (!(id in all)) return true;
  delete all[id];
  return kvSet(HMWK_KEY, all);
}

/** 编译源码并取回插件对象；url 需在卸载时 revoke */
export async function compileSource(source) {
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  try {
    const mod = await import(url);
    const plugin = mod.default;
    if (!plugin || typeof plugin !== "object") throw new Error(".hmwk 必须 default 导出插件对象");
    if (typeof plugin.id !== "string" || !ID_RE.test(plugin.id)) {
      throw new Error("插件 id 只能由字母、数字与 . _ - 组成，且以字母或数字开头");
    }
    if (typeof plugin.setup !== "function") throw new Error("插件必须提供 setup(api) 函数");
    return { plugin, url };
  } catch (err) {
    try { URL.revokeObjectURL(url); } catch { /* 已失效 */ }
    throw err;
  }
}

/** 由插件对象自己的字段生成一行清单（与 config/plugins.json 的行同构） */
export function rowFromPlugin(plugin, extra = {}) {
  return {
    id: plugin.id,
    name: plugin.name || plugin.id,
    module: "hmwk:" + plugin.id,
    order: typeof plugin.order === "number" ? plugin.order : 500,
    requires: Array.isArray(plugin.requires) ? plugin.requires : [],
    optional: Array.isArray(plugin.optional) ? plugin.optional : [],
    config: plugin.config && typeof plugin.config === "object" ? plugin.config : {},
    enabled: true,
    manifestEnabled: true,
    imported: true,
    version: plugin.version || "",
    description: plugin.description || "",
    ...extra
  };
}
