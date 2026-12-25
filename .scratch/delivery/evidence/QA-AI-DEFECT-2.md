# QA-AI-DEFECT-2 增量证据（MP-005 usage 可选字段兼容）

分支 `work/mp-005-usage`（基线 `c42521dc`，工作树 `/Users/tongchong/Desktop/worktrees/optisensus/mp-005-usage`）；Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。仅修改本工作树；`tc-agent-runtime`、`references/`、共享 `docs/`、其他工单与既有 QA-AI 证据均未修改。未 push、部署、调用真实外网/付费模型/真实 COS，未读取或输出密钥。

## 1. 根因与契约核对（只读）

- `contracts/mp-005/openapi.json` 的 `UsageView` 四个属性 `inputTokens/outputTokens/totalTokens/providerFeeMicros` 均非 required，`additionalProperties: false`，出现时须为非负整数。
- 只读核对 `tc-agent-runtime/platform/api/src/models/bailian-speech.ts` 的 `parseBailianUsage`：真实百炼供应商只返回 `{inputTokens, outputTokens, totalTokens}`，不产 `providerFeeMicros`；平台响应直接携带该 3 字段 usage。
- 业务 `apps/api/src/mp-005-views.ts` 原 `ModelUsageView` 与 `parseUsageView` 强制要求四字段，真实 3 字段响应解析失败并由网关映射为 502 `PLATFORM_RESPONSE_INVALID`。原模拟器总填 `providerFeeMicros`，掩盖了该问题。

## 2. 首次失败（修复前，TDD 红）

1. API 模型网关新增 3 字段夹具用例首跑：提交调用期望 `202`，实际返回 `502 {"code":"PLATFORM_RESPONSE_INVALID","message":"中台响应异常，请稍后重试"}`（`apps/api/test/models-fault.test.mts`，`submitResultOf` 断言 `502 !== 202`），复现真实百炼成功回执被业务解析拒绝。
2. Web 新增 3 字段解析用例首跑：`parseModelInvocation` 与 `parseImageGenerationEnvelope` 对合法 3 字段 usage 均返回 `undefined`（`apps/web/test/model-settings-model.test.mts`、`apps/web/test/image-creation-model.test.mts`）。
3. 首次修改变更后构建暴露类型错误：`agent-evaluation/runner.ts` 与 `jm/generation-budget.ts` 原将 `providerFeeMicros` 当必填 number；通过显式可空模型与边界处理修复，未使用 `any` 或强制断言。

## 3. 修复语义

### 3.1 MP-005 视图与解析

- `apps/api/src/mp-005-views.ts`：`ModelUsageView` 四属性全部改为可选；`parseUsageView` 仅接受四个已知键，保留缺省字段（不写入 `undefined`/`0`），存在字段必须为非负整数；未知字段、负数、小数、字符串、`null` 均拒绝。
- `apps/web/lib/model-settings-types.ts`、`model-settings-parse.ts`、`image-creation-types.ts`、`image-creation-stored-parse.ts`：采用相同的严格可选字段解析，3 字段与 4 字段合法响应均可解析；非法字段拒绝。
- 页面展示 `ImageCreationTaskUsage.tsx`、`VideoTaskPanel.tsx`：缺失 token 显示 `—`，缺失 `providerFeeMicros` 显示 `费用未回传`/`未回传`，不把缺失猜为 0；4 字段行为保持原样。

### 3.2 JM 预算与回执

- `apps/api/src/jm/generation-budget.ts`：成功回执（或带 usage 的回执）走 `settle`，`measuredFeeMicros` 为 `usage?.providerFeeMicros ?? null`。费用未知时进入既有账本 `review_required`（`reviewReason=measured_usage_missing:provider_fee_micros`），不按 0 结算、不错误释放；`execution_id`、`usage_id`、`provider_request_id` 保留自 invocation/attempt。失败或取消且无 usage 仍走 `release`，不回归。
- 既有 `budget-settle.ops.ts` / `budget-lifecycle.ts` 已支持 `measuredFeeMicros: null` 的审核分支，未改动。

### 3.3 评估、导出与编辑

- `agent-evaluation-store/types.ts`、`mapping.ts`：`EvaluationUsage` 四字段改为 `number | null`；缺失值持久化为 `null`，非法值仍拒绝。
- `agent-evaluation/runner.ts`：缺失 usage 或字段使用 `null`（原 `ZERO_USAGE` 改为 `EMPTY_USAGE`），不伪造 0。
- `agent-evaluation/langfuse-payloads.ts`：OTel/Langfuse `usage_details` 仅输出存在的非 null token 字段，不伪造 `0`。
- `edit-revision-model.service.ts`、`edit-revision/types.ts`：移除 `as Record<string, unknown>` 强断言，直接使用 `ModelUsageView` 类型保存 trace usage。

### 3.4 模拟器与测试夹具

- `mp-005-simulator-types/state/model` 增加可选 `usageShape: 'full' | 'tokens-only'`，默认 `full` 保持原有 4 字段用例；`tokens-only` 在提交与查单响应显式剥离 `providerFeeMicros`。
- `mp-005-l-fixtures.mts`、`jm-010-generation-fixtures.mts` 透传 `usageShape`，新增 JM tokens-only 模型档案 `video-tokens-only`。

### 3.5 新增/更新测试

- `apps/api/test/models-fault.test.mts`：3 字段百炼响应提交 202、输出正常、usage 仅 3 键且无 `providerFeeMicros`；查单保留 3 字段；4 字段 `chat-valid` 保持完整；5 种非法 usage（未知字段、负数、小数、字符串、null 费用）均 502 拒绝。
- `apps/api/test/support/jm-010-generation-api-usage.mts` + `jm-010-generation-http.test.mts`：3 字段成功回执具备产物/版本/标识；预算请求 `review_required`、`review_reason=measured_usage_missing:provider_fee_micros`、`reserved_amount=RATE_720*5`、`settled_amount=0`、`measured_quantity=null`、`execution_id=attempt.invocationId`、`usage_id=attempt.attemptId`、`provider_request_id=attempt.providerRequestId`、对账 balanced、账本无 settle 条目；重复 `refreshGeneration` 与同幂等键重放 `replayed=true`、状态仍为 `review_required`、标识不变且 `submitOperations=1`。
- `apps/api/test/agent-evaluation-http.test.mts`：tokens-only 评测批次持久化 `usage.providerFeeMicros=null`，Langfuse dataset item `expectedOutput.usage` 保持 null，不出现伪造的 `"providerFeeMicros":0`。
- `apps/web/test/model-settings-model.test.mts`、`image-creation-model.test.mts`：3 字段调用/信封/本地历史解析成功且无 fee 键；4 字段兼容；未知字段与非法值拒绝。

## 4. 验证命令与结果（最终工作区）

| 命令 | 结果 |
| --- | --- |
| 模型网关回归 8 文件（models-http/fault/modes/stream/ocr/rejection/guards/cancel） | 41/41 通过，47.7 s |
| JM 回归 4 文件（jm-009-budget-domain/http、jm-010-generation-http、jm-011-recovery-http） | 25/25 通过，44.1 s |
| `agent-evaluation-http.test.mts` | 4/4 通过，12.1 s |
| Web 定向 4 文件（image-creation-model、model-settings-model、video-generation-model、video-generation-tasks） | 26/26 通过，0.3 s |
| `pnpm check` | 通过（JS/TS 3387 个、Python 10 个、TS 7.0.2；格式/Lint/类型/边界/契约检查通过） |
| `pnpm architecture --fitness` | 通过：6 套件 28/28，`newDebt=0`，可维护性提醒 0；新增重复率 6.28% 仅超建议值提示（不阻断），重复片段对 1970 |
| `pnpm test:contract` | 通过：contract:types 通过，27 文件 205/205 测试通过 |
| `pnpm --filter @optisensus/api build` | 通过 |
| `git diff --check` | 通过（退出码 0） |

环境说明：工作区初始缺少 `.venv`，使用本地缓存执行 `UV_OFFLINE=1 pnpm python:sync` 后运行 `pnpm check`；未访问网络。为满足 `pnpm architecture --fitness` 维护性基线，将既有 `contract.test.mts` 中按幂等键查询用例原样移到 `contract-generation.test.mts`（断言未变），并压缩新增 Web 测试行数与提取 `defaultParameters`，使 `newDebt=0`；未提高基线或放宽规则。

## 5. 未验证边界与截图说明

- 未调用真实百炼/远端平台、未使用真实付费模型或真实 COS；真实平台端到端仅依据只读源码与本地契约核对，3 字段链路通过模拟器专用夹具与 HTTP 集成测试验证。
- 未运行真实浏览器页面截图：本次验证为 API 集成、Web 纯函数/解析测试与静态门禁；Web 页面仅做组件代码路径修改，未启动前后端进行浏览器复测，故无实测 UI 截图可嵌入。
- 未执行完整全仓 `pnpm test`、`pnpm verify`、迁移门禁或部署；未 push，未修改共享文档、其他工单、`references/` 与既有 QA-AI 证据。
