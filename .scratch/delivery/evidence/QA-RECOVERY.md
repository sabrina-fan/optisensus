# QA-RECOVERY 验收证据 · 稳定性与灾备

## 2026-12-27 双仓复测

业务运行代码 `51b8b47e`，中台 `b55e6433` 的源码构建，另含本次恢复演练变更。用独立的本机临时 PostgreSQL、Redis、模拟 COS、合成视频及测试签发方，未连接真实云存储或模型。

首轮 `qa-rec-51b8a` 在第 189 项失败。手动回收接口返回 200 和空列表。原演练在 1.2 秒期限后 1.5 秒处发起手动回收，可能与默认每 5 秒执行的后台扫描争抢同一笔超时。首轮没有记录抢先者，不能仅凭空列表判定平台漏回收。

修订后仅在最后的短超时演练中将自动扫描间隔设为 60 秒，手动回收必须分别命中排队和执行的正确订单及原因。另开一笔超时执行，重启服务后先查终态，再手动复查。两轮各通过 **205 项**。重启后首次查单已为 `EXECUTION_TIMEOUT`，手动复查无新增回收，原单只有一次超时审计和一次预算释放，无结算及输出。迟到进度和完成被拒绝，11 笔关键任务均有预期审计。两轮均关闭服务与端口，清除测试容器、卷、网络和临时工作区。

| 运行 | 检查 | 本机脱敏结果文件 SHA-256 |
|---|---:|---|
| qa-rec-51b8a | 188 通过，1 失败，清理通过 | `7ecd16c7ec1b782a7a2676700873685b89a95eafb520a9274bc1425fd90cb58f` |
| qa-rec-51b8b | 205/205 | `9488955eeb04e0ba6d29f089e62c6005539e3880487f9a10067578d01d0d0e54` |
| qa-rec-51b8c | 205/205 | `18895dbbb9e64815f5b2b165a26786eba9e552310b296c7538c2d07e3ce769c6` |

用新编号在构建完成的两仓运行 `node tools/dev/recovery/drill.mts --run-id "$RUN_ID" --stage full --runtime-root ../tc-agent-runtime`。此项是后台演练，按订单、事件、用量和清理查询验收，无独立页面。

## 早期验收记录

版本　Optisensus `986cd3a8246b721a69eaccbc457ec4250affc2ca` 基线加本票未提交工作树（分支 `work/qa-recovery`，无产品代码改动，仅新增 `tools/dev/recovery/` 与 `.scratch/delivery/evidence/qa-recovery/`）；tc-agent-runtime `af9f3955ffeaf71443d542e4e8f39c2a18488c81`（最终演练与只读平台测试实际 HEAD，工作树干净，只读运行未修改）。环境 macOS arm64，Node v26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Python 3.12.16、uv 0.13.15、ffmpeg/ffprobe 9.1、Docker context `colima-optisensus`（29.5.0）；临时数据容器使用锁定摘要镜像 `postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325` 与 `redis:7.4-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe`。

复跑　`node tools/dev/recovery/drill.mts --run-id qa-rec-final03 --stage full --evidence-dir .scratch/delivery/evidence/qa-recovery --runtime-root /Users/tongchong/Desktop/tc-agent-runtime`，196 项检查全部通过（`failed:false`、`cleanupStatus:ok`）。`pnpm test` 退出 0（合约 27 文件 205 项、Python 22 项、media 退出 0）；18 个业务 API 相关回归文件通过；只读平台测试 `platform/api` 9 文件 106 项与 `platform/workers/media` 8 文件 66 项通过；`pnpm check`、`pnpm architecture --fitness`（架构测试 28 项通过、`newDebt:0`、可维护性提醒 0、新增重复率 1.56%）、`git diff --check` 通过。

结果　QA-RECOVERY 三项验收标准在隔离本地合成环境中全部通过，无未解决缺口；结构化脱敏证据为 `qa-recovery/qa-rec-final03.json`（91 KB，196 项检查全 `ok`）。仅使用本地 COS 文件系统模拟器、合成身份与素材、本地模拟供应商和临时数据库容器，不是真实腾讯云 COS 或真实模型供应商联调；未使用真实付费模型、私人素材、生产凭据，未修改 `/data/tc-ai/runtime`、SCRM、BoomAI、Nginx、`references/` 或 `docs/`；未提交、未推送、未部署。

## 1. 隔离环境与清理

- 唯一 runId `qa-rec-final03`，Compose 项目 `opti-rec-qa-rec-final03`，业务库 `optisensus_test_int_87b726b73e918a8a`，平台库 `tc_platform_test_r87b726b73e91`；平台/业务服务端口 `24290`～`24293`，初始 PostgreSQL/Redis 端口 `24288`/`24289`。
- 对象存储为工作区本地 COS 文件系统模拟目录；身份通过临时库 better-auth 合成账号登录；素材由 ffmpeg 生成合成视频与 JPEG；模拟供应商在本地回环调用平台真实 API；补齐授权、用量、预算与定价均为测试夹具。
- 清理结果（`cleanup.status=ok`）：停止 `platformApi`/`platformWorker`/`businessApi` 进程并确认端口关闭；删除运行时记录 92 条、存储行 114 条、文件 8 个、Redis 键 3 个；删除业务测试库；Compose 资源 `containers:[]`、`volumes:[]`、`networks:[]`；数据容器端口无监听、无 portproxy 残留；运行工作区与临时盘目录已移除；清理后剩余记录均为 0。

## 2. 验收项实测与逐项对账

- **断网、恢复与兼容查单。** 断网时业务 `/health` 200、`/ready` 503 `PLATFORM_UNAVAILABLE`，历史素材/草稿/任务/账本可读，新上传返回 503 被拒绝；在途任务 J1（`tsk_86e5ed29-7e05-4321-83ed-ed53c6117c11` / `run_d919fffa-a0c5-4edb-bdf6-d3957c26de89`）由模拟供应商离线完成；恢复网络后 `/ready` 200，J1 对账为 `succeeded`，输出版本 `av_bf62aea5-3995-4d3c-afe2-627381039bbe` 可读且摘要匹配，费用按实测结算为 `provider_fee_micros=360`、`compute_ms=1200`（预留 300/1000，账本 4 条，结算一次）。断网期间跨项目引用草稿 `drf_c340e00e-ce2b-48ee-9c51-79bb08466df9` 为 `pending_hold` 且不可发布，恢复对账补登持有后转为 `active` 并发布。兼容查询 v1/v2 均 200 返回原执行，v3 按契约不接受 `media.frame` 返回 400，查无执行时 v1 返回 404、v2 返回 204。
- **服务与容器重启。** 停止并重启业务与平台进程后，素材版本历史（2 个版本）、已发布草稿、补登引用草稿、在途成功 J1、已登记输出对象、审批待处理任务与 J1 结算一次记录均保持可回查；重启 PostgreSQL/Redis 容器后业务 `/ready` 恢复 200，平台终态仍为 `succeeded`，对象版本仍 `ready`，拒绝待审批任务后状态 `failed`、错误 `APPROVAL_REJECTED`，预留按 `approval_rejected` 释放 300/1000 且不结算。
- **凭据轮换与权限。** 重叠期旧主密钥与轮换新密钥访问平台均 200，过期令牌 401，同一服务令牌重放首次 200、再次 401；业务切换轮换密钥后 `/ready` 200，重叠期旧/新密钥均可用；拓扑 B 切换为仅轮换密钥后旧密钥 401、新密钥 200、过期 401。
- **临时盘丢失。** 删除 `workspace-a/worker-work`（2 个文件）与 `workspace-a/preview-cache`（1 个文件）后重启服务，目录重建且不含旧标记，对象存储正式文件保持 3 个；重新探测源素材仍 `locatable`，正式输出与源对象均可读，草稿与待审批任务保持可回查。
- **换机/等价拓扑重建。** 保留 Compose 持久卷重建数据容器并换用新端口（PostgreSQL/Redis `24288/24289` → `24294/24295`），使用全新 `workspace-b` 工作区接回同一测试库与对象存储：历史版本、草稿、拒绝审批和在途成功任务均保留，J1 实测结算金额保持 360/1200，正式对象可读，源素材重新探测 `locatable`，v1/v2 兼容查单仍正常；在拓扑 B 批准原待审批任务 `tsk_1168348f-6339-47ce-9eff-d39c6d2961e7` 后提交平台并完成（`run_1fc74c08-7467-444d-8ccb-e3bb996a2a55`），登记输出并结算一次。
- **缺失对象不发布、清理不误删。** 物理移走源对象并清理媒体工作器临时读缓存后，就绪核对为 `failed/PROBE_FAILED`，创建取帧任务返回 409 `SOURCE_NOT_READY`，任务数 3→3、预留数不变；恢复源文件后重新 `locatable`。未上传 write grant 输出对象时，业务对账失败 `EVIDENCE_MISSING` 并对账记录 `frame.output_rejected`，素材查询 403 `ASSET_FORBIDDEN` 且列表不含该资产，平台仍 `succeeded` 不被覆盖，预算按 `execution_failed` 释放且不结算、重复对账账本 4→4。平台清理首轮删除无持有临时对象、保留有持有临时对象与 3 个正式版本（`scanned 6/retained 6`）；释放持有后第二轮删除该临时对象，3 个正式版本仍 `ready` 且源/输出 SHA 匹配（`retained 5`）。
- **重复派发、租约过期、取消、授权过期与超时。** 故障代理转发提交后丢弃响应，任务保持 `dispatching`、outbox `pending`、记录 `task.receipt_lost`；恢复对账先按原幂等键查单并接管原执行（`lookup_found`，lookup=1、resubmit=0），完成后登记并仅结算一次。租约 250ms 过期后新尝试接管（attempt 1→2、fencing 1→2），旧尝试进度与完成、以及新尝试成功后的再次迟到完成均 409 `LEASE_LOST`；终态保持新输出版本 `av_2afe0d22-9c04-401e-8480-2f933a4dc99d`，只登记新输出并结算一次；旧尝试迟到回执平台返回 200 记录实测，但业务对账账本保持 4→4，审计含 `lease_expired`、两次 `attempt_started` 与 `succeeded`。取消在途任务后业务与平台均为 `cancelled`，迟到完成 409 且不覆盖终态，审计含 `task.cancel_requested`、`task.cancel_accepted`、`task.terminal`、`task.budget_released`、`frame.cleanup_recorded`，清理保留 8 项且 `deleted:[]`，按 `execution_cancelled` 释放不结算；未派发任务直接 `cancelled/CANCELLED_BEFORE_DISPATCH` 并按 `cancelled_before_dispatch` 释放。授权过期任务阻塞为 `authorization_blocked/AUTHORIZATION_EXPIRED`、记录 `dispatch_blocked`、不产生平台执行且预算保持预留；重新授权后恢复 `ready` 并记录 updated/renewed，活动执行续签成功，完成后结算一次。`capacityTimeoutMs=1200` 下排队超时回收为 `queue_timeout`、业务失败 `QUEUE_TIMEOUT`、平台审计 `timed_out`、预算释放、迟到认领 409 `ALREADY_TERMINAL`；执行超时回收为 `execution_timeout`、业务失败 `EXECUTION_TIMEOUT`、迟到进度/完成 409 `LEASE_LOST`、预算释放。10 个关键任务的业务与平台审计事件核对齐全。

## 3. 首败、修复与复跑

- 首次断网/缺失源对象演练（`full01`）：移除源对象后业务就绪仍为 `locatable`，原因是媒体工作器 `.platform-cas-cache` 缓存了已探测源；演练在 `phase-missing-source.mts` 显式清除该缓存并断言缓存曾存在且被移除后通过，同时把“缓存未命中/新主机”作为缺失对象验收边界。
- 首次未确认输出演练（`full02`）：原检查期待素材查询 404，实际业务按统一权限口径返回 403 `ASSET_FORBIDDEN`；改为 `assetAbsent` 同时断言 403 `ASSET_FORBIDDEN` 与资产列表不存在后通过。
- 首次 write grant 完成演练（`full03`）：平台服务令牌防重放（同 `jti` 二次使用返回 401 `SERVICE_UNAUTHORIZED`）导致模拟供应商复用令牌完成版本时 401；调整为每次存储请求签发新令牌后通过。
- 最终复跑前（`final01`）：Compose 启动临时数据库时与宿主临时端口碰撞（`56784` 已被占用），清理该临时栈后把端口分配改为扫描非临时端口段 `20000`～`29999` 并实际绑定校验；`final02` 通过，随后修正未确认输出证据摘要里硬编码的 `assetStatus:404` 为实测 403，最终 `final03` 196/196 通过。
- 工程门禁：初次 `pnpm architecture --fitness` 因单文件 3216 行与多个大函数产生 39 项新增可维护性债务，按领域拆分为 47 个模块和谓词辅助后 `newDebt:0`；`pnpm check` 初次发现格式、类型/未使用项及缺少 `.venv`，执行 `pnpm fix` 与 `pnpm python:sync` 后通过。本票未修改产品代码，未发现需按 TDD 修复的 Optisensus 业务缺陷。

## 4. 平台只读核对与行为边界

- 平台只读测试在当前 tc-agent-runtime `af9f3955` 上通过（API 106 项、媒体 Worker 66 项），测试过程未写入平台源码；`git -C /Users/tongchong/Desktop/tc-agent-runtime status --short` 为空。
- 平台服务令牌防重放是既有契约：同一 `jti` 重放返回 401，外部调用方应按请求签发新令牌（本演练模拟供应商已遵循），不视为缺陷。
- 平台用量回执按 `receiptKey` 或 `provider+providerRequestId+sequence` 去重；`platform/README.md:194` 说明重复回执不重复计量，`platform/database/src/execution-repository.ts:1284` 校验 attempt 归属执行而不要求其仍持有租约，`platform/api/src/usage.test.ts:463` 明确失败/取消后的迟到回执只记录平台实耗且保持已释放用量状态。本演练中租约过期后旧尝试的迟到回执返回 200 并记录平台实测，业务已结算账本保持 4→4；若真实外部 Worker 在业务结算前上报旧尝试独立回执，平台实测合计会按既有口径包含该尝试消耗，因此真实接入时应保持结构化的 attempt 幂等与回执时序约束，不能把业务结算后的“不重复扣费”外推为对任意迟到回执的跨尝试豁免。
- 媒体工作器内容寻址读缓存可替代源对象返回就绪；本演练按新主机/缓存未命中语义清除缓存后验证了缺失对象失败路径，真实故障中若旧主机缓存仍在，不能仅凭删除源对象判断新主机行为。
- 仅验证本地合成环境、临时容器与本地模拟供应商；真实腾讯云 COS、真实供应商额度/计费、真实多机网络分区与生产容量未验证，不写成真实联调。本票为 CLI/后端演练，无网页入口变更，无法提供页面截图；验证结果以上述实际命令、196 项检查的脱敏 JSON 与清理记录为准。
