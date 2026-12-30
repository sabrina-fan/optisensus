# CY-PREVIEW-NAV · 镜头定位和全屏预览

版本　基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`，`work/parity-preview`，本票代码、测试和截图同一提交。用 `git log -1 --format=%H -- .scratch/delivery/evidence/CY-PREVIEW-NAV.md` 查提交。
复跑　`pnpm --dir apps/web exec playwright test cy-preview-nav.spec.mts --repeat-each=2`，另跑 `cy-timeline-layout.spec.mts` 和 `ui-ux-cy-editor.spec.mts`。先离线装依赖并执行 `pnpm build:business`，测试使用本机隔离 PostgreSQL、合成 PDF、FFmpeg 测试片和平台模拟器，拦截外联。
结果　两轮均先验独立 HTML，再用同一账号、工程和媒体版本验正式 React。连续切镜后，播放头、画面时间戳及解码器最终帧均为 21 帧（0.700 秒）。原生全屏和拒绝后的页内放大均保留预览，Esc 恢复焦点。React 再前进一帧，点退出保留第 22 帧和镜头 2。

## CY-001 · 决定 13、14

- 只读核对 `references/CY-Studio/app/web/project-editor.js` 第 207、230、479–483 行。原版按图书分镜起点定位，整块预览可全屏。未运行原版。
- 首败为交接客户端丢弃 `bookShotEnds=[21,60]`。无替换的 60 帧图书成片在独立 HTML 和 React 都只显示一个片段。原版分镜与替换区间用途不同。现在只取目标工程匹配素材及版本的图书交接时间。缺字段、非正数、非整数、乱序、重复或末帧不符时沿用原片段。刷新恢复正常交接后重现两镜。
- 独立入口 `apps/web/test/support/cy-preview-nav.html` 由测试以 Vite 加载，正式入口 `/workbench/cy/projects/{projectId}/editor?workspaceId={workspaceId}`。进入工程剪辑，点左侧 02 → 01 → 02，再快速切换，核对右上角全屏、字幕和 Esc。复用既有时间轴和播放器，未改分层替换或渲染。
- 接口前缀 `/api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}`。两端复用 `fetchEditorState` GET `/editor`、`fetchEditorHandoffs` GET `/editor/handoffs`、`ensurePreviewProxy` POST `/assets/{assetId}/versions/{versionId}/preview`。合成稿经真实本地 POST `/editor/handoffs` 交接并回读，未登录 GET 工程返回 401。定位和全屏期间无业务请求，重开仍只有修订 0。未新增服务、API、权限、存储或计费操作。
- 离线业务验证覆盖浏览器拒绝全屏、异常交接恢复、只读与撤权。未做生产、真实 COS、付费渠道、远端 CI 或跨浏览器实机验证。全量 verify 由 t1fx 按组合批次执行。回退可撤销本票提交，无数据迁移。
- t1g5 使用 pstack 实现、行为测试、边界校验、实物验证，Matt implement/tdd、verify-optisensus、finesse-ui，frame-smith 仅参考动效。截图见 [HTML](CY-PREVIEW-NAV/html.png)、[React](CY-PREVIEW-NAV/react.png)、[全屏](CY-PREVIEW-NAV/react-full.png)、[拒绝后预览](CY-PREVIEW-NAV/react-fallback.png)。
