# 实时 ASR 断点核对与单次真实验收（-002）

## 结论

- 原 -001 断点已确认是**验收客户端等待器缺陷**：服务端已返回符合合同的 `ready/streaming`，客户端把 `{index,event}` 包装对象当作事件，未进入 PCM 发送分支并以 `client_done` 关闭。不是已确认的平台缺陷。
- 修复后的离线红绿对照通过，输出 `REALTIME_002_OFFLINE_SELF_CHECK_OK`。同一尝试日志下第二次调用在请求前被 `POST_ALREADY_ATTEMPTED` 拒绝，回调只执行 1 次。
- 随后使用全新固定键 `qa-ai-real-20261227-realtime-002` 只 POST 一次：HTTP 201、WebSocket 101，发送 105,984 字节 / 5 个 PCM 分片，5 个 ack 全部 `replayed=false`，发送 end 后收到 `succeeded`。
- **真实流式验收成功**，最终文本为「这是一次合成语音测试。」。

## 最终与用量

- transcriptionId：`srt_4a963b5f-994b-4fe0-b2e3-2bec6859af11`
- modelInvocationId：`05d80b2d-178a-4834-b44e-8f1cc5364e53`
- status：`succeeded`；database chunkCount=5、lastSequence=5、lastEndMs=2208
- receipt：`{"finalPackage":true,"providerCode":null,"providerLogId":null,"providerRequestId":null,"receivedAt":"2026-12-27T22:24:31.495Z"}`
- finals：`[{"index":0,"segmentKey":"seg-4","text":"这是一次合成语音测试。","sequence":2,"startMs":null,"endMs":2202,"receivedAt":"2026-12-27T22:24:31.495Z"}]`
- unconfirmedRanges：`[{"startMs":0,"endMs":2208,"firstSequence":1,"lastSequence":5,"reason":"unconfirmed"}]`。供应商终稿缺少 `startMs`，平台按合同保留 null，因此仍将 `[0,2208]` 标为未确认区间。
- usageId：`usage_88e3d004-e3a5-4e85-8e37-ea304cecfd93`
- 供应商 usage：`null`；`usage_records`：state=`unknown`、quantity=`0`；`provider_fee_micros`：source=`unknown`、quantity=`null`。
- **供应商费用未知，不能推断为零。**`usage_receipts.outcome=succeeded` 是完成回执，不是费用结算。
- 模型调用 `streamJson` 为 `{"complete":true,"chunkCount":2}`，其中 chunkCount=2 是上游输出事件数，不是 5 个音频分片。

## 无自动重投核对

- 预检：新键在会话表中不存在；尝试日志不存在。
- 单次 POST 后在 `realtime-002.post-attempt.json` 落盘；不存在循环、第二次 POST 或自动重连。
- 数据库：新固定键对应 1 个会话、1 条模型调用；namespace 中 -001 与 -002 各 1 条；新 trace 前缀仅 1 条调用。
- 全程没有复用 -001 幂等键，也没有在结果不明时自动重投。

## 证据

- `/private/tmp/qa-ai-real-20261227/realtime-002.SUMMARY.md`
- `/private/tmp/qa-ai-real-20261227/realtime-002.summary.json`
- `/private/tmp/qa-ai-real-20261227/realtime-002.result.json`
- `/private/tmp/qa-ai-real-20261227/realtime-002.db-after.json`
- `/private/tmp/qa-ai-real-20261227/realtime-002.namespace-before.json`
- `/private/tmp/qa-ai-real-20261227/realtime-002.namespace-after.json`
- `/private/tmp/qa-ai-real-20261227/realtime-002.post-attempt.json`
- `/private/tmp/qa-ai-real-20261227/realtime-002.selfcheck.log`
- `/private/tmp/qa-ai-real-20261227/realtime-002-lib.mjs`
- `/private/tmp/qa-ai-real-20261227/realtime-002-selfcheck.mjs`
- `/private/tmp/qa-ai-real-20261227/run-realtime-002.mjs`
