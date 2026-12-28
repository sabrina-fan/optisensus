# IC-DIR-VIEW 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　5d8ba626、8d9e9da7、04858a19、982483f3。

复跑　在 apps/web 运行 `node --test test/ic-005-{canvas-browser,director,director-gaps}.test.mts`，按报告复跑 directions、view、clean。

结果　未知目标和遮罩读屏名称曾失败。实页验证拖动与数值联动、目标跟随和解除、重开、六向、全屏、九宫格及横竖遮罩。静态辅助开关 PNG 相同。动态竖屏退出全屏严格哈希仍不等，691200 通道中 925 个差 1 色阶，构图未偏移。全屏导出由 DOM 触发，另在非全屏实点。未据此声称逐像素相等。

原始记录　归档 director-qa-close-1228/director-qa-close-1228/report.md，../ic-dir-motion-1228/.cache/ic-dir-motion-1228/report.md 和 portrait2.log。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

相邻工作树路径以业务仓工作树根目录为起点。
