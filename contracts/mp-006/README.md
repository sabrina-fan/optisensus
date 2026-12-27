# MP-006 语音处理 · 文件转写、实时转写、时间轴、音频分析与语音合成协议 0.5.1

中台提供音轨标准化、文件转写编排、原词/标点/逐词位置/时间轴与 OpenCC 繁简对照，提供实时流式转写会话、WebSocket 分片上报与临时稿/终稿/回执/用量透传，单独提供人声区间、静音区间、语速与对齐证据，并提供统一语音合成、音频产物探测归档与字符计量。本契约固定 `openapi.json` 摘要，消费端镜像与本目录逐字节一致。

## 边界

- 文件转写、分析、合成按号查询至少需要 `speech.read`。只读调用可关联已受理结果，不能新购模型调用、发起分析或新增音频资产。只有同时持有 `speech.read` 和 `speech.execute` 的原发起人可在刷新未完成任务时推进处理。业务服务先查原单，复核当前工作空间角色、工作台授权、项目和预留后，按需签发双权限。查单、重放与用量读取不附加执行权限。

- 语音分析和合成也支持丢号后只读查单。使用 `speech.read`，分别调用 `POST /v1/speech/analyses/lookup` 和 `POST /v1/speech/syntheses/lookup`。分析请求保留原参数和素材身份，省去临时下载地址与有效期，兼容旧完整授权。合成沿用原完整请求。仅原主体可读取，成功返回 200 及已有详情，查无或主体不匹配返回 404，同主体同键换参返回 409。查询不会推进处理、重发、签发新授权或新增计费。

- 已受理但丢失转写单号时，原发起人可用 `speech.read` 调用 `POST /v1/speech/transcriptions/lookup`。沿用原幂等键和模型参数。查单时 `source.readGrant` 只传 `objectVersion`、`sha256` 和 `byteSize`，无需签发下载链接。兼容旧完整请求，单独缺少地址或有效期均拒绝。仅查询已保存的原单，无受理、补交、推进或新计费。主体或范围不匹配与查无原单均返回 404，同一主体同键换参返回 409。查询能力由两仓文件摘要共同锁定。

- 文件转写只通过 `/v1/speech/transcriptions` 提交来源读取授权、标准化参数与模型用途/配置键/参数；来源先经 `media.audio-extract` 统一为标准 WAV，再经 `/v1/models/*` 统一模型网关调用配置的文件转写适配器。
- 实时转写只通过 `/v1/speech/realtime-transcriptions` 创建/读取/取消会话，并通过 `GET /v1/speech/realtime-transcriptions/{transcriptionId}/stream`（HTTP Upgrade: websocket）建立受 EdDSA 服务 JWT 保护的流式连接；创建、取消与流连接需 `speech.execute`，查询需 `speech.read`，跨作用域统一返回 `404 SPEECH_NOT_FOUND` 不泄露存在性。同一作用域内查询、取消、流连接及幂等重放均校验 `actorId` 与会话属主一致，不匹配返回 `403 FORBIDDEN`；读取接口只读且无副作用。
- 实时转写不直接调用供应商：创建时仅经统一模型网关准备 `speech.realtime-transcribe` 调用（`prepareRealtimeInvocation`，固定受理时配置版本、模型、参数与加密凭据），WebSocket 首连/宽限期重连再经 `openRealtimeInvocation` 连接上游适配器（`volcengine-agent-plan` 等）；供应商地址、模型、资源 ID、密钥与参数只来自模型配置与加密凭据，业务代码不写死。缺少能力/配置不支持返回 `422 MODEL_REALTIME_UNSUPPORTED`，配置/参数非法返回 `400 MODEL_CONFIG_INVALID`。
- 实时音频参数仅允许 `format` 为 `mp3`/`pcm_s16le`、`sampleRate` 8000–96000 整数、`channels` 1 或 2；客户端 WebSocket 文本帧严格为 `audio`（六键 `type/sequence/segmentKey/startMs/durationMs/data`，base64 解码 1 字节–1 MiB，`startMs` 与上一分片 `endMs` 连续且序列严格递增）、`end` 或 `cancel`，不接受二进制帧（关闭 1003）。单会话硬上限 10000 个分片且累计音频 256 MiB（可由服务构造参数覆盖以便测试），超限返回 `error.code=SPEECH_REALTIME_LIMIT_EXCEEDED` 且不落库、不转发上游。自实现 WebSocket 校验入站 masking 方向与协议头，出站缓冲超过高水位时拒绝写入并关闭慢客户端（1011 `backpressure`）。
- 中台透传上游临时稿 `partial`、替换稿 `replace`、终稿 `final`（逐段携带 `index/segmentKey/text/sequence/startMs/endMs/receivedAt`）、结束回执 `receipt`（`finalPackage/providerCode/providerLogId/providerRequestId/receivedAt`）、用量 `usage` 与序列/时间戳；顶层 `text` 仅由已收终稿拼接，`partial` 不进入终稿/最终 `text`，缺失时间戳保持 `null`，不编造内容。
- 文件转写、分析、合成、实时转写及实时 `receipt` 事件都返回关联模型调用的 `usageId`。关联尚未建立时允许显式 `null`。MP-010 统一记录实耗与回执，语音模块不重复入账。
- 重复分片幂等：同序列且同片段键、起止/时长/字节/摘要一致的重复发送返回 `ack(replayed=true)`，不重复转发上游、不重复入稿；同序列或同片段键但内容不同报 `SPEECH_REALTIME_CHUNK_CONFLICT` 并以 1008 关闭；序列回退或 `startMs` 不衔接报 `SPEECH_REALTIME_CHUNK_INVALID`。终稿按序列+文本+起止时间去重，相同片段不会在稿件出现两次。
- 断流必须明确未确认音频区间：上游运行期断流/错误记为 `interrupted`（`MODEL_STREAM_INTERRUPTED`），上游握手 4xx 或显式拒绝/错误包记为 `failed`（`MODEL_PROVIDER_REJECTED`），上游握手 5xx/超时/不可达等结果不明记为 `interrupted`（`MODEL_PROVIDER_UNAVAILABLE`，`retryable=true`，关闭 1011 `provider_disconnected`），对应模型网关调用记录分别落库 `interrupted`/`failed`/`unknown`（`UPSTREAM_RESULT_UNKNOWN`，`retryable=true`）；均保留已收终稿与用量并在 `unconfirmedRanges` 给出 `startMs/endMs/firstSequence/lastSequence/reason`（`upstream_disconnected`/`upstream_failed`/`reconnect_timeout`/`upstream_interrupted` 等）且不编造缺失音频文字。终稿仅按时间戳与分片区间重叠标记已覆盖；无时间戳或未覆盖到的分片保留在 `unconfirmedRanges`（未指定原因时为 `unconfirmed`），`complete=true` 不会无条件清空未确认区间。客户端断线先记为 `disconnected`（`client_disconnected`），宽限期内（默认 5000ms）重连幂等恢复 `streaming`/`ending` 并重发 `ready`，重复分片按幂等确认；宽限期超时报 `reconnect_timeout` 并落库 `interrupted`。终态重连发送 `snapshot` 后以 1000 `terminal` 关闭。
- 正常结束由客户端 `end` 发起：发送 `ending`、透传上游结束包并等待终稿/结束回执，成功后发送 `final`、可选 `receipt`、聚合 `end` 并以 1000 `complete` 关闭；空终稿（如上游 45000002）不进入 `finals`，落库 `status=succeeded`、`text=""`、`finals=[]`，不编造文字；缺少时间戳的终稿保持 `null` 且不据此标记覆盖。
- 取消经 `POST /v1/speech/realtime-transcriptions/{transcriptionId}/cancel`（空对象 `{}`）或 WebSocket `cancel` 帧发起：向上游取消并落库 `cancelled`、`cancelRequested=true` 与 `reason=cancelled` 的未确认区间；已取消重放幂等返回 200，终态返回 `409 SPEECH_NOT_CANCELLABLE`。
- 文件转写、语音分析、语音合成与实时转写请求接受 `0.5.1`、`0.5.0` 和 `0.4.0`。仅锁版合成返回 `0.5.1`。未锁版订单及其他操作仍回 `0.5.0` 旧结构，含按号查询。超出范围的请求及旧版本夹带锁定字段均返回 `400 INVALID_REQUEST`。
- 仅 `0.5.1` 合成和同请求 lookup 可选 `model.expectedModel`，例如 `{"modelId":"tts-local","configVersion":1}`。严格沿用 MP-005 的型号与正安全整数版本。约束参与合成摘要，同键增删或更换约束返回 `409 SPEECH_IDEMPOTENCY_CONFLICT`。省略时旧摘要不变。
- 锁版订单始终返回相同的 `synthesis.expectedModel`，包括失败、处理中、查单、重放与按号读取。它只证明订单的执行约束，实际调用号仍以 `modelInvocationId` 为准。MP-005 拒绝提交时的换版，返回调用与锁不符也按 `MODEL_CONFIG_CHANGED` 终止，不归档、不自动换模。
- 只有锁版合成原单在模型受理前因换版被拒，才可凭该终态退还原预留。提交或同键查回时核对身份、档案、锁版、参数、原文、音色、语速和字符数。要求已完成的 `failed`、`MODEL_CONFIG_CHANGED`、`retryable=false`，`modelInvocationId`、`usageId`、`audio`、`metering.providerCharacters` 全为 `null`。原预留已有受理或执行证据、并发尝试或待核记录时继续核账。按号读取或仅缺用量号均不能据此退费。
- 先升级生产方再启用锁版客户端。锁版客户端收到旧响应、缺失或不匹配约束应拒绝使用，保留原请求查单，禁止降级重发。旧服务不识别锁版记录，回退前需保留新版实例处理存量锁版订单。
- 实时转写活跃流的 WebSocket 运行态位于当前 API 进程并绑定会话 ID：多实例部署须按 `transcriptionId` 将 WebSocket 音频流连接路由到持有活跃会话的实例；读取接口只读、不会仅因本进程无活跃运行态而误将其他实例会话标记中断。会话查询、HTTP 取消与其他实例发起的模型中断通过数据库控制状态协同：取消或中断请求可落到任意实例，持有 WebSocket 运行态的实例会回读数据库终态、关闭上游连接，并向客户端发送 `cancelled` 或 `MODEL_STREAM_INTERRUPTED` 后关闭；终态后的查询与幂等取消不要求粘性路由。API 收到 SIGTERM/SIGINT 优雅停机时先把活跃会话与对应模型调用落库 `interrupted`（`MODEL_STREAM_INTERRUPTED`，未确认区间 `reason=upstream_interrupted`），终止上游连接并以 `1001 shutdown` 关闭客户端，随后再关闭数据库。剩余加固项（不在本次变更内）：跨实例 `owner_instance_id`/`lease_expires_at` 租约、过期接管与崩溃实例对账；审计/读取不自动改写状态；`chunksJson` 仍为单行 JSON 整列 CAS 写入，当前以 10000 分片/256 MiB 硬上限防护，超大长会话后续迁移为分片子表/连续游标；WebSocket 握手在每会话串行锁内等待上游（受 `connectTimeoutMs` 限制），同会话并发 HTTP 取消可能等待握手完成，后续将握手移出会话锁；客户端慢消费触发背压关闭后按客户端断线/宽限期语义处理。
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
- 取消标准化阶段取消对应执行；取消分析阶段调用统一模型网关取消；实时转写按上述幂等/终态语义取消；终态或供应商不支持取消返回稳定错误码。不自动重试、不自动切换模型。

## 验证

- 中台行为测试：`pnpm --filter @tongchong/platform-api test`（临时 PostgreSQL、本机存储与模拟供应商/本机 WebSocket 模拟器、合成音频）。
- 两仓契约核对：Optisensus 工作树运行 `pnpm contract:compare /Users/tongchong/Desktop/worktrees/tc-agent-runtime/mp-006-r/platform`.
