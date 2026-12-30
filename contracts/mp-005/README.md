# MP-005 统一模型网关协议 0.8.0 与 0.9.0

原路径 `/v1/models/*` 保留 [0.8.0 契约](openapi.json)。选择 [0.9.0 契约](../mp-005-v0.9/openapi.json) 时使用 `/v1/models/v0.9/*`，同时在签名 JWT 中声明 `mp005Version="0.9.0"`。路径与声明必须一致，失败时禁止改用另一版本重发。普通调用可继续使用 0.8 请求体，三项新视频控制只接受 0.9 请求体。

中台提供统一模型调用入口、能力发现、配置存储、发布版本/回退、授权、限流、加密或模拟凭据元数据、调用记录与供应商适配。两版分别锁定 OpenAPI 摘要，消费端分别与中台逐字节比对。

能力查询可显式传 `includeGeneration=true`。仅配置了生成能力的已发布档案返回可选 `generation`，结构见 `GenerationConfig`。不传或 `false` 时响应保持原状。业务方按非空 `resolutions` 校验用户选择并发送 `input.generation.resolution`。空列表省略档位。不得根据模型名称、时长等其他字段猜测，拒绝时不换档重投。该查询不返回草稿、密钥、凭据别名或供应商私有选项。

## 文本用量明细

提交、流式完成、同键查单、详情与取消均可带 `X-MP005-Usage: token-detail-v1`。省略时返回原有字段。旧服务可忽略该头。缺少明细或缓存拆分时不推算缓存命中为零。

`usage.textDetails` 只包含用量与计价信息。输入由缓存命中和未命中组成，输出由思考和非思考组成，禁止将子项重复累计。响应完成时刻 `meteredAt` 使用 UTC，按北京时间确定费率时段。三项快照单价均为每百万 Token 的人民币元，按未命中输入、缓存命中和全部输出分别计价，整笔四舍五入至六位小数。参考费用 `calculatedFeeCny` 不能替代实扣。实扣和退款查询 MP-COST 原账单，缺失时待核。不保存或传输思考正文。

## MP-SCHEMA 对话模式

管理员在 `config.chatModes` 声明能力。仅支持带 `text.generate` 的百炼 Chat 档案，不能同时配置 `generation` 或 `providerOptions.imageResultOrigins`。七个字段必须齐全。依据和限制各为 1 至 500 个字符，不能全为空白或含控制字符，内容对目录读者可见，请勿填写凭据。以下仅为本机模拟样例。

```json
{
  "api": "chat.completions",
  "nativeTools": true,
  "strictJsonSchema": true,
  "jsonSchema": true,
  "promptJson": true,
  "evidence": "本机模拟供应商版本 1",
  "limitations": "工具仅同步，严格模式使用封闭对象"
}
```

档案和能力接口默认返回旧版 JSON 字段。管理或查询对话能力时发送 `Accept: application/vnd.mp005.chat+json, application/json`。新服务返回 `application/vnd.mp005.chat+json`，旧服务可继续返回普通 JSON。旧客户端编辑已有声明的草稿时，若遗漏声明，服务返回 409 MODEL_CONFIG_CHANGED，防止覆盖未读到的配置。管理端可用 SDK 的 `assertProfileChatModes(config)` 预检声明。

用 SDK 的 `client.listModelCapabilities('text.chat')` 或 `GET /v1/models/capabilities?purpose=text.chat` 读取已发布的 `profiles[].chatModes`。结合 `available`、`provider`、`modelId` 和 `configVersion` 判断，提交时可用 `expectedModel` 锁定版本。未返回声明时不能推定支持，旧档案沿用原有工具、普通 Schema、纯文本及 `json_object` 路径。老服务可能拒绝新字段，调用方须在首次提交前选定模式。

| 声明             | 请求输入                                                                 | 供应商出口                                             |
| ---------------- | ------------------------------------------------------------------------ | ------------------------------------------------------ |
| nativeTools      | 同步请求的 `tools` 或历史 `toolHistory="native"`                         | 本轮工具转为函数，历史不授予工具权限                   |
| strictJsonSchema | `responseFormat: {type:"json_schema", name:"note", strict:true, schema}` | 仅此模式发送 `response_format.json_schema.strict=true` |
| jsonSchema       | 同上，省略 strict 或置为 false                                           | 原样传递名称与结构，省略 strict                        |
| promptJson       | `responseFormat: {type:"prompt_json"}`                                   | 原提示词须要求 JSON 对象，不发送 response_format       |

工具与 responseFormat 互斥。Schema 名称默认 `response`。严格子集要求根为对象，每层对象只有 type、properties、required 和 additionalProperties，全部属性必填且禁止附加属性。数组只有 type 和 items。标量显式声明类型，可带同型无重复 enum。深度最多 16，最多 256 个节点。完整请求见 OpenAPI 的 strict、ordinary、promptJson、native 示例。

配置错误返回 400 MODEL_CONFIG_INVALID，非法请求返回 400 INVALID_REQUEST。缺少所需声明或模式不支持返回 422 MODEL_MODE_UNSUPPORTED，合法基础结构超出严格子集返回 422 MODEL_SCHEMA_UNSUPPORTED。均在建单前拒绝。配置换版返回 409 MODEL_CONFIG_CHANGED。同键同参回读原单，改变输入返回 409 MODEL_IDEMPOTENCY_CONFLICT。

严格与提示词 JSON 等完整结果校验通过才交付。流式需同时收到 stop 和 [DONE]。非法结果为 failed / MODEL_STRUCTURED_OUTPUT_INVALID，供应商截断为 failed / MODEL_PROVIDER_ERROR，断流为 interrupted / MODEL_STREAM_INTERRUPTED。失败时 output 为 null，保留已有用量和供应商编号，不自动重发或换模。

## 按报价锁定模型

自 0.7.0 起，普通及流式提交均可在请求顶层传入 `expectedModel`，同时指定 `modelId` 和正整数 `configVersion`。平台在受理新单的事务内复核档案、版本、授权及凭据。版本或模型不符返回 `409 MODEL_CONFIG_CHANGED`，不会占用用量或限流名额，也不会调用供应商。业务端提示重新核价。该条件不传给供应商，不改变原请求摘要。相同主体用原键和原始输入重放时仍返回原单，换参仍报冲突。

普通及流式提交在 0.6.0、0.7.0、0.8.0 和 0.9.0 均可在请求顶层传入 `expectedPriceVersion`。原样传递报价返回的 `priceVersion`，必须是非空字符串，首尾无空白（JavaScript `trim()` 后不变），不含 NUL，最长 128 个 UTF-16 码元。该字段独立于 `expectedModel`，0.6.0 仍不能传入 `expectedModel`。

报价版本参与幂等摘要。已受理请求按原键和原参数重放时返回原单。新单核价发现版本不符时返回 `409 PRICE_CHANGED`，不会派单，调用方需重新核价。

## AI MediaKit 异步工具

0.8.0 起的 `POST /v1/models/invocations` 支持 `input.mediaTool`。此时 `input` 只含这一项，`parameters` 必须为 `{}`。三个用途分别配置 `volcengine-mediakit` 档案，沿用 `profileKey`、`idempotencyKey` 与可选的 `expectedModel`。禁止混入流式标记、外部地址、凭据或供应商参数。SSE 入口只接受 `input.stream=true`，不接收这些工具。

| purpose            | mediaTool.kind          | 输入与成功结果                                                                                                                                                                                                                                                                                                  |
| ------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vision.depth`     | `video-depth`           | 授权工作视频按 30/1 fps 提交，中台接受 1 至 18000 帧，最长 600 秒，长短边分别不超过 2560 和 1440。业务工作帧仍限 1 至 5400 帧。单帧工作视频合法，多帧输入不得用单帧结果替代。中台核对 `durationMs = round(frameCount × 1000 / 30)`。返回 HEVC 相对灰度 MP4，灰度方向须另行校准。原 `input.depth` 仍用逐帧协议。 |
| `speech.vad`       | `detect-voice-activity` | 音视频均可。返回 `precisionMs=10` 和最多 5000 个原始区间，成功无人声时数组为空。中台检查 `0 ≤ startMs < endMs ≤ durationMs`，按起点非降序保留重叠，不做补边。                                                                                                                                                   |
| `audio.separation` | `separate-voice`        | 音视频均可，指定 `scene` 与 `outputFormat=wav`。`Audio`、`Music` 返回 `voice` 和 `background`。`Narrate`、`Drama`、`Game` 返回 `voice`、`music` 和 `sfx`。按角色取轨，每种恰好一条，各轨使用独立版本。                                                                                                          |

成功时 `invocation.output` 直接含 `kind`、原授权 `sample`、正整数毫秒 `durationMs` 及对应结果。中台按输入快照核对样片、场景与回执。视频和音轨只返回受控 `artifact` 版本、摘要、媒体类型和字节数。未成功时输出为 `null`。查单和取消沿用原调用，状态不明时按原键查询，不自动重提或换模。

分离和端点检测成功后，`invocation.usage.audioMs` 记录处理的音频毫秒数，对应 MP-010 的 `audio_ms`。供应商未返回费用时省略 `providerFeeMicros`，用量保持待核对。时长不可代替费用。

## 授权参考图

图文理解使用现有同步或流式模型入口。业务端先核对项目、素材与当前授权版本，按原顺序发送 `messages`。百炼档案需同时声明 `text.generate` 和 `vision.analyze`。系统和助手的正文仍为字符串。用户的图文正文按 `VisionUserContent` 发送文字和 `image_asset`，图片仅含 `sample.assetVersionId`、`digest`、`mediaType`。禁止直接传图片链接、内嵌图片和本机路径。

一次请求至多 8 张、共 8 MiB，支持 JPEG、PNG、WebP。文字按转义后的 JSON 文本合计至多 128 KiB，其他结构仍受原请求大小限制。中台按所属空间核对版本、类型、摘要和内容，在供应商适配器内生成图片参数。原图和临时链接不得进入日志或回执。查询与计量沿用原单，配置不匹配不向供应商发送请求。

## 长对话与标准工具历史

普通文本对话仍只接受 `system`、`user`、`assistant` 三类消息与字符串 `content`。请求需要携带扩展长对话时，增加 `historyRange={start,end}`，以零基左闭右开区间标出已保存的完整旧轮次；最多 4096 条消息。区间不得含 `system`，非空区间必须从 `user` 开始，并以 `assistant` 或已配对 `tool` 回执结束，`end` 指向当前 `user` 消息。

扩展模式允许 `assistant.toolCalls` 携带 1～32 个 `{id,name,arguments}`，以及紧随其后的 `tool` 消息携带 `{toolCallId,name,content}`；调用 ID 在同一助手消息内唯一，工具回执必须按顺序与调用 ID、名称一致。助手文本、工具回执、调用 ID/名称与参数按转义后的 JSON 文本合计至多 128 KiB，禁止 Data URL；大于普通额度的部分只计这些文本，其他请求结构仍受 32 KiB 输入与 64 KiB 请求体限制。中台统一转换为供应商所需的消息格式，不执行工具，也不改变原单的幂等、授权、计量或错误语义。

当前轮不声明工具时，若已保存的历史区间包含完整工具调用和回执，可显式传 `input.toolHistory="native"`。百炼适配器只在该区间保留工具名，并将纯工具调用的空正文映射为 `null`。不会在本轮声明工具或增加执行权限。不能同时传 `tools`。未指定时沿用旧格式。该选项属于请求输入，同键重放须保持一致。

百炼 Chat 的同步和流式请求按已发布档案转发 `temperature`、`top_p`、`max_tokens` 及 `reasoning_effort`。采样范围由所选模型的档案约束，输出上限为正安全整数。未声明或越界的调用参数在受理前拒绝。

百炼文本档案发布、回滚或使用旧档案发起新请求时，遇到 `maxTokens`、`topP`、`reasoningEffort`、`thinking_budget` 或 `thinkingBudget` 返回 400 `MODEL_CONFIG_INVALID`。前三项请改用对应的下划线字段。当前对话接口不映射思考预算，需移除该字段并重新核对档案。

## 边界

- 业务模块只通过中台 `/v1/models/*` 提交用途、配置键、幂等键与参数/输入，不直接调用供应商 SDK，不接触供应商密钥，也不在业务代码写死模型 ID 或供应商地址。
- 每次模型调用在创建时同事务建立 MP-010 统一用量记录，响应透出 `usageId`；终态写入供应商回执与实耗指标。供应商未返回费用时费用保持 `unknown`；4xx、405/501、取消或失败回执本身不等于供应商明确未计费，只有确认未触达供应商或供应商明确返回零费用时才可记为 `measured 0`，业务侧不得把未知费用自动释放或按 0 结算。
- 模型、供应商、参数模式、限流与端点来自配置，支持加密凭据（服务端 AES-256-GCM 解密，仅保存在中台）与本地模拟凭据（`mode: mock`）。
- 能力查询按租户共享目录（clientId/environment/tenantId）与用途过滤；调用、幂等键、输入输出、媒体、资产与用量仍按（clientId/environment/tenantId/ownerNamespace）隔离，只返回已发布配置的版本、模型、能力、参数模式、限流、授权与可用性；不返回凭据、密文、供应商端点或供应商私有选项。
- 发布 A→B 后新任务使用 B；回退生成新的不可变版本并只影响新任务。原任务查单与取消使用受理时固定版本中的模型、参数、凭据引用与 `providerRequestId`，不受后续发布、回退、停用或授权变更影响。
- 停用、授权撤销/过期、凭据撤销、非法参数、未发布、用途不符与限流会拒绝新任务并给出稳定错误码；同幂等键同请求重放原记录，不重复调用供应商；同键换参返回 `409 MODEL_IDEMPOTENCY_CONFLICT`。
- 上游显式拒绝/失败记为 `failed`；网络错误、超时或非法成功响应记为 `unknown` + `UPSTREAM_RESULT_UNKNOWN`，不自动重试、不自动切换模型、不重复计费。
- 流式调用走 `POST /v1/models/invocations/stream`（SSE：`chunk` / `completed` / `error`），请求 `input.stream=true`；实时分块累积并落库 `output.text`、`output.chunks`、`stream.complete`、`stream.chunkCount` 与用量。上游在 `completed` 前断流时记为 `interrupted` + `MODEL_STREAM_INTERRUPTED`，保留已收文本、分块、供应商标识与已返回用量，不自动重试或换模；非流式入口拒绝 `input.stream=true`，流式入口要求该标记。
- 旧版结构化结果支持 `input.responseFormat`（`json_object` 或 `json_schema` 的受限 JSON Schema 子集）；校验失败记为 `failed` + `MODEL_STRUCTURED_OUTPUT_INVALID`，保留原始文本与用量，不自动重试或换模。
- 工具参数支持 `input.tools`（最多 32 个声明，含参数 JSON Schema）；网关仅校验并规范化工具调用参数，不执行任何工具。未声明工具、参数不可解析或不符合 Schema 时记为 `failed` + `MODEL_TOOL_ARGUMENTS_INVALID`，输出清空可执行调用（`toolCalls: []`），不自动换模。
- OCR 支持 `input.ocr`（授权样片 `{assetVersionId,digest,mediaType}`、`frameTimeMs`、`minConfidence`）；输出逐行给出文字、归一化 `box:[x,y,w,h]`、`confidence`（供应商不返回时为 `null`）与画面时间。无字帧返回空 `lines` 不生成字幕；字段缺失/越界记为 `MODEL_OCR_OUTPUT_INVALID`，供应商提供置信度且任一行低于阈值记为 `MODEL_OCR_QUALITY_INSUFFICIENT`，`confidence=null` 时跳过阈值筛选且不伪造数值；所有阻断均不吐字幕、不自动换模。`ocr` 不与流式、结构化或工具模式组合。
- 深度支持 `input.depth`（授权视频样片 `{assetVersionId,digest,mediaType}` 且媒体类型为 `video/*`、`frameCount` 1..1000、`frameIntervalMs` 1..60000）；供应商返回的逐帧归一化相对深度 `0..1` 经校验映射为 `output {sample,frameCount,frameIntervalMs,frames:[{index,timeMs,width,height,depth:[...]}]}`，`sample` 固定回写输入版本标识、摘要与媒体类型，`frames` 按 `index` 连续且 `timeMs=index*frameIntervalMs`、尺寸一致且 `width*height<=65536`。以普通视频描述替代、帧数缺失/重复/错序/时间不符时记为 `failed` + `MODEL_DEPTH_FRAMES_INVALID`；帧字段、尺寸或深度值畸形记为 `failed` + `MODEL_DEPTH_OUTPUT_INVALID`，两种阻断均清空 `output` 且不吐描述、不自动换模，异步查单也按落库的深度输入快照复核。适配器需声明能力 `depth.frame-sequence` 才受理深度请求；`http`/`mock` 支持深度，`bailian` 不声明逐帧深度，深度请求以 `422 MODEL_DEPTH_UNSUPPORTED` 显式阻断且不转发。`depth` 不与流式、结构化、工具或 OCR 模式组合。
- 生成支持 `input.generation`（`kind` 为 `image`/`video`/`workflow`；`references` 最多 8 个且保持顺序，角色限定 `reference`/`first_frame`/`last_frame`/`video_reference`/`audio_reference`/`mask`，其中首尾帧与蒙版各至多 1 个；图片任务仅允许 `reference`/`mask` 且样片须为 `image/*`；视频与工作流任务的 `reference` 接受 `image/*`、`video/*` 或 `audio/*`，`first_frame`/`last_frame`/`mask` 仅接受 `image/*`，`video_reference` 仅接受 `video/*`，`audio_reference` 仅接受 `audio/*`；参考项可带 `realPerson` 与供应商授权素材引用 `assetUri`（`asset://...`），`realPerson=true` 时必须在 `assetUri` 提供授权素材，否则以 `422 MODEL_GENERATION_AUTHORIZATION_REQUIRED` 阻断；`aspectRatio` 形如 `16:9` 或 `adaptive`；`resolution` 显式指定档位（如 `480p`/`720p`/`1080p`）；`count` 1..10；`workflow` 为 `{key,version}`，仅在 `kind=workflow` 时提供且必须命中配置版本）。配置中的 `generation` 声明 `kinds`（必填）及 `aspectRatios`/`resolutions`/`maxCount`/`referenceRoles`/`maxReferences`/`workflows`（省略时规范化为空数组、空数组、1、空数组、0、空数组）。`resolutions` 非空时请求必须显式提供受支持的 `resolution`，缺失或不匹配均以 `422 MODEL_GENERATION_COMBINATION_UNSUPPORTED` 拒绝；`resolutions` 为空时请求不得携带 `resolution`；档位由调用方编排，网关不做静默替换。未声明配置、类型/比例/分辨率/数量超限、参考角色或媒体类型不符、重复单例角色、工作流缺失/未配置/版本不支持以 `422 MODEL_GENERATION_COMBINATION_UNSUPPORTED` 拒绝；适配器须声明对应 `generation.image`/`generation.video`/`generation.workflow` 能力，缺失时以 `422 MODEL_GENERATION_UNSUPPORTED` 拒绝且不转发（`bailian` 不声明生成能力）。成功输出固定为 `output {kind,artifacts:[{index,platformVersionId,digest,mediaType,byteSize,width,height,durationMs?}]}`，产物数量等于 `count`、`index` 从 0 连续、`platformVersionId` 不重复；`image` 仅 `image/*` 且无 `durationMs`，`video` 仅 `video/*` 且必须有 `durationMs`，`workflow` 允许 `image/*` 或 `video/*` 且 `durationMs` 可选；宽高与时长必须来自可验证的回执或实际产物，无法确定时按适配器约定显式失败或 `unknown`，不得伪造；不合规记为 `failed` + `MODEL_GENERATION_OUTPUT_INVALID`，清空 `output` 并保留用量，不自动换模。输入快照随调用落库，异步查单按快照复核输出。`generation` 不与流式、结构化、工具、OCR 或深度模式组合。
- 超时或结果不明时按原请求幂等键查询：`GET /v1/models/invocations/lookup?idempotencyKey=...` 仅查调用记录、不调用供应商也不重新提交；不存在返回 `404 MODEL_INVOCATION_NOT_FOUND`，非法键返回 `400 INVALID_REQUEST`。业务侧按原幂等键提交失败（网络/超时/5xx）时先查单，查到即沿用原记录，不可靠补交。
- 本地模拟供应商适配器 `mock` 支持同步与 `providerOptions.async=true` 异步任务；通用 `http` 与百炼 `bailian` 适配器只调用配置端点，`http://` 仅允许回环地址（`127.0.0.1`/`localhost`/`::1`），非回环须使用 `https://`。`bailian` 的 `providerOptions` 接受 `endpoint`、`timeoutMs`（100..300000）、`chatPath`（默认 `/chat/completions`）、`transcriptionPath`（默认 `/api/v1/services/aigc/multimodal-generation/generation`，与 `submitPath` 互斥）、`synthesisPath`（默认 `/api/v1/services/audio/tts/SpeechSynthesizer`）与 `ocrPath`（默认 `/api/v1/services/aigc/multimodal-generation/generation`）；各路径须以 `/` 开头且不得含空白、查询或片段。使用百炼 OpenAI 兼容基地址时，将 `endpoint` 设为站点根地址，并把兼容路径写入 `chatPath`（如 `/compatible-mode/v1/chat/completions`）。`bailian` 支持聊天、同步文件转写、TTS 与 OCR，不声明深度逐帧或生成输出，也不支持异步查单与取消；LLM 支持工具调用、`response_format`、用量与 SSE 分块，断流保留已收文本、分块与用量并标记 `interrupted`；TTS 按 Unicode 码点限制 2000 字符，`rate` 位于 `input`；文件转写和 OCR 通过受控媒体读取将授权版本转为 Data URI，不向供应商外发内部签名 URL，文件转写逐词校验时间并输出 `transcription.transcripts[].sentences`，OCR 解析 `rotate_rect` 为归一化坐标并允许 `confidence=null`。模型名、密钥与供应商地址均由配置提供。
- 火山 Seedance 视频直连适配器 `seedance` 声明 `generation.video`，仅处理 `kind=video`、`count` 缺省或 1、`resolution` 为 `480p`/`720p`/`1080p` 的请求。`parameters` 支持必填 `prompt`、`durationSec`（`-1` 或 4..30 整数）、可选 `watermark`（默认 false）、`generateAudio`、`draft`（默认 false）、`omniReferenceTaskType`（`auto`/`reference`/`edit`/`extend`）；未知参数或不支持的组合在调用供应商前显式失败（`MODEL_GENERATION_UNSUPPORTED`）。场景严格互斥：纯文本、纯首帧/首尾帧（仅 `first_frame`/`last_frame` 纯图片，`aspectRatio` 必须为 `adaptive`，且不得携带 `omniReferenceTaskType`）、全能参考（`reference`/`video_reference`/`audio_reference`，分别映射 `reference_image`/`reference_video`/`reference_audio`，不得混入首尾帧）；混合场景、仅尾帧、固定比例首尾帧与未知字段均在触达供应商前失败。全能参考中 `edit` 必须含 `video_reference`、`aspectRatio=adaptive` 且 `durationSec=-1`；`extend` 必须含 `video_reference` 且 `aspectRatio=adaptive`；`auto`/`reference` 无额外强制。`draft=true` 仅允许 `480p`（是否支持草稿由档案配置与供应商决定，适配器不写死模型名）。参考素材地址按顺序解析：已授权的 `assetUri` 优先，其次兼容旧档案的 `mediaUrlTemplate`，否则通过平台受控存储签发短时读取 URL（`purpose=transfer`，绑定当前请求 `baseUrl` 与调用 scope/actor），三者皆不可用时显式失败；固定模板与动态签发结果均须通过严格 URL 校验（http/https，回环外仅 https，不得含 userinfo/片段），动态授权失败或跨作用域拒绝时不调用供应商。签名 URL、授权签名与完整参考 URL 不写入数据库输入快照、日志、错误信息、证据或响应，日志中授权路径脱敏。`providerOptions` 仅接受 `endpoint`、`timeoutMs`（100..30000，默认 5000）、`downloadTimeoutMs`（100..60000，默认 15000）、`submitPath`（默认 `/api/v3/contents/generations/tasks`）、`taskPath`（默认 `/api/v3/contents/generations/tasks/{taskId}`，须含 `{taskId}`）、`cancelPath`（可选，须含 `{taskId}`）、`cancelMethod`（`DELETE`/`POST`，配置取消路径时默认 `DELETE`）、`mediaUrlTemplate`（可选，须含 `{assetVersionId}`，用于兼容旧档案或测试）、`maxVideoBytes`（1024..1000000000，默认 134217728）；`endpoint` 非回环必须 `https://`，`http://` 仅允许回环地址。参考项按顺序写入方舟 `content`（文本提示 + `image_url`/`video_url`/`audio_url` 与角色映射），`realPerson=true` 的参考使用 `assetUri`，缺少 `assetUri` 时已由网关 422 阻断；提交序列化请求 `model`/`content`/`ratio`/`resolution`/`duration`/`watermark`/可选 `generate_audio`/`draft`/`omni_reference_task_type` 到创建任务路径（序列化请求体上限 64 MiB），查单读取 `id`/`status`/`content.video_url`/`usage`/`duration`，状态映射 `queued`/`pending`→pending、`running`/`processing`→running、`succeeded`/`success`/`completed`→succeeded、`failed`/`fail`/`expired`→failed、`cancelled`/`canceled`→cancelled。成功回执在超时与字节上限内下载 `content.video_url`（https 或回环 http），将视频写入平台存储版本并输出 `{kind:"video",artifacts:[{index:0,platformVersionId,digest,mediaType,byteSize,width,height,durationMs}]}`；宽高优先从实际 MP4 轨道头（`tkhd`）解析，固定比例无法解析时按官方输出规格回退（480p 16:9 为 854x480、9:16 为 480x854；720p 16:9 为 1280x720、9:16 为 720x1280；1080p 16:9 为 1920x1080、9:16 为 1080x1920），`adaptive` 无法解析实际尺寸时记 `unknown` 且不伪造；`duration=-1` 时使用回执 `duration`（1..3600 秒整数，缺失或非法记 `unknown`），其他时长 `durationMs=durationSec*1000`；`usage` 接受 snake_case/camelCase 的 token 与 `provider_fee_micros`/`providerFeeMicros` 费用。`return_last_frame` 不在当前 MP-005 输出契约内（产物固定为单个视频 artifact，额外尾帧图片需跨仓契约变更），传入该参数在触达供应商前以 `MODEL_GENERATION_UNSUPPORTED` 显式拒绝，尾帧场景继续使用现有 MP-003 尾帧生成路径。未配置 `cancelPath` 或供应商取消返回 405/501 时取消能力显式为 `409 MODEL_CANCEL_UNSUPPORTED`；取消、查单与输出复核均按受理时固定配置版本与凭据执行。网络错误、超时、5xx、非法成功回执或回片下载/入库失败记为 `unknown` + `UPSTREAM_RESULT_UNKNOWN`，不自动重试、不换模、不重复付费，调用方可按原幂等键查单确认。

- 契约版本兼容窗口：原路径响应为 0.8.0，接受 0.8.0、0.7.0 和 0.6.0 请求。新路径响应为 0.9.0，请求接受 `0.9.0`、`0.8.0`、`0.7.0` 和 `0.6.0`。新增实时调用能力字段不通过普通调用入口开放，只能经受控实时能力接口使用。
- 实时流式转写能力 `speech.realtime-transcribe`：统一模型网关提供 `prepareRealtimeInvocation`（按用途/配置键/幂等键/输入准备调用，固定配置版本、模型、参数与解密凭据引用并建 pending 记录；同键同请求重放，同键换参 `409 MODEL_IDEMPOTENCY_CONFLICT`）、`openRealtimeInvocation`（校验 inputDigest 与 pending 状态，经适配器 `openRealtime` 建立上游实时连接并转 running，返回 `sendAudio`/`finish`/`cancel`/`interrupt`/`close` 句柄）、`cancelRealtimeInvocation`（cancelled 并保留已收 output/usage）与 `interruptRealtimeInvocation`（interrupted + `MODEL_STREAM_INTERRUPTED`，保留已收结果）。实时调用状态经进程内串行队列与数据库条件更新（pending/running→终态 CAS）持久化，并发终稿、取消、中断与失败不会互相覆盖；取消/中断/事件/失败路径先等待状态落库再返回或抛错，握手在途取消立即落库 `cancelled`，上游连接完成后若已终态则立即关闭连接并以 `409 MODEL_INVOCATION_NOT_ACTIVE` 拒绝返回可用句柄。输入固定为 `input.realtime.audio {format:"mp3"|"pcm_s16le",sampleRate:8000..96000,channels:1|2}`，不与 SSE 流式/结构化/工具/OCR/深度/生成模式组合，普通 `/v1/models/invocations` 与 `/stream` 入口显式拒绝 `input.realtime`（`400 INVALID_REQUEST`）；调用记录 output 固定为 `{text,finals:[{sequence,text,startMs,endMs}],partial:{sequence,text,startMs,endMs}|null}`（text 优先拼接终稿，否则回退临时稿；缺失时间保持 null，不编造内容；空终稿不进入 finals，晚到/重复终稿按序列+文本+时间戳共享去重键只记录一次），`stream {complete,chunkCount}`，`usage` 透传 token 与 `providerFeeMicros`；providerRequestId 优先取终稿回执 `providerRequestId`；终稿仅在状态落库成功后视为 complete，事件处理异常主动失败并关闭上游。配置或适配器未声明 `speech.realtime-transcribe`（或适配器无 `openRealtime`）返回 `422 MODEL_REALTIME_UNSUPPORTED`；凭据缺失/撤销、授权失效、停用、限流、未发布分别沿用统一网关错误码。上游握手 4xx 记为 `failed` + `MODEL_PROVIDER_REJECTED`；运行期错误包/断流或中断记为 `interrupted` + `MODEL_STREAM_INTERRUPTED` 并保留已收部分；连接超时/不可达/握手 5xx 等结果不明记为 `unknown` + `UPSTREAM_RESULT_UNKNOWN`（`retryable=true`）并返回 `502 MODEL_PROVIDER_UNAVAILABLE`（`retryable=true`）；均不自动重试、换模或重复计费。
- 火山引擎 Agent Plan 实时 ASR 适配器 `volcengine-agent-plan` 声明并通过 `openRealtime` 实现 `speech.realtime-transcribe`（`invoke`/`lookup`/`cancel` 明确 unsupported）；`providerOptions` 仅接受 `endpoint`（必填，ws/wss，禁止嵌入用户名/密码/查询/片段；`ws://` 仅允许回环地址，非回环须 `wss://`）、`realtimePath`（可选，以 `/` 开头、≤512 字节、不含空白/查询/片段，省略且 endpoint 路径为根或为空时使用 `/api/v3/plan/sauc/bigmodel_async`）、`resourceId`（必填，`^[A-Za-z0-9._:-]{1,128}$`）与 `connectTimeoutMs`/`timeoutMs`（二者互为别名、不可同时提供，100..300000 整数，默认 8000）；未知选项或非法值返回 `400 MODEL_CONFIG_INVALID`。连接仅从配置读取 endpoint/resourceId 与加密凭据解密 secret（`mode: mock` 亦同），请求头携带 `X-Api-Key`（凭据 secret）、`X-Api-Resource-Id`、`X-Api-Request-Id`（invocationId）与 `X-Api-Sequence: -1`，不写死供应商地址、模型 ID、资源 ID 或密钥。协议为二进制 WebSocket：4 字节协议头 `[(version<<4)|headerWords, (msgType<<4)|flags, (serialization<<4)|compression, 0]`（仅接受 version=1；按 flags 序列位 0x1/0x4 解析序列号，无序列末包 flags=0x2 不读取序列；gzip 解压输出上限 4 MiB，超限或畸形包按 ambiguous 失败）；客户端首包 full request（msgType 1，正序列 1，gzip JSON）按 profile `modelId` 与输入音频写 `user.uid`、`audio {format:"mp3"|"pcm",codec:"raw",rate,bits:16,channel}` 与 `request {model_name,enable_nonstream:true,enable_itn:true,enable_punc:true,enable_ddc:false,show_utterances:true,result_type:"full",end_window_size:800}`；随后每个音频分片发 audio only 包（msgType 2，正序列 2 起递增，gzip 原始字节），`finish` 发空负载结束包（flags 3，负序列），取消/关闭关闭上游连接。解析服务端二进制包（full server response msgType 9 与 error msgType 0xf），逐包提取 `result.text`/`utterances[].text`/`payload.text`、时间 `start_time/end_time/startTime/begin_time/endTime`（缺失保持 null）、序列、用量（snake_case/camelCase 的 token 与 `provider_fee_micros`/`providerFeeMicros`）、回执 `request_id`/`log_id`/`code`；仅末包或显式 final/is_final 判终稿（中间 utterance definite 不提前结案），空音频错误码 45000002 映射空终稿 `{type:"final",text:"",complete:true}` 不编造文字；错误判定统一先排除 45000002，再按非零 packet.code、显式 error/error_message/errorMessage 或非零 providerCode 判错，保留正常 `message:"OK"`；非法/不可解析包或非二进制帧按 ambiguous 失败中断，其他供应商错误包/握手 4xx 按 rejected 失败（`MODEL_PROVIDER_REJECTED`）。适配器不直接触达业务 API，断流/重连/未确认区间编排由 MP-006 实时转写服务按网关恢复语义处理。

## 验证

- 中台行为测试：`pnpm --filter @tongchong/platform-api test`（真实临时 PostgreSQL、本机模拟供应商 HTTP/WebSocket 服务与合成数据）。
- 两仓契约核对：Optisensus 工作树运行 `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`。

- **MP-005-C 共享目录与作用域白名单**：`model_credentials`、`model_profiles` 与 `model_profile_versions` 按 `(clientId, environment, tenantId)` 共享且同一租户不复制凭据；限流窗口按共享档案计数。服务 JWT 强制校验 `allowedScopes` 白名单，业务身份在配置解析期即禁止声明 `model.admin`（省略白名单也不会回落获得），运行期即使伪造携带 `model.admin` 的令牌也返回 401；共享目录管理接口仅接受具备独立 `clientId`、独立 Ed25519 密钥和 `model.admin` scope 的平台管理员身份（`identityType=platform-admin`，目录归属由管理员 grant 的 `catalogClientId` 绑定，可选请求头 `X-Catalog-Client-Id` 不匹配返回 403）；媒体 Worker 与存储清理身份同样使用独立 `clientId`、独立公钥和显式最小 scope，禁止跨类复用。带时间戳迁移 `20261225060000_shared_model_catalog` 在变更索引前显式检查冲突并阻断，禁止静默合并或改写历史。

## 视频控制（0.9.0）

仅已授权档案和适配器共同支持时发布 `generation.videoControls`。旧档案默认关闭。下列三项在 `input.generation` 中互斥，要求 `kind=video`、单产物和 `expectedModel`。调用视图的 `generation` 回读结构化输入。

- `sourceDraft` 用原调用的 `invocationId` 和产物 `platformVersionId`，仅允许 1080p、空参数、无参考。服务端按原单、身份、渠道和版本核验成功草稿及 `output.draftPromotion` 的 UTC 到期时间与许可。禁止以供应商任务号提交。
- `shots` 按数组顺序使用提示词和整数秒数。逐镜和总时长须符合档案，合计等于 `parameters.durationSec`。
- `elements` 按角色和媒体类别绑定已授权样本。普通参考决定模式，无普通参考为 text2video。元素与普通参考合计受档案上限约束，读取时核验媒体类型和摘要。

[合成样例](../mp-005-v0.9/video-controls.fixtures.json) 中的 video-test 仅用于隔离测试，不代表真实渠道能力。
