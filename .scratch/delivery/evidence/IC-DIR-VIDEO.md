# IC-DIR-VIDEO 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　13ffbbf5、454eb137、39b02525。

复跑　在 apps/web 运行 `node --test test/ic-005-shots.test.mts`，按报告复跑 empty、missing、role，下载件用 ffprobe 计帧及 FFmpeg 完整解码。

结果　注入空 Blob 曾能下载 0 字节并误报成功。修后编码异常、空片、缺模、撤权和版本变化不留假节点。归档定向组 67 项通过。横 1280×720 24 帧、竖 1080×1920 30 帧、自定 960×720 30 帧，均一秒。另对横竖 720p 30 FPS 首中末帧，边界差至多一个采样像素。重开副本可解码。覆盖档位抽样，未穷举所有组合或证明无 GPU 泄漏。

原始记录　归档 ic-dir-scene-fix-1228/ic-dir-errors-1228/ 下 report.md、red.log、green.log、videos/、format.log、compare.log，../ic-dir-motion-1228/.cache/ic-dir-motion-1228/metrics.log。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

相邻工作树路径以业务仓工作树根目录为起点。
