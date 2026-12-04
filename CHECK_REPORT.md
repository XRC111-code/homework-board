# 自检报告

- 运行环境：Node 24.14.1 + jsdom 24 + 本机 Edge（puppeteer-core 驱动）
- 生成时间：2026-12-03（新增「插件管理卡片」后复跑）
- 命令：`node tools/check.mjs`（五层：静态 / 词汇表 / 运行时导入 / jsdom 装配+行为 / 浏览器级交互）

```
自检结果
========================================================================
PASS config/plugins.json 可解析且有 32 个插件
PASS 插件 id 无重复
PASS 所有 module 文件存在
PASS 所有 requires 指向清单内 id
PASS 所有 UMD 资源存在
PASS 分层 patch 只引用已知插件
PASS 语法检查 43 个模块
PASS 所有相对 import 可解析
PASS CSS url() 引用全部存在
PASS 钩子名都在内核声明（用 13 个）
PASS 事件名都在内核声明（用 3 个）
PASS services.get 都有对应 register（19 个键）
PASS 全项目无 emoji
PASS 全部插件/内核模块可被独立导入（入口 main.js 除外，由 jsdom 启动测试覆盖）
PASS HTTP 冒烟 73 个 URL 全 200
PASS 装配启动：31/32 插件 ok
PASS topbar / main 槽位已被插件填充
      -> topbar=true main=true
PASS boot-error 兜底未触发
PASS 内核 API 挂载（window.__HB__）
PASS 看板列已渲染（空数据 -> 空状态）
      -> cols=0
PASS 行为：新增作业后看板重渲染
PASS 行为：MD 管线（marked+KaTeX）
PASS 行为：settings.open 打开浮层
PASS 行为：ui.shortcuts 贡献的快捷键清单可见
PASS 行为：overlay.close.top 关闭浮层
PASS 行为：board.clear 两步确认后清空
PASS 装配账本：记录了插件贡献（服务/钩子/命令/槽位/设置）
      -> {"svc":["board.api"],"hooks":["topbar.meta"]}
PASS 行为：plugins.open 打开插件管理卡片
PASS 卡片视图渲染全部插件
      -> 卡片=32 清单=32
PASS 统计条数字来自真实注册表
      -> 31运行中1已停用29服务键19命令11扩展点
PASS 统计条无 null 泄漏
      -> 31运行中1已停用29服务键19命令11扩展点
PASS 运行时层初始为空
      -> null
PASS 启停写入运行时层（不写文件）
      -> {"version":1,"plugins":{"board.view":{"enabled":false}}}
PASS 卡片提示依赖受影响（失败隔离语义，非连带跳过）
      -> 清空看板board.clear依赖缺失1钩子1命令←board.viewstore.data
PASS 分层装配：?layer=staging 打开 md.footnotes 并即时生效
      -> md.footnotes=running
PASS 无脚本错误（jsdomError）
PASS 浏览器级：交互 7/7 步通过且无页面错误
PASS 浏览器级：插件管理卡片 11/11 步通过且无页面错误
========================================================================
38/38 通过
```

## 本轮新增：插件管理卡片（ui.plugins）

改动分三层，内核只加"机制"、界面全在插件里：

1. **内核账本**（`js/core/kernel.js`）：`createLedger()` + `makeApi` 里的记账包装，
   给每个插件的 `services / hooks / commands / slots / settings` 套一层转发并记账；
   失败/跳过的插件在装配结束时 `ledger.drop()`，半途失败不会被画成"贡献了这些"。
   `boot()` 返回的 `status[]` 增加 `order / module / requires / optional / config / contributions`。
2. **运行时装配层**（`js/core/loader.js`）：`readRuntimeLayer() / writeRuntimeLayer()`，
   存 `localStorage` 的 `hwboard.plugins.runtime`，作为所有静态层之后的最后一层 patch 应用；
   另存 `manifestEnabled` 快照，让卡片能区分"清单默认"与"运行时改写"。
3. **界面插件**（`js/plugins/ui.plugins.js` + `css/plugins/ui.plugins.css`）：
   卡片视图（按 order 分档、贡献徽章、依赖）、依赖视图（requires 连线）、
   详情面板（服务键/扩展点/命令/插槽/设置/停用影响面）、搜索与筛选、一键启停。
   入口：顶栏拼图按钮、快捷键 <kbd>P</kbd>、命令 `plugins.open`、服务 `plugins.ui`。

## 本轮发现并修复的问题

1. **自检脚本跨平台**：`/tmp` 在 Windows 上被解析成 `D:\tmp` 导致 ENOENT；
   改用 `os.tmpdir()` + `mkdtempSync`，跑完清理。
2. **Node 21+ 全局 navigator 只读**：`Object.assign(globalThis, {navigator})` 抛
   `Cannot set property navigator`（原报告在 Node 20 上生成）。改为逐键
   `defineProperty` 并记录原描述符，结束时按描述符还原（原本 `saved[k]=g[k]` 也没法还原只读 getter）。
3. **顶栏图标按钮选择器冲突**：新按钮复用了 `.set-btn`，`interact.mjs` 的 `p.click(".set-btn")`
   命中插件按钮而非设置按钮，设置浮层用例 2 连败。`set-btn` 改为由 `ui.settings` 自己声明
   （`cls` 字段），顶栏只保留通用 `.icon-btn`。
4. **统计条渲染出 `null`**：`statsBox.append(...)` 遇到条件为假时的 `null` 会写成文本节点；
   改为先收集再过滤。
5. **卡片布局松散**：开关原本独占一行，卡片过高；改为头部一行（名称+状态+开关），
   徽章/依赖/标记放第二行，并用 `←` 区分"提供的"与"依赖的"。
6. **详情操作栏被截断**：详情内容长时"停用此插件"按钮滚出可视区；
   拆成 `.plg-detail-scroll`（可滚）+ 常驻底部 `.plg-detail-actions`。
7. **深色主题缺陷**：卡片本体没变深（只有子元素被覆盖）、开关轨道与卡片同色只剩白点、
   详情操作栏是纯白块——逐项补齐 `html[data-theme="dark"]` 规则。

## 语义修正（重要）

初版卡片把停用依赖描述成"连带跳过"，与内核真实行为不符：按 README 的失败隔离设计，
**停用依赖不会跳过依赖者**，依赖者照常运行、只在调用缺失服务时降级告警。
已改为"依赖缺失"，并在详情里明确写出这一语义；对应测试也从断言"连带跳过"改为
断言"board.view 已停用、board.clear 仍运行"，保证文档、界面、测试三者一致。

## 历史修复（保留）

- **插件 CSS 未挂载**：19 个样式文件补回 `assets.styles`；
- **设计令牌丢失**：core.css 头部残留 `<style>` 标签被解析成选择器，变量全失效；
- **boot-error 白卡**：`.boot-error{display:flex}` 压过 `[hidden]`；
- **顶栏结构偏离**：ui.topbar 多余包装层破坏居中与 `margin-left:auto`；
- **favicon 404**：index.html 内嵌手绘 SVG；
- **编辑蒙版遮挡侧栏**：backdrop 从 panel 内部移回 body 级共享层（ui.overlay 统一开关）。

## 交互覆盖

- `tools/interact.mjs`（7 步）：打开编辑面板 → 填写保存 → 看板/统计更新 → E 重开 →
  设置浮层开合 → Ctrl+E MD 编辑器 → 蒙版回归，0 页面错误；
- `tools/plugins.mjs`（11 步）：顶栏入口 → P 打开 → 卡片/依赖视图 → 搜索 → 详情 →
  停用写入运行时层 → 重载生效 → 恢复默认 → Esc 关闭，0 页面错误。
