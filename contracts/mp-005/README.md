# MP-005 统一模型网关协议 0.2.0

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
- 本地模拟供应商适配器 `mock` 支持同步与 `providerOptions.async=true` 异步任务；通用 `http` 与百炼 `bailian` 适配器只调用配置端点，`http://` 仅允许回环地址（`127.0.0.1`/`localhost`/`::1`），非回环须使用 `https://`。`bailian` 走 `{endpoint}/chat/completions`、`{endpoint}/ocr`，流式响应为 `text/event-stream` 的 JSON 帧（`providerRequestId`/`delta`/`done`/`usage`），不内置模型名或供应商地址。

## 验证

- 中台行为测试：`pnpm --filter @tongchong/platform-api test`（真实临时 PostgreSQL、本机模拟供应商 HTTP 服务与合成数据）。
- 两仓契约核对：Optisensus 工作树运行 `pnpm contract:compare /Users/tongchong/Desktop/worktrees/tc-agent-runtime/mp-005-l/platform`。
