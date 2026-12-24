# MP-006 语音处理 · 文件转写与时间轴协议 0.1.0

中台提供音轨标准化、文件转写编排、原词/标点/逐词位置/时间轴与 OpenCC 繁简对照。本契约固定 `openapi.json` 摘要，消费端镜像与本目录逐字节一致。

## 边界

- 业务模块只通过 `/v1/speech/transcriptions` 提交来源读取授权、标准化参数与模型用途/配置键/参数；来源先经 `media.audio-extract` 统一为标准 WAV，再经 `/v1/models/*` 统一模型网关调用配置的文件转写适配器。
- 供应商、模型 ID、端点与参数来自模型配置；本地/测试只用回环地址与合成音频，不写死真实供应商地址、模型 ID 或密钥。
- 提交按调用作用域和幂等键去重：同键同请求重放当前任务，不重复调用模型；同键换参返回 `409 SPEECH_IDEMPOTENCY_CONFLICT`。
- 时间轴逐句保留原文，重复台词在不同时间出现时整条保留，不按文本去重；逐词保留原词、标点、起止毫秒与置信度，并同时给出 OpenCC 兼容繁简转换文本与比较规范化文本。
- 缺少、部分缺少或非法词级时间不会编造位置：对应字段为 `null`，`timingGap=true`，并在顶层 `timingGaps` 标明原因；缺失逐词数组记为 `word_timestamps_missing`。
- 取消标准化阶段取消对应执行；取消转写阶段调用统一模型网关取消；终态或供应商不支持取消返回稳定错误码。不自动重试、不自动切换模型。

## 验证

- 中台行为测试：`pnpm --filter @tongchong/platform-api test`（临时 PostgreSQL、本机存储与模拟供应商、合成音频）。
- 两仓契约核对：Optisensus 工作树运行 `pnpm contract:compare /Users/tongchong/Desktop/worktrees/tc-agent-runtime/mp-006`.
