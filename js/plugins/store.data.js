/* 插件：数据仓库。桌面壳（Electron）整份写进程序目录的 data.json；
 * 浏览器里 localStorage 优先，装不下自动转 IndexedDB。
 * 与旧单文件版同 key（hwboard.v2 / hwboard.v1 / .idb 标记 / IDB hwboard.state.data），
 * 便于从旧版无缝迁移。服务键："store.data"。 */
import { EVENTS } from "../core/kernel.js";
import { get as kvGet, set as kvSet, isFileMode } from "../core/kv.js";

const KEY = "hwboard.v2";
const OLD_KEY = "hwboard.v1";
const LS_BUDGET = 1800 * 1024;
const IDB_NAME = "hwboard";
const IDB_STORE = "state";
const IDB_KEY = "data";

export function cleanItem(s) {
  return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export default {
  id: "store.data",
  name: "数据仓库",
  setup(api) {
    let idbPromise = null;
    const state = { items: {} };

    function openIDB() {
      if (idbPromise) return idbPromise;
      idbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error("no indexedDB")); return; }
        const rq = indexedDB.open(IDB_NAME, 1);
        rq.onupgradeneeded = () => {
          const db = rq.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => reject(rq.error || new Error("idb open failed"));
      });
      return idbPromise;
    }

    function idbPut(value) {
      return openIDB().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(value, IDB_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      }));
    }

    function idbGet() {
      return openIDB().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const rq = tx.objectStore(IDB_STORE).get(IDB_KEY);
        rq.onsuccess = () => resolve(rq.result || null);
        rq.onerror = () => reject(tx.error);
      }));
    }

    function idbDelete() {
      return openIDB().then(db => new Promise(resolve => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      }));
    }

    function subjects() { return api.services.get("subjects.list"); }

    /** 把一份 JSON 载荷应用到内存状态 */
    function applyPayload(obj) {
      if (!obj || !obj.items || typeof obj.items !== "object") return false;
      for (const s of subjects()) {
        const arr = obj.items[s.key];
        state.items[s.key] = Array.isArray(arr) ? arr.map(cleanItem).filter(Boolean) : [];
      }
      return true;
    }

    function saveToIDB(payload) {
      idbPut(payload).then(() => {
        try {
          localStorage.setItem(KEY + ".idb", "1");
          localStorage.removeItem(KEY);
        } catch {
          try { localStorage.removeItem(KEY); } catch {}
        }
      }).catch(() => {
        api.services.get("ui.toast")("保存失败：图片太多，请删减后再试");
      });
      return "idb";
    }

    /** 保存：桌面壳写 data.json；浏览器先试 localStorage，配额不足转 IndexedDB。
     *  返回 "file" / "local" / "idb" / "fail" */
    function save() {
      const obj = { v: 2, items: state.items };

      if (isFileMode()) {
        if (kvSet(KEY, obj)) return "file";
        api.services.get("ui.toast")("保存失败：无法写入 data.json");
        return "fail";
      }

      const payload = JSON.stringify(obj);
      if (payload.length > LS_BUDGET) return saveToIDB(payload);

      let persisted = false;
      try {
        localStorage.setItem(KEY, payload);
        // 配额满时有些环境不抛错而是静默丢弃，读回校验一次
        persisted = localStorage.getItem(KEY) === payload;
      } catch { persisted = false; }

      if (persisted) {
        try { localStorage.removeItem(KEY + ".idb"); } catch {}
        idbDelete().catch(() => {});
        return "local";
      }
      return saveToIDB(payload);
    }

    /** 提交一批作业（编辑面板 / 导入 / 清空都走这里）；changed=false 表示内容没变 */
    function commit(itemsMap, opts = {}) {
      const before = JSON.stringify(state.items);
      for (const s of subjects()) {
        const arr = (itemsMap || {})[s.key];
        const cleaned = Array.isArray(arr) ? arr.map(cleanItem).filter(Boolean) : [];
        if (cleaned.length) state.items[s.key] = cleaned;
        else delete state.items[s.key];
      }
      const changed = JSON.stringify(state.items) !== before;
      const mode = save();
      api.bus.emit(EVENTS.DATA_CHANGED, { changed, silent: opts.silent, mode });
      return { mode, changed };
    }

    function wipe(opts = {}) {
      state.items = {};
      const mode = save();
      api.bus.emit(EVENTS.DATA_CHANGED, { changed: true, wiped: true, mode, silent: opts.silent });
      return mode;
    }

    /** 读取：桌面壳同步读 data.json；浏览器同步读 localStorage 立刻渲染，再异步补读 IndexedDB */
    function load() {
      if (isFileMode()) return applyPayload(kvGet(KEY));

      let loaded = false;
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
          if (applyPayload(JSON.parse(raw))) loaded = true;
        }
        if (!loaded) { // v1 迁移：每科一大段文本 -> 逐行拆分
          const old = localStorage.getItem(OLD_KEY);
          if (old) {
            const o = JSON.parse(old);
            if (o && o.data) {
              for (const s of subjects()) {
                const v = o.data[s.key];
                if (v) state.items[s.key] = String(v).split("\n").map(cleanItem).filter(Boolean);
              }
              loaded = true;
            }
          }
        }
      } catch { /* 忽略损坏数据 */ }

      // IndexedDB 里可能有更大的一份（含图片），异步补上
      idbGet().then(payload => {
        if (!payload) return;
        const cur = JSON.stringify({ v: 2, items: state.items });
        if (cur === payload) return;
        try {
          if (applyPayload(JSON.parse(payload))) {
            api.bus.emit(EVENTS.DATA_CHANGED, { restored: true });
            api.services.get("ui.toast")("已恢复本地图片数据");
          }
        } catch {}
      }).catch(() => {});
      return loaded;
    }

    function items() { return state.items; }
    function itemsOf(key) { return (state.items[key] || []).slice(); }

    api.services.register("store.data", {
      items, itemsOf, commit, wipe, save, load, applyPayload, cleanItem,
      storageInfo() {
        if (isFileMode()) {
          return { bytes: JSON.stringify({ v: 2, items: state.items }).length, hasIdb: false, mode: "file" };
        }
        let ls = 0;
        try { ls = (localStorage.getItem(KEY) || "").length; } catch {}
        let hasIdb = false;
        try { hasIdb = !!localStorage.getItem(KEY + ".idb"); } catch {}
        return { bytes: ls, hasIdb, mode: hasIdb ? "idb" : "local" };
      },
      payload() { return { v: 2, items: state.items }; }
    });
  },
  start(api) {
    api.services.get("store.data").load(); // 首帧渲染前把数据灌进来（同步部分）
  }
};
