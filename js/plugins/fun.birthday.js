/* 插件：生日祝福。顶栏蛋糕按钮 / 快捷键 B 打开祝福浮层；
 * 生日当天按设置自动弹出一次（同一天不再重复），并带彩纸庆祝。
 * 名字、生日日期（M-D）与祝福语落在本机，不写配置文件；是否自动弹出是设置项。 */
import { h, pad2 } from "../core/dom.js";
import { iconMarkup, registerIcon } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";
import { get as kvGet, set as kvSet } from "../core/kv.js";

const CONFIG_KEY = "hwboard.birthday.config";
const SHOWN_KEY = "hwboard.birthday.shown";
const MMDD = /^(\d{1,2})[-/.](\d{1,2})$/;
const COLOR_VARS = ["--accent", "--p-ink", "--m-ink", "--e-ink", "--r-ink", "--b-ink"];

export default {
  id: "fun.birthday",
  name: "生日祝福",
  setup(api) {
    registerIcon("birthday", { viewBox: "0 0 20 20", markup:
      `<path d="M3.6 16.2h12.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
       <path d="M5.1 15.3V9.4h9.8v5.9" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
       <path d="M5.1 12.3h9.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".65"/>
       <path d="M10 2.3v3.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
       <path d="M10 2.3c.7.6.9 1.2.5 1.8-.5.7-1.8.5-1.8-.4 0-.5.6-1.1 1.3-1.4z" fill="currentColor" opacity=".85"/>
       <path d="M7.4 15.3v1.4M12.6 15.3v1.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".55"/>` });

    /* ---- 配置：清单默认 -> 本机配置 ---- */
    const defaults = {
      name: String(api.config.name || "朋友"),
      date: api.config.date == null ? "" : String(api.config.date).trim(),
      wish: String(api.config.wish || "愿你新的一岁，眼里有光，心中有爱，所求皆如愿，所行化坦途。")
    };

    function readLocal(key) {
      return kvGet(key);
    }
    function writeLocal(key, value) {
      return kvSet(key, value);
    }

    /** M-D / MM-DD（允许 - / . 分隔）-> {month,day}，不合法返回 null */
    function parseBirthday(value) {
      const m = MMDD.exec(String(value == null ? "" : value).trim());
      if (!m) return null;
      const month = +m[1], day = +m[2];
      if (month < 1 || month > 12) return null;
      const daysInMonth = new Date(2024, month, 0).getDate(); // 2024 闰年，照顾 02-29
      if (day < 1 || day > daysInMonth) return null;
      return { month, day };
    }

    function loadConfig() {
      const raw = readLocal(CONFIG_KEY);
      const merged = { ...defaults, ...(raw && typeof raw === "object" ? raw : {}) };
      const parsed = parseBirthday(merged.date);
      return {
        name: String(merged.name || defaults.name).trim().slice(0, 12) || defaults.name,
        date: String(merged.date == null ? "" : merged.date).trim(),
        wish: String(merged.wish || defaults.wish).trim() || defaults.wish,
        parsed,
        valid: !!parsed
      };
    }

    let cfg = loadConfig();

    /* ---- 设置项：生日当天是否自动祝福 ---- */
    api.settings.declareGroup("birthday", { title: "生日祝福", order: 25 });
    api.settings.declare([{
      key: "birthdayAutoShow", group: "birthday", label: "生日当天自动祝福",
      control: "switch", default: true,
      validate: v => (typeof v === "boolean" ? v : true)
    }]);
    const autoEnabled = () => api.services.get("store.settings").get("birthdayAutoShow") !== false;

    /* ---- 服务与工具 ---- */
    const overlay = () => api.services.get("ui.overlay");
    const toast = msg => { const t = api.services.tryGet("ui.toast"); if (t) t(msg); };

    const startOfToday = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    function isToday() {
      if (!cfg.valid) return false;
      const now = new Date();
      return cfg.parsed.month === now.getMonth() + 1 && cfg.parsed.day === now.getDate();
    }
    function nextBirthday() {
      if (!cfg.valid) return null;
      const now = new Date();
      const today0 = startOfToday(now);
      let target = new Date(now.getFullYear(), cfg.parsed.month - 1, cfg.parsed.day);
      if (target.getTime() < today0.getTime()) {
        target = new Date(now.getFullYear() + 1, cfg.parsed.month - 1, cfg.parsed.day);
      }
      return target;
    }
    const fmtDate = d => `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
    const todayKey = () => {
      const d = new Date();
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    };
    function shownToday() { return readLocal(SHOWN_KEY) === todayKey(); }
    function markShown() { writeLocal(SHOWN_KEY, todayKey()); }

    /* ---- DOM ---- */
    const confettiBox = h("div", { class: "bd-confetti", "aria-hidden": "true" });

    const closeBtn = h("button", { class: "icon-btn", type: "button", title: "关闭（Esc）", "aria-label": "关闭" });
    closeBtn.innerHTML = iconMarkup("close", {});

    const titleEl = h("h2", { class: "bd-title" }, "生日祝福");
    const nameEl = h("div", { class: "bd-name" }, "朋友");
    const wishEl = h("p", { class: "bd-wish" }, defaults.wish);
    const statEl = h("div", { class: "bd-stat" }, "未设置生日日期");
    const subEl = h("div", { class: "bd-sub" }, "填写 M-D 格式，例如 12-03");

    const againBtn = h("button", { class: "btn primary", type: "button" }, "再庆祝一次");
    const editBtn = h("button", { class: "btn ghost", type: "button" }, "编辑祝福");
    const doneBtn = h("button", { class: "btn ghost", type: "button" }, "完成");
    againBtn.addEventListener("click", () => confetti());
    editBtn.addEventListener("click", () => setEditing(true));
    doneBtn.addEventListener("click", close);
    closeBtn.addEventListener("click", close);

    const viewPanel = h("div", { class: "bd-view" }, [
      h("div", { class: "bd-card-head" }, [
        h("span", { class: "bd-mark", html: iconMarkup("birthday", { class: "bd-icon" }) }),
        h("div", {}, [titleEl, nameEl])
      ]),
      wishEl, statEl, subEl,
      h("div", { class: "bd-actions" }, [againBtn, editBtn, doneBtn])
    ]);

    /* ---- 编辑面板：名字 / M-D / 祝福语 ---- */
    const nameInput = h("input", { class: "bd-input", type: "text", maxlength: "12", placeholder: "TA 的名字", "aria-label": "名字" });
    const dateInput = h("input", { class: "bd-input", type: "text", inputmode: "numeric", maxlength: "5", placeholder: "12-03", "aria-label": "生日日期" });
    const wishInput = h("textarea", { class: "bd-input bd-wish-input", rows: "3", maxlength: "120", placeholder: "写一句专属祝福", "aria-label": "祝福语" });
    const saveBtn = h("button", { class: "btn primary", type: "button" }, "保存");
    const cancelBtn = h("button", { class: "btn ghost", type: "button" }, "取消");
    saveBtn.addEventListener("click", () => {
      const next = {
        name: nameInput.value.trim().slice(0, 12) || defaults.name,
        date: dateInput.value.trim(),
        wish: wishInput.value.trim() || defaults.wish
      };
      if (!parseBirthday(next.date)) { toast("生日日期格式应为 M-D，例如 12-03"); return; }
      writeLocal(CONFIG_KEY, next);
      cfg = loadConfig();
      setEditing(false);
      render();
      markShownCleared();
      toast("生日祝福已保存");
    });
    cancelBtn.addEventListener("click", () => { setEditing(false); render(); });

    const editPanel = h("div", { class: "bd-edit", hidden: true }, [
      h("div", { class: "bd-card-head" }, [
        h("span", { class: "bd-mark", html: iconMarkup("birthday", { class: "bd-icon" }) }),
        h("div", {}, [h("h2", { class: "bd-title" }, "编辑生日祝福"), h("div", { class: "bd-name" }, "保存在本机，不看板数据")])
      ]),
      h("div", { class: "bd-field" }, [h("label", { class: "bd-label", for: "bd-name" }, "名字"), nameInput]),
      h("div", { class: "bd-field" }, [h("label", { class: "bd-label", for: "bd-date" }, "生日日期（M-D）"), dateInput]),
      h("div", { class: "bd-field" }, [h("label", { class: "bd-label", for: "bd-wish" }, "祝福语"), wishInput]),
      h("div", { class: "bd-actions" }, [saveBtn, cancelBtn])
    ]);
    // 让 label 的 for 与控件配对（h 不支持复杂属性链，这里补 id）
    nameInput.id = "bd-name";
    dateInput.id = "bd-date";
    wishInput.id = "bd-wish";

    const modal = h("div", { class: "bd-modal", role: "dialog", "aria-modal": "true", "aria-label": "生日祝福" },
      [h("div", { class: "bd-card" }, [
        h("div", { class: "bd-card-top" }, [
          h("span", { class: "bd-badge" }, "BIRTHDAY"),
          h("span", { class: "grow" }),
          closeBtn
        ]),
        viewPanel,
        editPanel
      ]),
      confettiBox]);

    modal.addEventListener("mousedown", ev => { if (ev.target === modal) close(); });
    modal.addEventListener("keydown", ev => {
      if (ev.key === "Escape") {
        ev.stopPropagation(); // 编辑态先退回祝福主面板，再按一次才关闭浮层
        if (!editPanel.hidden) { setEditing(false); render(); }
        else close();
      }
    });

    /* ---- 状态切换 ---- */
    function setEditing(on) {
      viewPanel.hidden = !!on;
      editPanel.hidden = !on;
    }
    function markShownCleared() {
      // 改完配置后，同一天若设置为今天，允许再次自动祝福（见 APP_READY 里的守卫）
      if (!isToday()) writeLocal(SHOWN_KEY, "");
    }

    function render() {
      titleEl.textContent = isToday() ? "生日快乐" : "生日祝福";
      nameEl.textContent = (cfg.name || "朋友") + "，";
      wishEl.textContent = cfg.wish;
      if (!cfg.valid) {
        statEl.textContent = "未设置有效生日日期";
        subEl.textContent = "在“编辑祝福”里填 M-D 格式，例如 12-03";
      } else if (isToday()) {
        statEl.textContent = "生日就是今天";
        subEl.textContent = fmtDate(new Date()) + " · 记得开心一点";
      } else {
        const next = nextBirthday();
        const days = Math.round((next.getTime() - startOfToday(new Date()).getTime()) / 86400000);
        statEl.textContent = "距离下一次生日还有 " + days + " 天";
        subEl.textContent = "下一次：" + fmtDate(next);
      }
      nameInput.value = cfg.name;
      dateInput.value = cfg.date;
      wishInput.value = cfg.wish;
    }

    /* ---- 彩纸：一次性 DOM，动画结束自动清理 ---- */
    let confettiTimer = null;
    function confetti() {
      confettiBox.textContent = "";
      if (confettiTimer) { clearTimeout(confettiTimer); confettiTimer = null; }
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce) return;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < 80; i++) {
        const piece = h("i", { class: "bd-piece" });
        piece.style.left = (Math.random() * 100).toFixed(2) + "%";
        piece.style.background = `var(${COLOR_VARS[i % COLOR_VARS.length]})`;
        piece.style.animationDelay = (Math.random() * 1.4).toFixed(2) + "s";
        piece.style.animationDuration = (2.6 + Math.random() * 1.8).toFixed(2) + "s";
        piece.style.setProperty("--bd-drift", (Math.random() * 120 - 60).toFixed(1) + "px");
        piece.style.setProperty("--bd-spin", (Math.random() * 720 - 360).toFixed(0) + "deg");
        frag.appendChild(piece);
      }
      confettiBox.appendChild(frag);
      confettiTimer = setTimeout(() => { confettiBox.textContent = ""; confettiTimer = null; }, 5200);
    }

    /* ---- 浮层开关 ---- */
    function isOpen() { return overlay().isOpen("birthday"); }
    function open() {
      setEditing(false);
      render();
      overlay().open("birthday", modal, { backdrop: true, focusEl: doneBtn });
      confetti();
    }
    function close() { overlay().close("birthday"); }

    render();

    /* ---- 对外暴露 ---- */
    api.services.register("birthday.ui", { open, close, isOpen, info: () => ({ ...cfg, auto: autoEnabled() }) });

    api.commands.register({
      id: "birthday.open", title: "生日祝福（开/关）",
      run: () => (isOpen() ? close() : open()),
      keybind: {
        combo: "b", label: "B",
        when: () => !overlay().isOpen("editor.md") && !overlay().isOpen("editor.latex") && !overlay().isOpen("clock.fs")
      }
    });

    api.hooks.contribute(HOOKS.TOPBAR_ACTIONS, {
      command: "birthday.open", iconOnly: true, icon: "birthday",
      title: "生日祝福（B）", label: "生日祝福", cls: "bd-btn"
    }, { order: 15 });

    api.bus.on(EVENTS.SETTINGS_CHANGED, ({ key }) => {
      if (key === "birthdayAutoShow" && isOpen()) render();
    });

    api.bus.on(EVENTS.APP_READY, () => {
      cfg = loadConfig();
      render();
      // 同一天已自动祝福过就不再打扰；手动打开不受此限制
      if (cfg.valid && isToday() && autoEnabled() && !shownToday()) {
        markShown();
        setTimeout(() => { if (!isOpen()) open(); }, 320);
      }
    });

    api.logger.info("生日祝福就绪：按 B 或点顶栏蛋糕按钮");
  }
};