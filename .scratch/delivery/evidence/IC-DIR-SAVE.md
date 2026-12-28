# IC-DIR-SAVE 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　39b2f36d、457780c9、8f20ae30、e02961cb、00f84daf。

复跑　在 apps/web 运行 `node --test --test-name-pattern="IC-DIR-SAVE|IC-005 关闭" test/ic-005-canvas-browser.test.mts`，另按 revoke/commands 分组复跑。

结果　窗口 A 的 62 曾被 B 的 72 替换，持续离线刷新也失败。修后 A 重开提示冲突，离线改到 63 关页重开仍在，重连仅一次 PUT，无编码或生成。迟到回读不覆盖新选画布。撤权测试曾等第二窗 PUT 超时，实测第一窗 403 保留待选，第二窗已主动阻断，0 PUT，所有者回读不变。离线依赖同浏览器近期身份及本地存储，完全断网时无法获知远端新撤权。

原始记录　归档 ic-dir-save-1228/ic-dir-save-1228/report.md、ic-dir-shot-1228/ic-dir-reload/report.md，../ic-dir-motion-1228/.cache/ic-dir-motion-1228/revoke/ 下 report.md、observed.log、revoked-peer.png。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

相邻工作树路径以业务仓工作树根目录为起点。

分窗回归来源 0cc3701b 对应主线 00f84daf，涉及文件内容相同。
