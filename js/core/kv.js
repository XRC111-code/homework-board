/* 内核：键值存储。
 * 桌面壳（Electron）里落到程序目录的 data.json——由主进程读写，页面只发同步 IPC；
 * 浏览器里退回 localStorage。两种后端的值语义相同：都是结构化 JSON，不是字符串。 */
function bridge() {
  const h = typeof window !== "undefined" ? window.harness : null;
  return h && h.store ? h.store : null;
}

let fileCache = null;

function fileData() {
  if (fileCache) return fileCache;
  try {
    const o = bridge().read();
    fileCache = o && typeof o === "object" ? o : {};
  } catch { fileCache = {}; }
  return fileCache;
}

/** 是否走桌面壳的 data.json（否则是 localStorage） */
export function isFileMode() { return !!bridge(); }

export function get(key) {
  if (isFileMode()) {
    const v = fileData()[key];
    return v === undefined ? null : v;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch { return null; }
}

export function set(key, value) {
  if (isFileMode()) {
    fileData()[key] = value;
    try { return bridge().write(key, value) === true; } catch { return false; }
  }
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export function remove(key) {
  if (isFileMode()) {
    delete fileData()[key];
    try { bridge().remove(key); } catch {}
    return;
  }
  try { localStorage.removeItem(key); } catch {}
}
