# FRAME-01 · 【CY·Studio】取帧回执和独立帧表

版本　Optisensus 基于 740a157 的工作树，tc-agent-runtime 422efca1。Node 26.14.0，TS 7.0.2。仅使用合成样例和归档记录。

复跑　单仓执行 `pnpm exec vitest run tools/dev/frame-`。核对中台时执行 `pnpm contract:compare` 和 `node tools/dev/frame-baseline-verify.mts --provider-platform ../tc-agent-runtime/platform`。结果在 `.cache/frame-baseline/report.md` 和 `report.json`，含逐行帧表、请求、回执、错误、缺口和逐单取证模板。

结果　独立目录没有中台仓和历史归档，18 项测试通过。实际双仓离线核验通过 46/46 项，MP-003 两版 OpenAPI、请求和查单版本、固定摘要一致。0.1.0 的 SHA-256 为 `1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512`，0.2.0 为 `ae94b14779b6ef4d64fae9274fb6cf4fd79ce8ccac928659bd0ed6ba3e3bb67b`。

## 01 · 回执核对

既有 `contracts/mp-003/contract.test.mts` 覆盖摘要、版本、请求限制、授权、状态和终态产物。新增检查区分业务 jobId、平台 executionId、202 受理与 200 查单。模拟 750 ms 同键受理沿用执行编号。取消受理后继续查终态。0.1.0 仅收整数毫秒，lookup 缺 operation，产物只有类型、字节数与摘要。封闭对象扩展须另核兼容版本和 SDK。探测、授权续签、预览与用量仍需真实验证。

## 02 · 独立帧表

依据 CY-Studio 的 task-codex.js、note_images.py、原版合成样片探测记录及 frame-observations.csv。CY 的带秒数 JPEG 附件与无限画布的 PNG 节点、即梦连续口播的衔接尾帧分别验收。

首组 21 点请求命中 21，回读缺失保持为空。补测 20 点回读命中 20，请求命中 19，按保存秒数命中 18。24 fps 的 1/24 秒正好命中帧 1，原播放器回读 0.041666 秒实截帧 0。非零起点 500 ms 时，709 ms 请求和 650 ms 回读均落在帧 3。按精确时基和左闭右开区间判定，邻帧容差为零。缺映射或可靠末点时提示无法判定。同名异版本使用合成标记区分，未验真实解码。

## 回归与范围

首败包括契约漂移和自比对仍返回成功、来源分组依赖行序、无效时基抛错、709 ms 请求被回读值覆盖。修复后用公开 CLI 和帧表入口复测。测试使用临时契约副本，原版快照与黄金记录未改动。无真实 COS、模型或业务用量。网页操作、授权、实际 PTS、图像和账本由 QA-FRAME 联调。回退时撤回本票工具、工单及入口记录，无服务或数据库变更。

采用 Matt tdd、pstack 行为验证和 verify-optisensus。原始派发提示词如下，执行中已取消时间上限。

```text
/tdd 独立完成真实工单 .scratch/delivery/issues/FRAME-01.md 全部 01 和 02 验收，按 AGENTS.md 和 pstack，实际写可复用离线核验代码、测试及对照证据，在本票记录结果。仅写当前工作树，兄弟目录 tc-agent-runtime 仅允许只读核对 platform/contracts，禁止查看其他工作树。references 只读不运行不复制。只用合成数据，不访问凭据或外网，不改基线或放宽规则，不写服务，不派发、不提交、不推送。依赖已安装。先验证失败再实现，跑定向测试、pnpm check 和 pnpm verify，限时15分钟，报告改动、验证和真实缺口。
/tdd 用户已取消15分钟时限，继续原工单直至完整交付并验证最终工作树，其他要求不变。
```

## 前期评审复核 · 2026-12-24

Optisensus 945d6d7 与中台 1fc4e7be。sunwentong MacBook 的 agy Gemini Helium XHigh 提出的第 3、4 项已复现。修复前，同值时间 150.0 和 150 误报差异，烧录号不符仍显示已确认，非法 200、401 回执会指向自动查单。修复后，同值不告警，烧录号冲突为 mismatch，非法组合拒绝，合法 503 保持查原单。

第 9～11、14、15 项补充帧表和 CSV 一致性、回执与缺口检查、命令行参数、工作目录及契约回归。两版契约比对通过，双仓离线核验 46/46。仅覆盖基线，播放器和真实取帧另验。
