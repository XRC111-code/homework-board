# skill.md · 作业看板插件编写指南

本项目是「微内核 + 插件」架构：内核只提供机制（事件总线、服务容器、扩展点、插槽、命令、设置 schema、装配账本），
业务全部在插件里。插件之间**永不互相 import**，只通过服务键、扩展点、事件说话。

本文是写插件的完整参考：`.hmwk` 文件格式、生命周期、`api` 全景、可用的扩展点/插槽/服务键、可直接抄的范式、以及排错表。

---

## 0. 30 秒上手

```bash
cp examples/hello.hmwk my.hmwk   # 改掉 id / name / 逻辑
```

然后在应用里按 `P` 打开插件管理卡片 → 右上角「导入 .hmwk」→ 选文件。**立即生效，不用重载、不用改清单、不用重编译。**

控制台等价写法：

```js
const src = await (await fetch("/examples/hello.hmwk")).text();
await __HB__.services.get("kernel.plugins").import(src, "hello.hmwk");
// 移除
await __HB__.services.get("kernel.plugins").remove("hello");
```

---

## 1. 两种接入方式

| | 内置插件 | 热导入插件（`.hmwk`） |
|---|---|---|
| 代码位置 | `js/plugins/<id>.js` | 任意 `.hmwk` 文件 |
| 清单 | `config/plugins.json` 加一行 | 不需要，字段写在插件对象上 |
| 样式 | `css/plugins/<id>.css` + 行内 `assets.styles` | 插件对象的 `styles` 字段，或 `api.assets.styles(css)` |
| 生效方式 | 刷新页面 | 导入即热装载；移除即热卸载 |
| 持久化 | 随源码 | 本机：桌面版写 `data.json`，网页版写 `localStorage` |
| 适合 | 长期功能、随仓库分发 | 临时/实验/第三方功能，不改仓库 |

两者在运行时**完全同构**：同一个内核、同一套 `api`、同一份装配账本，插件管理卡片里看起来一样。

---

## 2. `.hmwk` 文件格式

一个 `.hmwk` 就是一个 **UTF-8 的 ES 模块文本**，`default` 导出插件对象：

```js
export default {
  id: "my.plugin",          // 必填：字母数字与 . _ -，以字母或数字开头；不能与内置插件 id 冲突
  name: "我的功能",          // 显示名（缺省用 id）
  version: "1.0.0",         // 选填：显示在卡片详情里
  description: "一句话说明", // 选填
  order: 500,               // 选填：装配顺序，默认 500（内置插件集中在 10–90）
  requires: [],             // 选填：硬依赖的插件 id（缺了会连带跳过）
  optional: [],             // 选填：软依赖，只影响装配先后
  config: {},               // 选填：行配置，运行时用 api.config 读
  styles: "",               // 选填：内联 CSS（字符串或数组），装载时自动注入、卸载时自动摘掉

  setup(api) {},            // 必填：注册服务/扩展点/命令/插槽/设置/监听
  start(api) {},            // 选填：所有插件 setup 完成后统一调用，可放心 services.get
  dispose(api) {}           // 选填：热卸载时调用（内核已自动收回全部注册，见 §4）
};
```

硬规则：

1. **不要写相对 import**。`.hmwk` 以 Blob URL 装载，没有基准路径。需要工具就用 `api.dom` / `api.icons`；
   实在要引内核模块，用站点绝对路径（`import { h } from "/js/core/dom.js"`）。
2. **必须自包含**：一个文件一个插件。
3. **id 不能与内置插件冲突**（导入时会直接拒绝）；同 id 再次导入 = 覆盖升级（先热卸载旧的再装新的）。
4. 编译失败、缺 `setup`、`setup`/`start` 抛错 → 导入被拒绝并**整体回滚**：本机不留源码，界面上不留半成品贡献。
   如果是同 id 的**升级**失败，会自动退回升级前那一版（不会把本来能用的插件弄丢）。

---

## 3. 导入 / 更新 / 移除

| 入口 | 做法 |
|---|---|
| 界面 | 插件管理卡片（`P`）→ 头部「导入 .hmwk」；选中导入的插件 → 详情底部「移除此插件」 |
| 控制台 | `__HB__.services.get("kernel.plugins")` |
| 代码 | 插件里 `api.services.get("kernel.plugins")` |

`kernel.plugins` 服务：

| 方法 | 说明 |
|---|---|
| `import(source, fileName?)` | 编译校验 → 存本机 → 热装载。返回 `{id, name, version, replaced}`；失败抛错 |
| `remove(id)` | 只能移除导入的插件：热卸载 + 删本机源码 + 清运行时层残留 |
| `load(row)` / `unload(id)` | 底层热装卸（`row` 是清单行，导入的插件带 `source`） |
| `list()` | 当前装配快照（与 `APP_READY` / `PLUGINS_CHANGED` 的参数同构） |
| `imported()` | 本机已导入的插件记录（含 `source` / `fileName` / `importedAt`） |

注意区分两种「改状态」：

- **导入 / 移除** = 热装卸，立即生效，并广播 `EVENTS.PLUGINS_CHANGED`；
- **启停**（卡片上的开关）= 写本机「运行时层」，**需重载页面**才生效（装配只在启动时发生）。

---

## 4. 生命周期与自动回收

```
boot:  bindAll(壳页面插槽) → 读清单+分层+本机导入行 → 拓扑排序
       → 逐个 setup（失败隔离）→ 统一 start → slots.flushAll() → emit APP_READY
运行期: import() → setup → start → 广播 PLUGINS_CHANGED
       remove() → dispose → 逆序收回全部注册 → 广播 PLUGINS_CHANGED
```

**内核自动收回的东西**（只要通过 `api.*` 注册，卸载时全部撤销，不用你操心）：

- `api.services.register` / `factory`
- `api.hooks.contribute`
- `api.slots.bind` / `mount`（只摘它自己那一个节点，不重排别人）
- `api.commands.register`（快捷键随之失效）
- `api.settings.declare`（schema 注销）
- `api.bus.on`
- `api.assets.styles`（`styles` 字段同样自动摘除）
- `api.onDispose(fn)` 追加的收尾动作

**你必须自己清理的东西**（写在 `dispose()` 或 `api.onDispose()` 里）：

- 直接 `document.body.appendChild` 的节点、`window/document` 级监听、`setInterval/setTimeout`；
- 你用 `api.ui.open()` 打开的浮层（`api.ui.close(id)`）；
- 自己创建的 `Blob` URL / `ObjectURL`；
- 想随卸载一起删掉的 `api.kv` 数据。

顺序：`plugin.dispose()` 先跑，然后内核按**注册的相反顺序**执行所有注销函数。

---

## 5. `api` 全景

### 机制层（内核注册表，带记账 + 自动回收）

| api | 成员 | 备注 |
|---|---|---|
| `api.services` | `register(name, value)` `factory(name, make)` `get(name)` `tryGet(name)` `has` `keys()` | `get` 找不到会抛错；`tryGet` 返回 `null`（用于可选依赖降级）。`register`/`factory` 返回注销函数 |
| `api.hooks` | `declare(point, meta)` `contribute(point, item, {order})` `collect(point)` `run(point, ...args)` `pipe(point, value, ...rest)` `first(point, ...args)` `meta(point)` | `contribute` 返回注销函数；order 小者先；同 order 按注册先后 |
| `api.slots` | `bind(id, el)` `bindAll(root)` `mount(id, node\|fn, {order})` `flush(id)` `flushAll()` `el(id)` | `mount` 的 fn 在 flush 时执行，返回 Node / HTML 字符串 / null |
| `api.commands` | `register({id, title, icon?, run(arg), keybind?: {combo, label, when?}})` `run(id, arg)` `get(id)` `list()` `keybinds()` | 按钮、快捷键、托盘菜单都走命令。`combo` 形如 `p` `esc` `ctrl+s` `shift+x` `meta+k` `" "`(空格) |
| `api.settings` | `declareGroup(id, {title, order})` `declare([...])` `list(group?)` `get(key)` `groupTitles()` `defaults()` `validate(key, val)` | 只登记 schema；值由 `store.settings` 持久化，界面由 `ui.settings` 通用渲染 |
| `api.bus` | `on(evt, fn, {once?})` `off(evt, fn)` `emit(evt, ...args)` | `on` 返回退订函数 |

### 捷径层（省掉到处 `tryGet`）

| api | 说明 |
|---|---|
| `api.kv.get/set/remove(key)` | 插件私有的本机存储，键自动加命名空间 `hwboard.plugin.<id>.<key>`（桌面版 `data.json` / 网页版 `localStorage`） |
| `api.prefs.get/set(key)` | 读写由 `api.settings.declare` 声明过的设置项 |
| `api.prefs.onChange(fn)` | 监听 `settings:changed`（`{key, value, old, silent?, imported?, reset?}`） |
| `api.ui.toast(msg)` | 轻提示；服务缺席时静默降级 |
| `api.ui.open(id, node, opts)` / `close(id)` / `isOpen(id)` | 浮层栈（`opts`: `backdrop` `cls` `focusEl` `focusDelay` `onClose`） |
| `api.assets.styles(css)` | 注入样式（字符串或数组），返回撤销函数 |
| `api.onDispose(fn)` | 追加一个卸载时执行的收尾动作 |

### 常量与工具

| api | 说明 |
|---|---|
| `api.HOOKS` / `api.hooksIds` | 13 个内置扩展点常量 |
| `api.EVENTS` / `api.events` | 7 个内置事件常量 |
| `api.dom` | `h(tag, attrs\|class, children)` `esc` `svg` `pad2` `debounce` `throttleRaf` `injectStyle` |
| `api.icons` | `registerIcon(name, {markup, viewBox})` `iconMarkup(name, attrs)` `hasIcon(name)` |
| `api.plugin` | `{id, name, version, description, imported, config}` |
| `api.config` | 清单行上的 `config`（`.hmwk` 用插件对象的 `config` 字段） |
| `api.meta` | 应用 meta（`config/plugins.json` 的 `meta`，boot 后填充） |
| `api.logger` | `info/warn/error`，自动带 `[插件 id]` 前缀 |

### 内置事件

| 常量 | 事件名 | 载荷 |
|---|---|---|
| `APP_READY` | `app:ready` | 装配快照 `{meta, plugins, status}` |
| `PLUGINS_CHANGED` | `plugins:changed` | 同上（热导入/移除后广播） |
| `DATA_CHANGED` | `data:changed` | 作业数据变化 |
| `SETTINGS_CHANGED` | `settings:changed` | `{key, value, old, ...}` |
| `BOARD_REFIT` | `board:refit` | 看板需要重排 |
| `OVERLAY_OPENED` / `OVERLAY_CLOSED` | `overlay:opened` / `overlay:closed` | 浮层 id |

另有两条约定字符串事件：`"topbar.rebuild"`（让顶栏重排贡献）、`"settings.ui.resync"`（让打开着的设置面板重建）。

---

## 6. 扩展点（`api.HOOKS`）

| 常量 | id | 贡献物 | 消费者 | 热导入后 |
|---|---|---|---|---|
| `TOPBAR_META` | `topbar.meta` | Node 或 `() => Node`（按身份缓存，只实例化一次，之后自己改文本） | `ui.topbar` | 立即（顶栏订阅 `PLUGINS_CHANGED`） |
| `TOPBAR_ACTIONS` | `topbar.actions` | `{command, iconOnly?, icon, title, label, cls?, kind?, onMount?(el)}` | `ui.topbar` | 立即 |
| `EDITOR_ROW_ACTIONS` | `editor.row.actions` | `{title, aria?, icon?, cls?, run({row, textarea, subject})}` | `editor.panel` | 立即（每次建行都收集） |
| `MD_EDITOR_TOOLS` | `md.editor.tools` | `{label, title, run(ctxApi)}` | `editor.md` | 下次打开编辑器 |
| `MD_EDITOR_EXTRA` | `md.editor.extra` | Node 或 `(ctxApi) => Node` | `editor.md` | 下次打开编辑器 |
| `MD_INLINE` | `md.inline` | `(src, i, ctx) => null \| {out, len} \| {html, len}`（首个非 null 胜出；`html` 会被占位保护） | `md.core` | 立即 |
| `MD_CLOSER` | `md.closer` | `(ctx) => {}`（扫描结束时收尾未闭合语法，用 `ctx.push(html)`） | `md.core` | 立即 |
| `MD_LINE_PRE` | `md.line.pre` | `(text, ctx) => text`（交给 marked 之前的行级预处理） | `md.core` | 立即 |
| `MD_POST` | `md.post` | `(html, ctx) => html`（marked 之后的 HTML 改写） | `md.core` | 立即 |
| `MD_PLAIN_STRIP` | `md.plain.strip` | `(text) => text`（可见字数统计的语法剥离） | `md.core` | 立即 |
| `BOARD_CARD_HEAD` | `board.card.head` | Node 或 `({subject, items, index}) => Node` | `board.view` | 立即（每次渲染都收集） |
| `FS_TABS` | `clock.fs.tabs` | `{id, title, panel(Node), tick?, onShow?, spaceRun?}` | `clock.fs` | 立即（订阅 `PLUGINS_CHANGED` 同步） |
| `SETTINGS_ACTIONS` | `settings.dataActions` | `() => [{label, note?, text?, control?: "stat"\|"file", accept?, danger?, read?, run}]` | `ui.settings` | 立即（面板开着会重建） |

需要新扩展点时：`api.hooks.declare("my.point", {desc})` 声明 + 消费方 `api.hooks.collect/run/pipe/first`。

---

## 7. 插槽（`api.slots`）

| 插槽 id | 位置 | 典型用途 | order 建议 |
|---|---|---|---|
| `topbar` | 顶栏整条 | 品牌、中心区、右侧动作容器 | 10 / 20 / 30 |
| `topbar.center` | 顶栏中心（`ui.topbar` 绑定的嵌套插槽） | 顶栏时钟等 | 10 |
| `main` | 主体 | 看板、空状态 | 20（空状态）/ 30（看板） |
| `overlays` | 浮层根 | 浮层节点、共享蒙版 | 0（蒙版）/ 1 |
| `status` | 底部状态条 | 轻提示 | 200 |

---

## 8. 现有服务键（消费用 `api.services.get` / `tryGet`）

| 域 | 键 | 提供者 |
|---|---|---|
| 数据 | `store.data` `store.settings` | `store.data` `store.settings` |
| 学科 | `subjects.list` `subjects.byKey` | `core.subjects` |
| Markdown | `md.render` `md.renderInline` `md.escape` `md.h` `text.visibleLen` | `md.core` |
| 数学/颜色/媒体 | `math.render` `math.looksLike` `math.available` / `md.color` / `media.sanitize` | `md.math` `md.color` `md.media` |
| 界面 | `ui.overlay` `ui.toast` `ui.topbar.actions` `settings.open` `plugins.ui` | `ui.overlay` `ui.toast` `ui.topbar` `ui.settings` `ui.plugins` |
| 主题 | `theme.isDark` | `theme.ui` |
| 看板 | `board.api` | `board.view` |
| 编辑 | `editor.panel` `editor.md` `editor.latex` `image.compress` | `editor.panel` `editor.md` `editor.latex` `editor.image` |
| 时钟 | `clock.format` `clock.ring` `clock.fs` `clock.fs.state` | `ui.clock` `clock.ring` `clock.fs` |
| 彩蛋 | `birthday.ui` | `fun.birthday` |
| 内核 | `kernel.plugins` | 内核 |

消费约定：**必需依赖用 `get`（缺了直接报错，便于定位）**；可选依赖用 `tryGet` 并写降级分支。
运行期想知道谁提供了某个键：插件管理卡片 → 点插件 → 「提供的服务键」。

---

## 9. 六个可直接抄的范式

### 9.1 顶栏按钮 + 命令 + 快捷键

```js
api.commands.register({
  id: "my.open", title: "我的功能",
  run: () => api.ui.toast("你好"),
  keybind: { combo: "y", label: "Y", when: () => !api.ui.isOpen("editor.md") }
});
api.hooks.contribute(api.HOOKS.TOPBAR_ACTIONS, {
  command: "my.open", iconOnly: true, icon: "gear", title: "我的功能（Y）", label: "我的功能"
}, { order: 40 });
```

### 9.2 设置项 + 响应变化

```js
api.settings.declare([{
  key: "my.size", group: "appearance", groupTitle: "外观", label: "我的尺寸",
  control: "range", min: 10, max: 40, step: 1, unit: "px", default: 18
}]);
api.prefs.onChange(ev => { if (ev.key === "my.size") paint(); });
```

控件类型：`switch`（默认）/ `range`（`min max step unit autoLabel`）/ `segment`（`options: [[值, 文案]]`，`valueLabel`）/
`colors`（`options`）/ `note`（只显示一行说明）。值会被 `store.settings` 校验并持久化。

### 9.3 往主体挂一块 UI

```js
const box = api.dom.h("div", { class: "my-box" }, "内容");
api.slots.mount("main", box, { order: 40 });
api.assets.styles(".my-box{padding:12px;color:var(--ink-2)}");
```

### 9.4 提供服务给别的插件

```js
api.services.register("my.api", {
  hello: name => "hi " + name,
  list: () => api.kv.get("items") || []
});
```

别的插件：`api.services.get("my.api").hello("x")`。想惰性构造就 `api.services.factory("my.api", () => make())`。

### 9.5 打开一个浮层

```js
const node = api.dom.h("div", { class: "my-modal" }, [api.dom.h("button", { onclick: () => api.ui.close("my") }, "关闭")]);
api.ui.open("my", node, { backdrop: true });
```

`ui.overlay` 负责 Esc 退栈、蒙版与进入动画；用 `api.ui.close("my")` 关闭。

### 9.6 私有存储（跨重启保留）

```js
const KEY = "draft";
api.kv.set(KEY, { text: "…" });          // 落在 hwboard.plugin.<id>.draft
const draft = api.kv.get(KEY) || null;
api.kv.remove(KEY);
```

---

## 10. 约定与红线

1. **不 import 别的插件**。跨插件只走服务键 / 扩展点 / 事件（`.hmwk` 里连相对 import 都不能写）。
2. **不改内核**。需要新机制时，先问「能不能用扩展点表达」。
3. **失败隔离**：你的插件抛错只影响你自己和硬依赖你的插件；不要假设别人一定在。
4. **0 emoji**：图标一律手绘 SVG（`api.icons.registerIcon` + `iconMarkup`），颜色用 CSS 变量（`--ink` `--ink-2` `--ink-3` `--line` `--accent` `--accent-soft` `--accent-deep`），并给深色主题留一份（`html[data-theme="dark"]`）。
5. **id 命名**：`域.功能`（如 `ui.clock` `board.view` `fun.birthday`）；导入的插件建议带自己的前缀，避免与内置冲突。
6. **order 分层**：10 基础设施 / 20 壳 / 30 业务 / 90 彩蛋；导入的插件默认 500。
7. **样式自带**：`styles` 字段或 `api.assets.styles`，卸载自动摘除；不要往全局 CSS 里塞。
8. **启动期顺序**：setup 里别的插件可能还没注册服务 → 要么用 `tryGet` 降级，要么把消费放到 `start()`。

---

## 11. 自检与排错

```bash
node tools/check.mjs        # 静态 + 词汇表 + Node import + jsdom 装配 + 浏览器 + Electron，共 39 项
node tools/plugins.mjs      # 插件管理卡片 11 步（含启停/依赖/搜索）
```

写完内置插件后跑一遍；`.hmwk` 建议先在插件管理卡片里确认「运行中」，再看详情里的贡献清单是否符合预期。

排错对照表：

| 现象 | 原因 / 处置 |
|---|---|
| `找不到服务 "x"：提供它的插件未启用或加载失败` | 依赖插件被停用/未导入；用 `tryGet` 降级，或把 `x` 写进 `requires` |
| `服务重复注册：x` | 两个插件注册了同名服务；换键名 |
| `模块必须 default 导出含 id 的插件对象` / `插件 id 不一致` | 清单行的 `id` 与模块 `export default` 的 `id` 不一致 |
| 导入报 `id 与内置插件冲突` | 换 id |
| 导入报 `插件必须提供 setup(api) 函数` | 补 `setup` |
| 导入后卡片显示「装载失败」 | 详情里的「装载错误」有原始异常；修好后重新导入（会覆盖） |
| 顶栏没出现你的贡献 | 确认贡献的是 `TOPBAR_META`/`TOPBAR_ACTIONS`；热导入时内核会广播，顶栏会自动重排 |
| 快捷键不生效 | `keybind.combo` 写法；`when()` 返回 false 时不触发；输入框内单键不触发（组合键与 Esc 除外） |
| 移除后节点还在 | 你直接 append 到 body 的节点要自己清（`dispose` / `api.onDispose`） |

调试：`__HB__` 就是内核（`__HB__.snapshot()`、`__HB__.services.keys()`、`__HB__.commands.list()`、
`__HB__.ledger.summary(id)`）；插件管理卡片（`P`）里能看到每个插件真实贡献了什么。
