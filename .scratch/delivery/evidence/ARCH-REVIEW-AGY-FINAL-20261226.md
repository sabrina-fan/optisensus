# AGY 架构终审与阻断修复证据（2026-12-26）

## 审查范围与结论

- 审查线程：`sunwentong-macbook/t3g`，Antigravity / Gemini Helium XHigh，完全访问（Auto，非 Plan）。
- 原审查快照：Optisensus `95c63bd6`，tc-agent-runtime `cadf1687`。
- 原审查目录：`/Users/sunwentong/Desktop/optisensus-arch-review-20261226-final`。
- 结论：两仓边界、统一模型网关、工作台隔离、数据库最小权限、存储回退和 Outbox/租约方向成立。进入多实例、真实流式计费和全员开放前，存在 5 项必须关闭的阻断。
- 本轮修复后版本：Optisensus `3378c4db`，tc-agent-runtime `b1dc0579`。以下验证均在对应修复树上通过；本轮只做本地提交，未推送、未部署。

## 5 项阻断及根因修复

| 编号 | AGY 阻断 | 根因与修复 | 回归证据 |
|---|---|---|---|
| AGY-F1 | 实时 ASR 跨实例取消/中断不能同步到持流实例 | `ModelGatewayService` 只依赖进程内活跃表；新增数据库控制状态轮询，持流实例发现 `cancelled`/`interrupted` 后关闭上游、同步语音终态并通知客户端。查询与 HTTP 取消不再依赖粘性路由；仅 WebSocket 音频流仍按 `transcriptionId` 路由。 | `platform/api/src/speech/realtime-ownership.test.ts`：另一实例取消返回 `cancelled`，HTTP 取消返回 `cancelled`，持有实例关闭模拟上游与客户端；模型中断返回 `MODEL_STREAM_INTERRUPTED`；用量归属不变。 |
| AGY-F2 | TTS 归档在 `expired + versionId=null` 后同一 `resultKey` 无法换代重试 | `archiveGeneratedStream` 只接受 `ready`/`promoted_pending_registration`，过期发布失败记录永久卡死。现仅对同作用域、同摘要且 `expired + versionId=null` 的旧记录清空并换新对象代次，内容不一致仍返回 `ASSET_DIGEST_MISMATCH`。 | `platform/api/src/storage-stream-archive.test.ts`：首次登记失败后清理为 `expired`，同内容重试成功且旧成品对象不残留，不同内容仍被拒绝。 |
| AGY-F3 | `reclaimExpired` 全表读取终态历史并构造无界 `IN (...)` | 原实现先按 scope 读取全部执行 ID，再拼入队列查询。现改为 SQL `JOIN` 队列与执行表并在数据库内过滤 scope，只扫描到期 `queued`/`active` 队列项。 | `platform/api/src/execution.test.ts`：插入 65,536 条终态历史后，超时回收仅回收活跃记录，不触发参数上限。 |
| AGY-F4 | 百炼流式 LLM 未请求真实 usage | 请求体仅在 `input.stream` 时发送 `stream: true`，DashScope 默认不返回末帧用量。现流式请求固定携带 `stream_options: { include_usage: true }`，同步请求不受影响。 | `platform/api/src/models-l.test.ts` 与 `platform/api/src/models/bailian-vision.test.ts` 断言出站流式请求体和末帧 usage；定向与全量测试通过。 |
| AGY-F5 | `/observability/*` 允许 member/viewer 枚举全部审计、追踪、记录和指标 | `ObservabilityService.authorize` 只校验工作空间成员资格。现通过统一 `AccessGuard.requireManager` 门控全部可观测读写入口，普通成员与只读成员返回 403 且不泄露命名空间、私密对话或签名素材地址。 | 新增 `apps/api/test/observability-permissions-http.test.mts`：member/viewer 对所有记录、追踪、审计导出和指标查询均 403；既有管理角色用例继续通过。 |

补充同步：MP-006 的契约描述、OpenAPI、pin 摘要与两仓运行时常量已同步为 `c9ba1668bbe990032ec15ab4ce463f1b6384789364224f8556300805f7e185b2`，避免修订后的跨实例语义与运行时摘要锁漂移。

## 验证结果

- **Optisensus**：`pnpm fix`、`pnpm check`、`node --test apps/api/test/speech-boundary.test.mts`、`pnpm contract:compare` 通过；`pnpm verify` 最终退出 0（29,997 ms，日志 `.cache/verify/58d6b7db8ee4438c93b33c0d9d574263/run.log`），覆盖工作区检查、4181 个 JS/TS 文件、10 个 Python 文件、TS 7.0.2、构建、测试、迁移回放、依赖边界、架构和契约兼容性。
- **tc-agent-runtime**：仓内 `platform:check`、定向契约摘要测试通过；`platform:verify` 最终退出 0：平台检查通过，SDK 17/17、数据库 66/66、API 825/825、媒体 Worker 121/121、API/Worker 构建通过、11/11 启动与切换演练通过。
- **首败与修复**：Optisensus 首轮全量失败仅因新增可观测测试使单文件超过 400 行门禁，已拆为独立测试文件；端口探测测试首轮因相邻临时端口被占用失败，已改为同时占用两个临时端口后释放一个进行验证。tc-agent-runtime 全量首轮因 MP-006 运行时常量尚未同步新 pin 失败，已同步两仓常量后复跑全绿。未修改预期结果、关闭类型检查或放宽架构/复杂度门禁。

## 文档同步

- `docs/Optisensus.md`、`docs/to-do-list.md`、`docs/adr/0004-real-table-ownership.md` 与 `tools/dev/README.md` 统一为当前 `ownership.json` 的 139 张真实表（auth 8、business 131），并将 JWT `jti` 防重放事实改为 PostgreSQL `platform.service_token_replays` 共享登记。
- `tc-agent-runtime/platform/README.md` 补齐 2026-12-27 五条迁移说明；`platform/deploy/cos.md` 明确本轮只验证本地 COS 模拟器，真实候选配置未启用、真实 COS 未计入验收。
- AGY 非阻断项中，`platform/` 独立严格 Oxlint 配置、跨仓 SDK/契约单一来源、供应商能力位化、存储读取放大、Nginx OPTIONS、Outbox 死信和 Langfuse 网络策略等仍保留为后续治理项，不将它们写成已完成。

## 尚未关闭的交付项

- 工单盘点：114 张记录中，106 张为执行票，另有 8 张 `wontfix`。执行票中 100 张 `done`、5 张 `in-progress`（`ENG-COS`、`QA-AI`、`QA-JM`、`QA-RUNTIME`、`QA-SHARED`）、1 张 `ready-for-human`（`QA-FINAL`）。
- 真实腾讯云 COS（当前仅本地模拟）、Seedance 直连凭据、HappyWan/视频完整业务验收、真实授权下的跨机取帧记录等仍需按负责人条件收口。当前不能宣称全系统生产签收。

## AGY 增量复审

状态：已完成，结论为通过（5/5 阻断关闭）。

- 复审快照：Optisensus `83615034`，tc-agent-runtime `b1dc0579`；AGY 同目录比对上次终审快照与新快照，并实际重算 MP-006 摘要与核对两仓文件。
- 逐项结论：实时 ASR 跨实例取消/中断已关闭；TTS 过期 `resultKey` 换代重试已关闭；`reclaimExpired` 已改为数据库 `JOIN` 与 scope 过滤；百炼流式 LLM 固定请求 `include_usage`；业务仓 `/observability/*` 五个入口均收敛到管理角色。
- MP-006：两仓实算 SHA-256 均为 `c9ba1668bbe990032ec15ab4ce463f1b6384789364224f8556300805f7e185b2`，pin、OpenAPI、README 与运行时常量同步，旧摘要零命中。
- 回归检查：未发现本次修复引入的架构级回归；未变动的非阻断项包括 `platform/` 独立严格 Oxlint、MP-002 pin/SDK 单一来源、供应商硬编码、COS 读取放大、Nginx OPTIONS、跨仓可观测聚合、Outbox 死信、ExecutionRunner 停机排空及 schema `environment` 口径等。
- AGY 最终意见：大方向持续成立；5 项阻断 5/5 关闭；无阻止继续多实例或 QA-FINAL 的架构级阻断；允许继续多实例联调与验收。AGY 本次只做只读代码审查，未运行测试，因此 QA-FINAL 仍须以两仓门禁、真实条件与上述 5 张未关闭工单为准。
