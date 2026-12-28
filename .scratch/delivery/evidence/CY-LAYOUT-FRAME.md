# CY-LAYOUT-FRAME 开发验收

版本　eb971910、8ea60e62，收口基线 bc3db0d1。

复跑　apps/web 下 `node --test --test-timeout=90000 test/cy-007-parity-browser.test.mts`。apps/api 下 `node --test --test-concurrency=1 --test-timeout=90000 test/{edit-approval-layout-output,edit-approval-http-reference,reference-domain}.test.mts`。

结果　旧中点可能落在转场。本树离线 Web 8/8、API 20/20。三套预览摘要不同，取帧毫秒为 5000、5000、5000、0，越界禁存，手选重开后可恢复自动。监听的 POST 仅含 layout-preview 和 read-grants。参考模式同一输出取三个不同帧，拒绝过期选择。转场、字幕延迟和指定帧优先用例通过。截图位于本树 `.cache/layout-frame/{auto,manual}.png`。
