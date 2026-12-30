# IC-PANORAMA-FULLSCREEN · 全景沉浸查看与退出

**What to build:** 从已有全景预览进入沉浸查看，保留旋转能力并返回原画布。

**Blocked by:** IC-004

**Status:** in-progress

**负责人**　t1fz（work/parity-pano）

**验收证据**　evidence/IC-PANORAMA-FULLSCREEN.md

**写入文件**　Optisensus/apps/web/app/ic-001/canvas/BoardInspector.tsx、Optisensus/apps/web/app/ic-001/canvas/PanoramaPreview.module.css、Optisensus/apps/web/app/ic-001/canvas/panorama-immersive.ts、Optisensus/apps/web/test/ic-003-board-panorama.spec.mts、Optisensus/apps/web/test/support/panorama-immersive-html.mts、Optisensus/.scratch/delivery/issues/IC-PANORAMA-FULLSCREEN.md、Optisensus/.scratch/delivery/evidence/IC-PANORAMA-FULLSCREEN.md、Optisensus/.scratch/delivery/evidence/ic-panorama-fullscreen

**原任务归属**　IC-PANORAMA-FULLSCREEN

**增量覆盖**　IC-004

**产品追溯**　画布第二批 复核 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　复用 BoardInspector.tsx 的预览和 use-panorama-pixels.ts 的授权检查，不另建媒体加载通道。

**改动边界**　先对照原版与现有入口留证，仅补已复现的等价性缺口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 进入后旋转查看，用退出按钮或 Esc 返回，画布视口、选中节点和焦点可恢复，重复进入无残留遮罩。
- [x] 浏览器拒绝全屏时可返回预览，查看中撤权或切换项目时停止显示旧素材并释放资源。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

## 交付记录

2026-12-30 · t1fz · [复现、联验与截图](../evidence/IC-PANORAMA-FULLSCREEN.md) · 本地实现 `a23a9832a`。单票验收通过，待 t1fx 组合批次全量验证。
