/* 插件：设置仓库。机制（schema/分组）在内核，本插件负责值与持久化。
 * 服务键："store.settings" = { get, set, patch, all, reset, subscribe, snapshot }
 * 存储键沿用旧版 hwboard.settings —— 桌面壳写 data.json，浏览器写 localStorage。 */
import { EVENTS } from "../core/kernel.js";
import { get as kvGet, set as kvSet } from "../core/kv.js";

const SET_KEY = "hwboard.settings";
const PRIMITIVE = new Set(["string", "number", "boolean"]);

export default {
  id: "store.settings",
  name: "设置仓库",
  setup(api) {
    const { settings } = api; // 内核机制：schema 注册表

    let state = {};

    /** 只接受合法值；未注册的键忽略 */
    function sanitize(raw) {
      const out = {};
      if (!raw || typeof raw !== "object") return out;
      for (const e of settings.list()) {
        if (!(e.key in raw)) continue;
        const v = settings.validate(e.key, raw[e.key]);
        if (v !== undefined && PRIMITIVE.has(typeof v)) out[e.key] = v;
      }
      return out;
    }

    function hydrate() {
      state = sanitize(read());
    }

    function read() {
      return kvGet(SET_KEY);
    }

    function persist() {
      return kvSet(SET_KEY, state);
    }

    function get(key) {
      if (key in state) return state[key];
      const def = settings.get(key);
      return def ? def.default : undefined;
    }

    function set(key, val, opts = {}) {
      const clean = settings.validate(key, val);
      const old = get(key);
      state[key] = clean;
      if (!opts.silent) persist();
      if (!opts.silent && old !== clean) {
        api.bus.emit(EVENTS.SETTINGS_CHANGED, { key, value: clean, old });
      } else if (opts.silent && old !== clean) {
        api.bus.emit(EVENTS.SETTINGS_CHANGED, { key, value: clean, old, silent: true });
      }
      return clean;
    }

    function patch(obj, opts = {}) {
      const changed = [];
      for (const [k, v] of Object.entries(obj || {})) {
        const clean = settings.validate(k, v);
        if (get(k) !== clean) { state[k] = clean; changed.push(k); }
      }
      if (!opts.silent) persist();
      for (const k of changed) api.bus.emit(EVENTS.SETTINGS_CHANGED, { key: k, value: state[k] });
      return changed;
    }

    function all() {
      const out = settings.defaults();
      Object.assign(out, state);
      return out;
    }

    function reset() {
      state = {};
      persist();
      api.bus.emit(EVENTS.SETTINGS_CHANGED, { key: null, value: null, reset: true });
    }

    function subscribe(fn) {
      return api.bus.on(EVENTS.SETTINGS_CHANGED, fn);
    }

    function snapshot() { return JSON.parse(JSON.stringify(state)); }

    /** 外部（导入备份）灌入一组值 */
    function absorb(raw, opts = {}) {
      const clean = sanitize(raw);
      state = clean;
      persist();
      for (const k of Object.keys(clean)) api.bus.emit(EVENTS.SETTINGS_CHANGED, { key: k, value: clean[k], imported: true });
      return clean;
    }

    hydrate();
    // schema 可能在其它插件 setup 时才注册完 —— start 阶段再补一次水合
    api.services.register("store.settings", { get, set, patch, all, reset, subscribe, snapshot, absorb, hydrate });
  },
  start(api) {
    // 允许 schema 晚于本插件注册（顺序无关）：这里再拉一次默认值
    api.services.get("store.settings").hydrate();
  }
};
