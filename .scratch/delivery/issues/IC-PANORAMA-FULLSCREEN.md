# IC-PANORAMA-FULLSCREEN · 全景沉浸查看与退出

**What to build:** 从已有全景预览进入沉浸查看，保留旋转能力并返回原画布。

**Blocked by:** IC-004

**Status:** ready-for-agent

**原任务归属**　IC-PANORAMA-FULLSCREEN

**增量覆盖**　IC-004

**产品追溯**　画布第二批 复核 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　复用 BoardInspector.tsx 的预览和 use-panorama-pixels.ts 的授权检查，不另建媒体加载通道。

**改动边界**　先对照原版与现有入口留证，仅补已复现的等价性缺口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [ ] 进入后旋转查看，用退出按钮或 Esc 返回，画布视口、选中节点和焦点可恢复，重复进入无残留遮罩。
- [ ] 浏览器拒绝全屏时可返回预览，查看中撤权或切换项目时停止显示旧素材并释放资源。
- [ ] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。
