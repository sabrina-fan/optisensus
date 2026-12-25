# MP-006 语音处理 · 文件转写、时间轴、音频分析与语音合成协议 0.3.0

中台提供音轨标准化、文件转写编排、原词/标点/逐词位置/时间轴与 OpenCC 繁简对照，单独提供人声区间、静音区间、语速与对齐证据，并提供统一语音合成、音频产物探测归档与字符计量。本契约固定 `openapi.json` 摘要，消费端镜像与本目录逐字节一致。

## 边界

- 文件转写只通过 `/v1/speech/transcriptions` 提交来源读取授权、标准化参数与模型用途/配置键/参数；来源先经 `media.audio-extract` 统一为标准 WAV，再经 `/v1/models/*` 统一模型网关调用配置的文件转写适配器。
- 音频分析只通过 `/v1/speech/analyses` 提交同类来源授权与可选 `analysis.silence` / `analysis.voice` 参数；标准化后先由本地媒体引擎做 FFmpeg 静音检测与能量 VAD，再经统一模型网关调用配置的音频分析适配器获取云模型人声区间与逐词时间。
- 语音合成通过 `/v1/speech/syntheses` 提交文本、音色、语速与模型配置引用，只允许模型档案 `parameters.voice` 枚举中已授权音色；未授权或供应商拒绝时明确返回 `SPEECH_VOICE_UNAVAILABLE` 且不替换为系统语音，不重试换音色。
- 合成结果经 MP-003 媒体探测核对时长/采样率/声道/编码，归档到对象存储版本，响应仅暴露归档版本、摘要与计量（`characters` 与供应商 `providerCharacters`），不泄露供应商音频地址或凭据。
- 供应商、模型 ID、端点与参数来自模型配置；本地/测试只用回环地址与合成音频，不写死真实供应商地址、模型 ID 或密钥。
- 提交按调用作用域和幂等键去重：同键同请求重放当前任务，不重复调用模型；同键换参返回 `409 SPEECH_IDEMPOTENCY_CONFLICT`。
- 时间轴逐句保留原文，重复台词在不同时间出现时整条保留，不按文本去重；逐词保留原词、标点、起止毫秒与置信度，并同时给出 OpenCC 兼容繁简转换文本与比较规范化文本。
- 缺少、部分缺少或非法词级时间不会编造位置：对应字段为 `null`，`timingGap=true`，并在顶层 `timingGaps` 标明原因；缺失逐词数组记为 `word_timestamps_missing`。
- 音频分析统一以毫秒表达时间，分别记录原始与标准化采样率/声道；静音阈值/最小时长与本地 VAD 参数可由调用方覆盖并回显，同一音频在不同参数下可得到不同静音区间。
- 语速仅在有有效人声、云端与本地人声证据一致、逐词时间完整且字符数/语速在可靠范围内时输出；否则 `speechRate.value=null`，`review.required=true` 并给出固定原因枚举，交人工复核。无有效人声不输出虚假语速。
- 合成文本长度限制 1–2000 按 Unicode 码点计数（如 emoji 计为一个码点），契约 `maxLength` 与两仓服务层、供应商适配层保持一致。
- 取消标准化阶段取消对应执行；取消分析阶段调用统一模型网关取消；终态或供应商不支持取消返回稳定错误码。不自动重试、不自动切换模型。

## 验证

- 中台行为测试：`pnpm --filter @tongchong/platform-api test`（临时 PostgreSQL、本机存储与模拟供应商、合成音频）。
- 两仓契约核对：Optisensus 工作树运行 `pnpm contract:compare /Users/tongchong/Desktop/worktrees/tc-agent-runtime/mp-006-t/platform`.
