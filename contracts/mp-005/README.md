# MP-005 统一模型网关协议 0.4.0

中台提供统一模型调用入口、能力发现、配置存储、发布版本/回退、授权、限流、加密或模拟凭据元数据、调用记录与供应商适配。本契约固定 `openapi.json` 摘要，消费端镜像与本目录逐字节一致。

## 边界

- 业务模块只通过中台 `/v1/models/*` 提交用途、配置键、幂等键与参数/输入，不直接调用供应商 SDK，不接触供应商密钥，也不在业务代码写死模型 ID 或供应商地址。
- 模型、供应商、参数模式、限流与端点来自配置，支持加密凭据（服务端 AES-256-GCM 解密，仅保存在中台）与本地模拟凭据（`mode: mock`）。
- 能力查询按调用作用域（clientId/environment/tenantId/ownerNamespace）与用途过滤，只返回已发布配置的版本、模型、能力、参数模式、限流、授权与可用性；不返回凭据、密文、供应商端点或供应商私有选项。
- 发布 A→B 后新任务使用 B；回退生成新的不可变版本并只影响新任务。原任务查单与取消使用受理时固定版本中的模型、参数、凭据引用与 `providerRequestId`，不受后续发布、回退、停用或授权变更影响。
- 停用、授权撤销/过期、凭据撤销、非法参数、未发布、用途不符与限流会拒绝新任务并给出稳定错误码；同幂等键同请求重放原记录，不重复调用供应商；同键换参返回 `409 MODEL_IDEMPOTENCY_CONFLICT`。
- 上游显式拒绝/失败记为 `failed`；网络错误、超时或非法成功响应记为 `unknown` + `UPSTREAM_RESULT_UNKNOWN`，不自动重试、不自动切换模型、不重复计费。
- 流式调用走 `POST /v1/models/invocations/stream`（SSE：`chunk` / `completed` / `error`），请求 `input.stream=true`；实时分块累积并落库 `output.text`、`output.chunks`、`stream.complete`、`stream.chunkCount` 与用量。上游在 `completed` 前断流时记为 `interrupted` + `MODEL_STREAM_INTERRUPTED`，保留已收文本、分块、供应商标识与已返回用量，不自动重试或换模；非流式入口拒绝 `input.stream=true`，流式入口要求该标记。
- 结构化结果支持 `input.responseFormat`（`json_object` 或 `json_schema` 的受限 JSON Schema 子集）；校验失败记为 `failed` + `MODEL_STRUCTURED_OUTPUT_INVALID`，保留原始文本与用量，不自动重试或换模。
- 工具参数支持 `input.tools`（最多 32 个声明，含参数 JSON Schema）；网关仅校验并规范化工具调用参数，不执行任何工具。未声明工具、参数不可解析或不符合 Schema 时记为 `failed` + `MODEL_TOOL_ARGUMENTS_INVALID`，输出清空可执行调用（`toolCalls: []`），不自动换模。
- OCR 支持 `input.ocr`（授权样片 `{assetVersionId,digest,mediaType}`、`frameTimeMs`、`minConfidence`）；输出逐行给出文字、归一化 `box:[x,y,w,h]`、置信度与画面时间。无字帧返回空 `lines` 不生成字幕；字段缺失/越界记为 `MODEL_OCR_OUTPUT_INVALID`，任一行置信度低于阈值记为 `MODEL_OCR_QUALITY_INSUFFICIENT`，均保留阻断且不吐字幕、不自动换模。`ocr` 不与流式、结构化或工具模式组合。
- 深度支持 `input.depth`（授权视频样片 `{assetVersionId,digest,mediaType}` 且媒体类型为 `video/*`、`frameCount` 1..1000、`frameIntervalMs` 1..60000）；供应商返回的逐帧归一化相对深度 `0..1` 经校验映射为 `output {sample,frameCount,frameIntervalMs,frames:[{index,timeMs,width,height,depth:[...]}]}`，`sample` 固定回写输入版本标识、摘要与媒体类型，`frames` 按 `index` 连续且 `timeMs=index*frameIntervalMs`、尺寸一致且 `width*height<=65536`。以普通视频描述替代、帧数缺失/重复/错序/时间不符时记为 `failed` + `MODEL_DEPTH_FRAMES_INVALID`；帧字段、尺寸或深度值畸形记为 `failed` + `MODEL_DEPTH_OUTPUT_INVALID`，两种阻断均清空 `output` 且不吐描述、不自动换模，异步查单也按落库的深度输入快照复核。适配器需声明能力 `depth.frame-sequence` 才受理深度请求；`http`/`mock` 支持深度，`bailian` 只支持聊天与 OCR、不声明逐帧深度，深度请求以 `422 MODEL_DEPTH_UNSUPPORTED` 显式阻断且不转发到 `/chat/completions` 或 `/ocr`。`depth` 不与流式、结构化、工具或 OCR 模式组合。
- 生成支持 `input.generation`（`kind` 为 `image`/`video`/`workflow`；`references` 最多 8 个且保持顺序，角色限定 `reference`/`first_frame`/`last_frame`/`video_reference`/`audio_reference`/`mask`，其中首尾帧与蒙版各至多 1 个；图片任务仅允许 `reference`/`mask` 且样片须为 `image/*`；视频与工作流任务的 `reference` 接受 `image/*`、`video/*` 或 `audio/*`，`first_frame`/`last_frame`/`mask` 仅接受 `image/*`，`video_reference` 仅接受 `video/*`，`audio_reference` 仅接受 `audio/*`；`aspectRatio` 形如 `16:9`；`count` 1..10；`workflow` 为 `{key,version}`，仅在 `kind=workflow` 时提供且必须命中配置版本）。配置中的 `generation` 声明 `kinds`（必填）及 `aspectRatios`/`maxCount`/`referenceRoles`/`maxReferences`/`workflows`（省略时规范化为空数组、1、空数组、0、空数组）。未声明配置、类型/比例/数量超限、参考角色或媒体类型不符、重复单例角色、工作流缺失/未配置/版本不支持以 `422 MODEL_GENERATION_COMBINATION_UNSUPPORTED` 拒绝；适配器须声明对应 `generation.image`/`generation.video`/`generation.workflow` 能力，缺失时以 `422 MODEL_GENERATION_UNSUPPORTED` 拒绝且不转发（`bailian` 不声明生成能力）。成功输出固定为 `output {kind,artifacts:[{index,platformVersionId,digest,mediaType,byteSize,width,height,durationMs?}]}`，产物数量等于 `count`、`index` 从 0 连续、`platformVersionId` 不重复；`image` 仅 `image/*` 且无 `durationMs`，`video` 仅 `video/*` 且必须有 `durationMs`，`workflow` 允许 `image/*` 或 `video/*` 且 `durationMs` 可选；不合规记为 `failed` + `MODEL_GENERATION_OUTPUT_INVALID`，清空 `output` 并保留用量，不自动换模。输入快照随调用落库，异步查单按快照复核输出。`generation` 不与流式、结构化、工具、OCR 或深度模式组合。
- 超时或结果不明时按原请求幂等键查询：`GET /v1/models/invocations/lookup?idempotencyKey=...` 仅查调用记录、不调用供应商也不重新提交；不存在返回 `404 MODEL_INVOCATION_NOT_FOUND`，非法键返回 `400 INVALID_REQUEST`。业务侧按原幂等键提交失败（网络/超时/5xx）时先查单，查到即沿用原记录，不可靠补交。
- 本地模拟供应商适配器 `mock` 支持同步与 `providerOptions.async=true` 异步任务；通用 `http` 与百炼 `bailian` 适配器只调用配置端点，`http://` 仅允许回环地址（`127.0.0.1`/`localhost`/`::1`），非回环须使用 `https://`。`bailian` 走 `{endpoint}/chat/completions`、`{endpoint}/ocr`（不支持深度逐帧与生成输出），流式响应为 `text/event-stream` 的 JSON 帧（`providerRequestId`/`delta`/`done`/`usage`），不内置模型名或供应商地址。

## 验证

- 中台行为测试：`pnpm --filter @tongchong/platform-api test`（真实临时 PostgreSQL、本机模拟供应商 HTTP 服务与合成数据）。
- 两仓契约核对：Optisensus 工作树运行 `pnpm contract:compare /Users/tongchong/Desktop/worktrees/tc-agent-runtime/mp-005-i/platform`。
