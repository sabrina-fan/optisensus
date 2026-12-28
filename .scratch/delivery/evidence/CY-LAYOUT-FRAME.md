# CY-LAYOUT-FRAME 开发验收

版本　eb971910、8ea60e62，收口基线 bc3db0d1。

复跑　apps/web 下 `node --test --test-timeout=90000 test/cy-007-parity-browser.test.mts`。apps/api 下 `node --test --test-concurrency=1 --test-timeout=90000 test/{edit-approval-layout-output,edit-approval-http-reference,reference-domain}.test.mts`。

结果　旧中点可能落在转场。本树离线 Web 8/8、API 20/20。三套预览摘要不同，取帧毫秒为 5000、5000、5000、0，越界禁存，手选重开后可恢复自动。监听的 POST 仅含 layout-preview 和 read-grants。参考模式同一输出取三个不同帧，拒绝过期选择。转场、字幕延迟和指定帧优先用例通过。截图位于本树 `.cache/layout-frame/{auto,manual}.png`。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　d75ebd56、957d3287、1fa7ba17。

复跑　按报告复跑 api、interval、web、race2。

结果　修复模板 400、方案 frame 缺失、同版手选快照误过及转场低亮度。API 65/65、Web 14/14，另有区间 3/3 和竞态 2/2。重复预览三笔取帧，模型调用数不增，旧选择 409、撤权 403。

原始记录　归档 cy-layout-frame-fix-1228/cy-layout-frame-fix-1228/report.md。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。
