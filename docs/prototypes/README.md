# Optisensus 原型与验收

两份离线 HTML 保留原有操作依据。UI-002 另做可直接打开的原生 HTML，重做视觉与动效，按[三方对照表](../baseline/three-way-parity.md)登记负责人确认的版本。原型仅供评审，不参与生产构建。

## 离线参考

- [三工作台完整原型](optisensus.html) 用于核对功能、布局和操作路径。
- [CY-007 取帧批注](cy-007.html) 保留独立的缩放、拖动、版本切换和逐帧批注交互，供专项核对。

两份 HTML 可直接用浏览器打开。在仓库根目录运行以下命令，回归测试只覆盖原有主原型的登记场景。

```bash
open docs/prototypes/optisensus.html
node --test docs/prototypes/optisensus.test.mts
```

## UI-002 高保真 HTML

确认稿为 `598d2f2a`，原版有效功能与操作习惯继续保留。未覆盖页面沿用确认稿的布局语言、配色、组件与动效。管理后台单独导航，创作页面隐藏无权的管理入口，暂时不可用的已授权功能保留原因和恢复方式。

按 [QA-UX](../../.scratch/delivery/issues/QA-UX.md) 逐页核对功能归位。取消独立项目工具区，作品交付回到导出和历史，风格图鉴回到 CY 创作，提示词库与个人素材回到画布编辑器，离线草稿融入保存与恢复。核对每项旧操作仍可达。按 [SH-ROLES](../../.scratch/delivery/issues/SH-ROLES.md) 区分运行工作流与修改共享配置，分别验证四角色、未授权和未登录状态。

早期原型制作流程见[项目设计技能](../../.claude/skills/optisensus-design/SKILL.md)和 [frontend-design](../../.claude/skills/frontend-design/SKILL.md)。

首稿交付 `redesign/index.html`。用原生 HTML、CSS 变量、CSS、普通 JavaScript 和本地 Lucide SVG，复杂过渡用 Web Animations API。允许附带相对路径的本地资源。直接双击或从仓库根目录运行 `open docs/prototypes/redesign/index.html`，断网可操作，无需构建或启动服务。

[设计工具环境](redesign/package.json)保留备用。只有开发和测试需要在 `redesign/` 安装工具，运行 `pnpm install --frozen-lockfile`。页面不依赖 React、Vite 或 Base UI。定稿后正式 Web 在 Next.js、React 和 `packages/ui` 中还原，按需使用 Base UI、Lucide 和 Motion。

在 `redesign/` 用 `pnpm test` 运行新稿的 Playwright 用例，直接以 `file://` 断网打开并检查本地资源。按 [UI-001](../../.scratch/delivery/issues/UI-001.md) 的系统、视口和主题矩阵核对截图。另录正常动效、连续操作和反向打断，验证减少动态效果。记录 axe 结果并人工检查键盘、焦点与遮挡。按 [UI-002](../../.scratch/delivery/issues/UI-002.md) 交付可复现版本、路由、证据和待改项。预览通过不代表正式业务验收通过。

## CY-007 专项交互

- 明暗主题切换，并记住本机主题偏好。
- 预览放大、缩小、恢复 100% 和放大后的拖动查看。
- 展开预览与 `Esc` 恢复批注栏。
- 样片、成片和历史输出版本切换，保持当前时间点。
- 时间轴逐帧、播放/暂停、快捷批注和本地提交。

批注只保存在页面内存中，刷新后清空。页面无外部网络请求、无第三方资源，也不包含任何真实账号、密钥或业务数据。

### 历史验证

2026-12-26 在 Chromium 1440×900 下实际加载三份 HTML，验证合并版主题切换与刷新保持、缩放 50%～400%、放大后拖动、展开/`Esc`、版本切换、逐帧和批注提交。控制台错误 0，外部请求 0。
