/* 插件：看板渲染与排版。
 * - 卡片 = 有作业的学科；面积严格随“可见字数”分配（算法与原单文件版一致）；
 * - 内容渲染调用服务 "md.render"，具体支持什么语法由语法插件决定；
 * - 权重剥离规则（图算几个字、语法符号不计）通过扩展点 md.plain.strip 收集；
 * - 顶栏统计、卡片头部附加区都是贡献点。 */
import { h } from "../core/dom.js";
import { iconMarkup } from "../core/icons.js";
import { HOOKS, EVENTS } from "../core/kernel.js";

export default {
  id: "board.view",
  name: "看板渲染",
  setup(api) {
    api.hooks.declare(HOOKS.BOARD_CARD_HEAD, { desc: "学科卡片头部附加区" });
    const board = h("section", { class: "board", "aria-live": "polite" });
    api.slots.mount("main", board, { order: 30 });

    let settled = false;

    function subjects() { return api.services.get("subjects.list"); }
    function dataStore() { return api.services.get("store.data"); }
    function renderMd() { return api.services.get("md.render"); }

    /** 有作业的学科（清洗 + 过滤） */
    function subjectList() {
      return subjects()
        .map(s => ({ s, items: (dataStore().items()[s.key] || []).map(clean).filter(Boolean) }))
        .filter(x => x.items.length);
    }
    function clean(s) {
      return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }

    /* ============ 面积分配：枚举行切分，按“形状 + 可读下限”打分 ============ */
    function computeRects(weights, W, H) {
      const n = weights.length;
      if (n === 1) return [{ x: 0, y: 0, w: W, h: H }];
      let total = 0, i;
      for (i = 0; i < n; i++) total += weights[i];
      const TARGET = Math.log(1.35);
      const MIN_W = Math.max(64, W * 0.085);
      const MIN_H = Math.max(96, H * 0.13);
      let best = null, bestScore = Infinity;
      const masks = 1 << (n - 1);

      for (let mask = 0; mask < masks; mask++) {
        const rows = []; let row = [0];
        for (i = 0; i < n - 1; i++) {
          if (mask & (1 << i)) { rows.push(row); row = [i + 1]; }
          else row.push(i + 1);
        }
        rows.push(row);

        let score = rows.length * 0.55, y = 0;
        const rects = [];
        for (let r = 0; r < rows.length; r++) {
          const ids = rows[r];
          let rw = 0;
          for (i = 0; i < ids.length; i++) rw += weights[ids[i]];
          const rh = H * rw / total;
          let x = 0;
          for (i = 0; i < ids.length; i++) {
            const idx = ids[i];
            const cw = W * weights[idx] / rw;
            rects.push({ i: idx, x, y, w: cw, h: rh });
            const d = Math.log(cw / rh) - TARGET;
            score += d * d;
            if (cw < MIN_W) { const gap = (MIN_W - cw) / MIN_W; score += gap * gap * 30; }
            if (rh < MIN_H) { const hg = (MIN_H - rh) / MIN_H; score += hg * hg * 40; }
            x += cw;
          }
          y += rh;
        }
        if (score < bestScore) { bestScore = score; best = rects; }
      }
      best.sort((a, b) => a.i - b.i);
      return best;
    }

    /* 窄屏：固定列数网格；行列仍按字数比例，极窄列给可读下限 */
    function gridRects(weights, W, H, cols) {
      const n = weights.length;
      cols = Math.max(1, Math.min(cols, n));
      const rows = Math.ceil(n / cols);
      const wts = weights.slice();
      if (cols > 1) {
        for (let i = 0; i < n; i += cols) {
          const group = [];
          for (let j = i; j < Math.min(i + cols, n); j++) group.push(j);
          let gs = 0;
          group.forEach(k => { gs += wts[k]; });
          const minShare = 0.08 * gs;
          for (let it = 0; it < 6; it++) {
            let deficit = 0; const flex = [];
            group.forEach(k => {
              if (wts[k] < minShare) { deficit += minShare - wts[k]; wts[k] = minShare; }
              else flex.push(k);
            });
            if (deficit <= 0.01 || !flex.length) break;
            let fsum = 0;
            flex.forEach(k => { fsum += wts[k] - minShare; });
            if (fsum <= 0) break;
            flex.forEach(k => { wts[k] -= deficit * (wts[k] - minShare) / fsum; });
          }
        }
      }
      const rowW = [], rowCards = [];
      for (let i = 0; i < rows; i++) { rowW.push(0); rowCards.push([]); }
      for (let i = 0; i < n; i++) {
        const r = Math.floor(i / cols);
        rowW[r] += wts[i];
        rowCards[r].push(i);
      }
      const total = rowW.reduce((a, b) => a + b, 0) || 1;
      let y = 0;
      const out = new Array(n);
      for (let r = 0; r < rows; r++) {
        const rh = H * rowW[r] / total;
        const ids = rowCards[r];
        let rw = 0;
        for (let i = 0; i < ids.length; i++) rw += wts[ids[i]];
        let x = 0;
        for (let i = 0; i < ids.length; i++) {
          const idx = ids[i];
          const cw = W * wts[idx] / rw;
          out[idx] = { i: idx, x, y, w: cw, h: rh };
          x += cw;
        }
        y += rh;
      }
      return out;
    }

    function weightsOf(list) {
      const len = api.services.get("text.visibleLen");
      let weights = list.map(x => {
        let total = 0;
        for (let i = 0; i < x.items.length; i++) {
          total += len(x.items[i]);
          total += 0.5; // 项目分隔线按半个字折算
        }
        return Math.max(1, total);
      });
      // 字数极少（< 平均 12%）的科目给下限，避免算出 20~30px 宽的卡
      const mean = weights.reduce((a, b) => a + b, 0) / weights.length;
      const floor = mean * 0.12;
      weights = weights.map(w => Math.max(w, floor));
      return weights;
    }

    function layout() {
      const list = subjectList();
      const W = board.clientWidth, H = board.clientHeight;
      if (!list.length || W < 40 || H < 40) return;
      const weights = weightsOf(list);
      let rects;
      if (W < 560) {
        const cols = weights.length <= 2 ? 1 : 2;
        rects = gridRects(weights, W, H, cols);
      } else {
        rects = computeRects(weights, W, H);
      }
      const gap = Math.max(8, Math.min(16, Math.round(W * 0.011)));
      const cards = board.children;
      for (let i = 0; i < cards.length; i++) {
        const r = rects[i], card = cards[i];
        const cw = Math.max(60, r.w - gap), ch = Math.max(40, r.h - gap);
        card.style.left = Math.round(r.x + gap / 2) + "px";
        card.style.top = Math.round(r.y + gap / 2) + "px";
        card.style.width = Math.round(cw) + "px";
        card.style.height = Math.round(ch) + "px";
        const k = Math.max(0.7, Math.min(1.3, Math.min(cw / 400, ch / 280)));
        card.style.setProperty("--k", k.toFixed(3));
      }
    }

    /* 逐卡自适应字号：严格批量「读—写」分离，整轮只触发 4 次重排 */
    function fitAll() {
      const cards = board.children;
      const n = cards.length;
      if (!n) return;
      const s = api.services.get("store.settings");
      const maxFontSet = s.get("maxFont");
      let i;

      const metas = [];
      for (i = 0; i < n; i++) {
        const card = cards[i];
        const bodyEl = card.querySelector(".card-body");
        const cs = getComputedStyle(bodyEl);
        const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        metas.push({
          card, body: bodyEl, inner: bodyEl.firstElementChild,
          avail: bodyEl.clientHeight - pad,
          maxFs: Math.min(maxFontSet > 0 ? maxFontSet : 40, Math.max(13, card.clientWidth / 10)),
          fs: 16
        });
      }
      for (i = 0; i < n; i++) metas[i].body.style.fontSize = "16px";
      for (i = 0; i < n; i++) metas[i].h0 = metas[i].inner.offsetHeight;

      for (i = 0; i < n; i++) {
        const m = metas[i];
        if (m.avail < 8 || m.h0 < 1) { m.fs = 12; m.body.style.fontSize = "12px"; continue; }
        let fs = 16 * Math.sqrt((m.avail - 3) / m.h0);
        if (fs > m.maxFs) fs = m.maxFs;
        if (fs < 8) fs = 8;
        m.fs = fs;
        m.body.style.fontSize = fs.toFixed(2) + "px";
      }
      for (i = 0; i < n; i++) metas[i].h1 = metas[i].inner.offsetHeight;

      for (i = 0; i < n; i++) {
        const q = metas[i];
        if (q.avail < 8 || !q.h1) continue;
        const target = q.avail - 1.5;
        if (q.h1 > target) {
          q.fs = Math.max(8, q.fs * Math.sqrt(target / q.h1) * 0.985);
          q.body.style.fontSize = q.fs.toFixed(2) + "px";
        } else if (q.h1 < q.avail * 0.9) {
          q.fs = Math.min(q.maxFs, q.fs * Math.sqrt(q.avail / q.h1) * 0.99);
          q.body.style.fontSize = q.fs.toFixed(2) + "px";
        }
      }
      for (i = 0; i < n; i++) metas[i].h2 = metas[i].inner.offsetHeight;
      const overflowIdx = [];
      for (i = 0; i < n; i++) {
        if (metas[i].avail >= 8 && metas[i].h2 > metas[i].avail + 0.5) overflowIdx.push(i);
      }
      for (const idx of overflowIdx) {
        const r = metas[idx];
        r.card.classList.add("tight");
        r.fs = Math.max(8, r.fs * Math.sqrt(r.avail / r.h2) * 0.97);
        r.body.style.fontSize = r.fs.toFixed(2) + "px";
      }
      // 图片宽度受限，缩字号无效时单独再缩图
      for (let round = 0; round < 6; round++) {
        let shrunk = false;
        for (i = 0; i < n; i++) {
          const g = metas[i];
          if (g.avail < 8 || !g.card.querySelector(".md img")) continue;
          if (g.inner.offsetHeight <= g.avail + 0.5) continue;
          let k = parseFloat(g.card.style.getPropertyValue("--imgk")) || 1;
          k = Math.max(0.25, k * 0.72);
          g.card.style.setProperty("--imgk", k.toFixed(3));
          shrunk = true;
        }
        if (!shrunk) break;
      }
      for (i = 0; i < n; i++) {
        const t = metas[i];
        if (t.avail < 8) continue;
        t.card.classList.toggle("has-more", t.inner.offsetHeight > t.avail + 0.5);
      }
    }

    function layoutAndFit() { layout(); fitAll(); }

    function settleLayout() {
      if (settled) return;
      settled = true;
      fitAll();
    }

    /* ============ 渲染卡片 ============ */
    function render() {
      let list = subjectList();
      if (api.services.get("store.settings").get("order") === "byCount") {
        const fixedOrder = {};
        subjects().forEach((s, i) => { fixedOrder[s.key] = i; });
        list = list.slice().sort((a, b) =>
          (b.items.length - a.items.length) || (fixedOrder[a.s.key] - fixedOrder[b.s.key]));
      }
      board.innerHTML = "";
      const has = list.length > 0;
      api.bus.emit("board:state", { has });

      let itemCount = 0;
      list.forEach(x => { itemCount += x.items.length; });
      api.bus.emit("board:stats", { subjects: list.length, items: itemCount });
      if (!has) return;

      const md = renderMd();
      list.forEach((x, idx) => {
        const card = h("article", "card");
        card.style.setProperty("--c", x.s.ink);
        card.style.setProperty("--c-soft", x.s.soft);
        card.style.setProperty("--i", String(idx));

        const head = h("div", "card-head");
        head.tabIndex = 0;
        head.setAttribute("role", "button");
        head.setAttribute("aria-label", "编辑" + x.s.name + "作业");
        head.appendChild(h("span", "card-idx", String(idx + 1)));
        head.appendChild(h("span", "card-icon", { html: iconMarkup(x.s.icon, { viewBox: "0 0 24 24" }) }));
        head.appendChild(h("h2", "card-name", x.s.name));

        // 头部附加区：其它插件（例如未来的“用时统计”）可以往这里贡献
        for (const extra of api.hooks.collect(HOOKS.BOARD_CARD_HEAD)) {
          const node = typeof extra === "function" ? extra({ subject: x.s, items: x.items, index: idx }) : extra;
          if (node) head.appendChild(node);
        }

        const tail = h("div", "card-tail");
        tail.appendChild(h("span", "card-count", x.items.length + " 项"));
        tail.appendChild(h("span", "card-edit", { html: iconMarkup("pencil", {}) }));
        head.appendChild(tail);

        const bodyEl = h("div", "card-body");
        const wrap = h("div", "items md");
        x.items.forEach(text => {
          wrap.appendChild(h("div", "item", { html: md(text) }));
        });
        bodyEl.appendChild(wrap);
        bodyEl.addEventListener("scroll", () => {
          const atEnd = bodyEl.scrollTop + bodyEl.clientHeight >= bodyEl.scrollHeight - 2;
          card.classList.toggle("at-end", atEnd);
        });

        card.appendChild(head);
        card.appendChild(bodyEl);

        head.addEventListener("click", () => api.commands.run("editor.open", x.s.key));
        head.addEventListener("keydown", ev => {
          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); api.commands.run("editor.open", x.s.key); }
        });

        board.appendChild(card);
      });

      layout();
      fitAll();
      settleLayout();
    }

    // 顶栏统计小片（贡献给 ui.topbar）
    api.hooks.contribute(HOOKS.TOPBAR_META, () => {
      const el = h("span", { class: "statline" });
      const handler = ({ subjects: n, items: k }) => {
        el.innerHTML = '<span class="sepdot" aria-hidden="true">·</span>共 <b>' + n + "</b> 科" +
          '<span class="opt sepdot" aria-hidden="true">·</span><span class="opt"><b>' + k + "</b> 项</span>";
      };
      api.bus.on("board:stats", handler);
      return el;
    }, { order: 20 });

    // 设置 schema：顺序 / 字号上限 / 溢出滚动
    api.settings.declare([
      { key: "order", group: "board", groupTitle: "看板显示", label: "学科顺序", control: "segment",
        default: "fixed", options: [["fixed", "固定"], ["byCount", "按项数"]],
        validate: v => /^(fixed|byCount)$/.test(String(v)) ? String(v) : "fixed" },
      { key: "maxFont", group: "typo", groupTitle: "字号与排版", label: "字号上限", control: "range",
        default: 0, min: 0, max: 40, step: 2, unit: "px", autoLabel: "自动",
        validate: v => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(0, Math.min(40, n)) : 0; } },
      { key: "allowScroll", group: "typo", label: "内容溢出时允许滚动", control: "switch", default: true,
        validate: v => typeof v === "boolean" ? v : true }
    ]);

    // 事件接线
    api.bus.on(EVENTS.DATA_CHANGED, () => render());
    api.bus.on(EVENTS.SETTINGS_CHANGED, ({ key }) => {
      if (key === "order") render();
      else if (key === "maxFont" || key === "allowScroll" || key === "density") {
        if (board.children.length) layoutAndFit();
      }
    });

    // “显示序号 / 图标 / 计数”由 body class 控制（theme.ui 负责挂类名）——无需重渲染
    let refitTimer = null;
    api.bus.on(EVENTS.BOARD_REFIT, () => {
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => { if (board.children.length) layoutAndFit(); }, 140);
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!board.children.length) return;
        layoutAndFit();
      }, 140);
    });

    api.bus.on(EVENTS.APP_READY, info => {
      render();
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          if (!board.children.length) return;
          for (const card of board.children) {
            if (card.classList.contains("has-more")) { layoutAndFit(); return; }
          }
        });
      }
    });

    api.services.register("board.api", { render, layoutAndFit, subjectList, boardEl: () => board });
  }
};
