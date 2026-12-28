# IC-DIR-SCENE 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　66037678、04a05d51、4b5cc7f0、39b02525。

复跑　在 apps/web 运行 `node --test test/ic-005-{panorama,panorama-browser,shots}.test.mts`，按报告复跑 withdraw、same、late。

结果　同版本导出拒读 403 后原预览仍在，见 red-scene3.log。修复后截图禁用，观景条与下载清空，同视野拒读画面与清屏一致。迟到 403 不撤下新图。重开保留背景和构图，单张、环绕及视频未带网格。归档拒读为故障注入。

原始记录　归档 ic-dir-scene-fix-1228/ic-dir-errors-1228/ 下 report.md、same.log、late.log、directed.log，另见 [既有正式画布](IC-DIR-1228.md)。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。
