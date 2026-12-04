# 作业看板 · 微内核重构版（一切皆插件）

把原来 923 KB 的单文件 `uploads/作业看板.html` 重构成 dsh（DeepSeek Harness）式的
**微内核 + 插件**架构：内核只提供机制（服务键发现、装配循环、槽位、钩子管道、
命令总线、配置分层），看板、编辑器、时钟、设置页、备份、甚至品牌图标，
全部是注册进内核的对等插件。删除任何一行插件配置，应用照常启动——
这正是 dsh 的"微内核时刻"：**一切可组合的东西都是配置里的行**。

```
homework-board/
├── index.html                 外壳：只有 <div data-slot>，不写死任何组件
├── config/
│   ├── plugins.json           插件清单（装配的唯一真相源，33 行）
│   └── layers/
│       ├── staging.json       层：整行打开默认关闭的 md.footnotes、调高城市上限
│       └── user.json          层：改插件配置（图片压缩参数、世界时钟上限等）
├── css/
│   ├── core.css               内核样式（仅变量、全局骨架、启动兜底）
│   └── plugins/*.css          每个插件自己的样式（清单里声明、按需注入）
├── assets/vendor/             marked + KaTeX（内联 UMD 抽成文件，字体已本地化）
├── js/
│   ├── main.js                启动入口：装配循环 + 崩溃兜底
│   ├── core/                  微内核（7 个机制模块 + icons）
│   │   ├── kernel.js          装配循环：清单→分层patch→拓扑排序→注入→setup→start
│   │   ├── bus.js             事件总线（发布/订阅）
│   │   ├── services.js        服务键注册/发现（{key:"ui.toast"} 式依赖）
│   │   ├── hooks.js           钩子：collect（贡献点）+ pipe（可截断管道）
│   │   ├── slots.js           槽位挂载（body 上的 .hw-row/.ctx-menu 也能归位）
│   │   ├── commands.js        命令注册表（按钮/快捷键都只是命令的投影）
│   │   ├── settings-api.js    声明式设置：schema 默认值+校验+分层持久化
│   │   └── icons.js           SVG 图标注册表（全部手绘线性图标，无 emoji、无图标库）
│   └── plugins/               33 个插件（见下表）
├── electron/                  桌面壳（Electron 主进程 + 预加载桥）
│   ├── main.js                窗口 / 托盘 / 内置静态服务 / 单实例
│   └── preload.js             contextBridge 窄桥：托盘命令 ⇄ 页面命令总线
├── build/                     图标（make-icon.mjs 生成：ico + 托盘 png）
└── tools/                     自检 / 打包 / 截图脚本
```

## 桌面版（Electron 便携 exe）

```bash
npm install                 # 装 electron + electron-builder
node tools/make-icon.mjs     # 生成 build/icon.ico 与 build/tray.png
node tools/build.mjs         # 产出 dist/作业看板-2.2.0-portable.exe（单文件免安装）
node tools/build.mjs --dir   # 只出解包目录（验证用，快）
```

**托盘行为**：点窗口关闭按钮 = 收进托盘（进程继续驻留，不弹任何气泡提示）；
托盘图标左键单击 = 显示/隐藏窗口，右键菜单 = 显示作业看板 / 插件管理 / 设置 / 编辑作业 / 退出。
真正退出只能走托盘菜单的「退出」，避免误关后进程残留。启动参数 `--hidden` 可让窗口建好但不显示
（开机自启 / 后台驻留），`--startup` 则启动后直接最小化。

**为什么内置了一个本地静态服务**：`file://` 下 ES Module 会被 CORS 拦掉（`<script type="module">` 直接失败），
所以主进程起了一个只读的 `127.0.0.1:<随机端口>` 服务来喂页面，路径映射做了 `..` 穿越防护。

**数据存哪儿**：桌面版不把本机数据放进浏览器存储——内置服务的端口每次随机，`localStorage` 的 origin
跟着变，重启即丢。作业、设置、插件启停、时钟与生日配置统一写进程序目录的 `data.json`
（便携版在 exe 旁边，拷走整个目录即迁移），由主进程读写、页面走 `window.harness.store` 同步桥。
文件不存在就按空数据起步；导入备份后以导入内容为准。网页版仍用 `localStorage` / IndexedDB。

**网页版仍然是主体**：桌面壳只是外壳。内核与所有插件里没有任何 Electron 依赖，
`desktop.shell` 插件检测不到 `window.harness` 就静默退出——同一份代码在浏览器和桌面都能跑。

## 与 dsh 设计理念的对照

| dsh / Cordis 概念 | 本项目对应 |
|---|---|
| 微内核只造机制，不造行为 | `js/core/` 不知道"作业"是什么，它只搬运行 |
| cordis.yml 条目树 | `config/plugins.json` 的行 + 依赖顺序 |
| 分层 patch 装配 | `config/layers/*.json`：追加插件、改配置，不改代码 |
| 服务键发现 | `api.services.get("ui.toast")`——只认 key，不认实现 |
| 插件即扩展点 | hooks：`md.inline`、`topbar.actions`、`board.cardHead` 等 |
| 失败隔离 | loader 逐插件 try/catch；坏插件只降级不拖垮整体 |
| 一切可替换 | 换渲染器/存储 = 换一行配置（见"替换实现"） |
| 装配结果可见 | 内核账本 `kernel.ledger` → 插件管理卡片 `ui.plugins` |

## 插件管理卡片（`ui.plugins`）

按 <kbd>P</kbd> 或点顶栏的拼图按钮打开。它把"装配"这件平时看不见的事画出来：

- **卡片视图**：按 `order` 分档，每张卡显示状态（运行中 / 已停用 / 依赖缺失 / 装载失败）、
  贡献徽章（服务 / 钩子 / 命令 / 槽位 / 设置）与依赖；
- **依赖视图**：按 `requires` 画连线，实线硬依赖、虚线软依赖，一眼看出关掉谁会断谁的服务；
- **详情面板**：列出该插件在装配期真正贡献的**服务键、扩展点、命令、插槽、设置项**，
  以及"停用影响面"；
- **一键启停**：开关不写文件，落到本机的**运行时层**（桌面版 `data.json`、网页版 `localStorage` 的
  `hwboard.plugins.runtime`），由 loader 作为所有静态层之后的最后一层 patch 生效——
  与 `config/layers/*.json` 同一套语义，重载页面后生效；
- **热导入 `.hmwk`**：头部「导入 .hmwk」立即装载（源码存本机 `hwboard.plugins.imported`），
  导入的插件卡片带「已导入」标记，详情里可「移除此插件」——热卸载，不必重载。

这些数字不是写死的：内核在 `makeApi` 时给每个插件的 `services / hooks / commands / slots / settings`
套了一层**记账包装**（`js/core/kernel.js` 的 `createLedger`），装配完成即得到每个插件"贡献了什么"的
账本，卡片只是账本的投影。内核不认识"插件管理"这个界面，界面也不认识任何一个具体插件。

注意卡片提示的语义：停用一个被依赖的插件时，依赖者**不会**被连带跳过——按失败隔离设计，
它们照常运行，只在调用缺失服务时降级告警。所以卡片标的是"依赖缺失"，不是"连带跳过"。

## 插件清单（33）

| 插件 | 职责 | 主要贡献 |
|---|---|---|
| core.subjects | 学科注册表（图标、配色） | `core.subjects` 服务 + `subject:changed` |
| store.local / store.idb / store.settings / store.data | 键值与文档库存储；作业数据语义层 | `store.kv`、`store.docs`、`store.settings`、`store.data` |
| md.core | Markdown 管线 + marked 配置 | 管道 `md.inline`、钩子 `md.post`、`md.render` |
| md.media / md.math / md.color / md.highlight / md.footnotes | 懒加载图片、$公式、彩色文字、语言高亮、脚注 | 各自对 `md.inline` / `md.closer` 的补丁 |
| ui.overlay | 浮层栈 + 焦点管理 + 背景锁定 | `ui.overlay`、命令 `overlay.close.top` |
| ui.toast | 轻提示 | `ui.toast` |
| theme.ui | 外观/密度/配色、看板显示开关 | `theme.api`，设置组 appearance / board |
| ui.topbar | 顶栏装配（品牌/日期/统计/操作槽） | 槽位 `topbar` |
| board.api / board.view | 作业数据引擎、看板渲染+筛选/搜索/拖拽/导出 | `board.api`、`board.render`，钩子 `topbar.meta` / `topbar.actions` / `board.cardHead` |
| board.clear | 两步确认清空 | 命令 `board.clear` + `topbar.actions` |
| editor.panel / editor.md / editor.image / editor.latex | 编辑抽屉、MD 编辑器、图片压缩上传、公式编辑 | 槽位 `main`、钩子 `editorRow.actions` / `md.editor.tools` / `md.editor.extra` |
| clock.ring | 环形时钟（可选，演示分层装配） | `clock.ring`，设置组 clock |
| ui.clock / clock.fs / clock.countdown / clock.stopwatch / clock.alarm / clock.world | 全屏时钟模式与四个时钟应用 | 命令 `clock.open`、钩子 `fs.tabs` |
| viewer.image | 图片灯箱（缩放/平移/下载） | 命令 `image.view`、钩子 `md.post` |
| ui.empty | 空状态艺术字 | `ui.empty`（被 board / clock.fs / viewer 复用） |
| data.backup | 导出/导入 JSON、选择数据目录、File System Access 自动备份 | `data.backup`，设置组 data |
| ui.settings | 设置抽屉：按 schema 渲染，不认识任何具体设置项 | `ui.settings`、命令 `settings.open` |
| ui.shortcuts | 把命令表投影成键盘快捷键 + 设置页快捷键清单 | 设置组 shortcuts（custom 字段） |
| ui.plugins | 插件管理卡片：装配结果可视化（状态/依赖/贡献点）+ 一键启停 | 命令 `plugins.open`（P）、`plugins.ui` 服务、顶栏入口 |
| desktop.shell | 桌面壳桥接：托盘菜单 ⇄ 页面命令总线（网页环境自动跳过） | 监听 `window.harness` 命令通道 |

## 运行

纯静态、无构建。ES Module 需要 HTTP 服务：

```bash
cd homework-board
python3 -m http.server 8000     # 或 npx serve
```

打开 <http://localhost:8000/>。分层装配演示：
`?layer=staging`（打开默认关闭的脚注语法插件）、`?layer=user`（改压缩/上限配置）。
`md.footnotes` 在主清单里 `"enabled": false`——不写一行代码开关它，只加一行层 patch。

## 写一个新插件

两种方式，完整参考见 [skill.md](skill.md)：

1. **内置插件**：`js/plugins/<id>.js` 导出 `{ id, name, order?, requires?, setup(api), start?(api), dispose?(api) }`；
   在 `config/plugins.json` 加一行；样式写进 `css/plugins/<id>.css` 并在行里声明 `assets`；
2. **热导入 `.hmwk`**：一个 `.hmwk` 文件就是一个 ES 模块，`default` 导出同样的插件对象（清单字段写在对象上）。
   在插件管理卡片里点「导入 .hmwk」立即装载，源码存在本机（桌面版 `data.json` / 网页版 `localStorage`），
   「移除此插件」即热卸载——不改清单、不用重编译、不用重载页面。

示例：[examples/hello.hmwk](examples/hello.hmwk)（设置项 + 命令 + 快捷键 + 顶栏信息片 + 私有存储 + 内联样式）。

内核 API（`api`）：机制层 `services / hooks / slots / commands / settings / bus`，
捷径层 `kv / prefs / ui / assets / onDispose`，外加 `dom / icons / logger / HOOKS / EVENTS / config / plugin / meta`。
运行期装卸走服务键 `kernel.plugins`（`import / remove / load / unload / list / imported`），
变化会广播事件 `plugins:changed`。

内置扩展点：13 个，见 `api.HOOKS`（`topbar.meta` `topbar.actions` `editor.row.actions` `md.editor.tools`
`md.editor.extra` `md.inline` `md.closer` `md.line.pre` `md.post` `md.plain.strip` `board.card.head`
`clock.fs.tabs` `settings.dataActions`）；内置事件 7 个，见 `api.EVENTS`。

## 替换实现（配置即装配）

- 换 Markdown 渲染器：新插件注册 `md.render`，把 `md.core` 的行置 `"enabled": false`；
- 作业数据改走服务器：注册同名 `store.data` 的 `remote.data` 插件（requires 留 `store.local` 做回退）；
- 不要时钟：删掉 6 行 clock.*；不要备份：删 `data.backup`。互不认识的插件靠服务键说话，缺了就走各自的降级分支。

## 兼容性与已知约束

- 数据键与原单文件版一致（`hwboard.v2`、`hwboard.settings`、IndexedDB `hwboard`），旧数据无缝接管；
- 单文件版内联的 marked/KaTeX/mhchem 已抽为 `assets/vendor/`，字体 20 个 woff2 全部本地化；
- 插件级降级（如 store.idb 失败→仅 localStorage）与原实现行为一致；
- 禁用某插件时，依赖其服务名的插件会在调用点捕获并告警（失败隔离），个别组合（如禁 `viewer.image` 不影响灯箱之外的功能）；
- 插件管理卡片的启停存在本机（桌面版 `data.json` 的 `hwboard.plugins.runtime`，网页版 `localStorage`），只影响当前机器；
  换机器/清缓存即回到清单默认。要固化到项目，把 `enabled` 写进 `config/layers/user.json`；
- 全项目 0 emoji：图标一律手绘 SVG（`js/core/icons.js` 注册表 + 学科图标）。

## 自检

```bash
node homework-board/tools/check.mjs
```

五层检查，共 39 项：

1. **静态**：插件清单 JSON/去重/module/requires/assets 路径、分层引用、
   47 个 JS 模块语法、相对 import 解析、CSS url() 资源存在性；
2. **词汇表**：钩子名 13 个、事件名、20 个 `services.get` 键全部有对应
   `services.register`（服务键闭环）；
3. **运行时**：全部插件/内核模块可被 Node 独立 import（证明无顶层浏览器访问）；
4. **装配与行为（jsdom + HTTP）**：起临时服务器在 jsdom 中跑 `main.js`——
   33/34 插件进入 running（1 个按清单默认停用）、槽位被填充、看板渲染新条目、MD 管线出 KaTeX、
   `settings.open`/`overlay.close.top` 命令驱动浮层开合、
   `board.clear` 两步确认清空、`?layer=staging` 层打开脚注插件并即时生效；
   装配账本记录贡献、`plugins.open` 打开卡片、统计条数字与注册表一致、
   启停写入运行时层并提示依赖受影响；
5. **浏览器级（可选，puppeteer + 本机 Chrome/Edge）**：`tools/interact.mjs` 真实点击/键入——
   打开编辑面板、填写保存、看板与顶栏统计更新、E 重开、设置浮层开合、
   Ctrl+E MD 编辑器（工具栏/颜色条），全程 0 页面错误；`tools/plugins.mjs` 另跑
   插件管理卡片的 11 步用例（卡片/依赖视图、搜索、启停 -> 重载生效 -> 恢复默认）；
6. **桌面级（可选，Electron 打包产物 + CDP）**：`tools/electron-test.mjs` 无窗口验证
   进程存活、页面真实装配、静态服务可用、托盘命令通道。

jsdom 与 puppeteer 均为可选依赖（`cd tools && npm i jsdom puppeteer`；缺失时相应项记 SKIP，其余照常）。
当前完整结果见 [CHECK_REPORT.md](CHECK_REPORT.md)。
