# AGY 最终架构审查与双仓锁版门禁

日期　2026-12-28（本机 PST），审查机日期 2026-12-29。

最终锁版　Optisensus `bb1a2da0d6f2f0019d92db10f83909f2a6b3a514`，tc-agent-runtime `bd1ab027f7f1efc9a83bde8be86d2da4a755efef`。

审查方式　沿用既有 AGY 只读审查线程 `sunwentong-macbook/t1m`，模型为 Gemini Helium XHigh，未新开会话。审查过程未修改快照，未运行测试、构建或服务，未联网、付费、部署、推送或派子线程，未读取、复制或运行 `references/`，未输出密钥、令牌、私钥或签名 URL。

## 最终结论

**双仓交付代码与架构终审通过，未发现新增 P0/P1。**

首次送审版本为业务 `6f1882d5a1dd30465fd5d4704e36b5bfdf09212c` × 中台 `c337e5010d957835d9d380b309b818cc294a7a39`。首轮结论为有条件通过，记录 0 项 P0、4 项 P1、7 项 P2。锁版增量复审确认 P1-1、P1-2、P1-4 与 P2-2 已在源码、测试和文档中真实关闭，P1-3 经源码与正式权限测试复核为当前协作核账设计口径，其余 P2 可延后，不扩大为新阻断。

本次“通过”仅覆盖交付代码与架构。正式部署、真实外部服务、MP-VAD 可选分离技术质量、第三方许可人工确认及人工验收仍须分别放行。

## 送审快照与摘要

最终快照位于审查机：

- `/Users/sunwentong/Desktop/optisensus-arch-review-20261226-r5/final-20261228/optisensus`
- `/Users/sunwentong/Desktop/optisensus-arch-review-20261226-r5/final-20261228/tc-agent-runtime`

审查机完整报告位于 `/Users/sunwentong/Desktop/optisensus-arch-review-20261226-r5/final-20261228/report.md`，本机副本为 `.cache/final-arch-review-1228/report.md`。首轮报告保留为 `.cache/final-arch-review-1228/report-initial-6f1882d5-c337e501.md`。

四个上传包与清单经审查机实算，摘要与送审声明一致：

| 文件 | SHA-256 |
| --- | --- |
| `optisensus.tar.gz` | `feb959b31edba0da2840acd9e4727d149cc2161d70e720bc65f5b0bfa2c1bf77` |
| `optisensus.sha256` | `61bfc3990e6e602a948158b79d9207b49aba30f88dd87cfb9238887f8df8234e` |
| `tc-agent-runtime.tar.gz` | `5bec1ccef738c304befcfaf176d1eadd18c843d4f6b80c0ddcd2d2e337578bfb` |
| `tc-agent-runtime.sha256` | `631b038b8127e91ba293c7e523184a70659db30daffb28830d6dc4175ed79677` |

`tc-agent-runtime.sha256` 第 349 行已登记 `platform/deploy/nginx-platform-api.conf`，摘要为 `0121e2a5eba7908f85c2869314845cbd5f0fb6647a85541aec07503a81884a46`，与快照一致。双仓 10/10 OpenAPI 契约摘要逐字节一致，出站网络策略镜像摘要均为 `22a1c0b5b06a1b766911b43a12795175f1f62271756d97b1523f9ec7e18f896b`。

## 首轮问题整改与关闭

| 首轮编号 | 处置 | 提交与源码证据 | 最终状态 |
| --- | --- | --- | --- |
| P1-1 内联执行器停机排空 | 将执行器提升到停机链路，停止新调度并排空在途任务后再关闭数据库 | 中台 `c6df3d62`。`platform/api/src/main.ts`、`platform/api/src/execution/runner.ts`、`platform/api/src/execution-inline-usage.test.ts` 覆盖 SIGTERM 排空、SIGINT 超时退出与唯一回执 | 已关闭 |
| P1-2 自动执行原版回放 | 保留只读哈希锁定，默认关闭回放。仅显式单项授权且精确匹配白名单编号的 `gate` 才可执行，未回放的严格验收保持阻断。普通 `verify` 与 `affected` 不执行原版 | 业务 `d2deb08e`、`bb1a2da0`。`tools/migration/contracts.mts`、`run.mts`、`inventory.mts`、`report.mts`、`browser.spec.mts`、`contracts.test.mts` 及相关文档和验证计划已同步 | 已关闭 |
| P1-3 按 `taskId` 查账可见性 | 核定当前口径为同工作台协作核账。个人账户、项目和工作台汇总只返回本人。按 `taskId` 仅返回该协作任务的分录与预留，账户列表仍只保留本人。指定他人用户号与非授权写入均被拒绝 | `apps/api/src/usage.service.ts`、`apps/api/test/tasks-usage-permissions-http.test.mts`、`apps/api/test/qa71-usage-visibility-http.test.mts` | 确认作为协作设计边界，非阻断 |
| P1-4 反代模板与部署边界 | 新增并接入检查。授权路径仅放行 `GET/HEAD/PUT/POST/OPTIONS`，关闭日志，设置 2048m 上传上限，继承外层主机、转发头覆盖与禁缓冲配置。容量策略和内存态 grants 重绑继续作为部署放行条件 | 中台 `15d4e689`、`bd1ab027`，业务 `bb1a2da0`。`platform/deploy/nginx-platform-api.conf`、`platform/scripts/nginx-platform-api.test.mjs`、`platform/scripts/check.mjs`、`platform/README.md`、`platform/deploy/cos.md`、业务 `docs/adr/0005-platform-network.md` | 模板与文档已关闭，运行条件单列 |
| P2-2 MP-006 取消竞态 | 跨阶段推进时最多重判三次。无法确认取消时返回 `409 SPEECH_NOT_CANCELLABLE`，不返回虚假 200，不重复发送取消，不重复计量 | 中台 `86976717`。`platform/api/src/speech/common.ts`、`service.ts`、`analysis-service.ts`、`mp006-races.test.ts` | 已关闭 |

其余 P2 仍按原优先级延后，具体为音色错误口径统一、Langfuse 启用前的非回环 HTTPS 与 SSRF 收紧、契约目录与生成客户端统一、旧版 `submitting` 记录升级手册、保留写入的清理设计、业务 `apps/api/src` 渐进拆分。这些事项不改变当前隔离、资金、许可或数据一致性结论。

## 最终双仓门禁

### Optisensus `bb1a2da0`

证据目录为本机 `/Users/tongchong/Desktop/optisensus/.cache/final-gate-bb1a2da0-1228`。

| 检查 | 结果 |
| --- | --- |
| 文档与工单 | `python3 -B docs/check.py` 与 `python3 -B docs/check_tickets.py` 退出 0。185 项归属唯一、140 张工单、19 批、78 个编号、0 项待确认、8 项暂不纳入当前交付 |
| 开发环境与跨仓契约 | `pnpm run doctor` 退出 0。`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform` 核验 10/10 契约一致 |
| 静态与构建 | `pnpm check` 覆盖 JS/TS 5,196 文件与 Python 38 文件。`pnpm typecheck` 与 `pnpm build:business` 通过 |
| 单测与集成 | `pnpm test` 通过 Vitest 49 文件 372 项、pytest 82 项与 65 个子测试 |
| 形式化 | `pnpm formal` 通过 Vitest 7 项与 Python 1 项。TLC 覆盖 96 个状态、230 步、8 项规则，Lean 闭合，Z3 三项结果与反例断言通过 |
| 架构防退化 | `pnpm architecture --fitness` 37/37 通过，新增债务 0，重复片段对 2,284，维护性提醒 0 |
| 快速验证 | `pnpm verify quick --json` 通过，运行号 `ecf2eac997a74ab49098cc4c8468dfe0`，`trackedDirty=false` |
| 数据库权限 | `pnpm test:containers` 在 PostgreSQL 16.9 下通过三模块读写、30 次越权拒绝、事务与 Redis 入队出队 |
| 行为回归 | `pnpm test:behavior` 通过 74 个编号、110 个文件、753/753 条，零跳过，`.cache/behavior/all.json` 无错误 |
| 迁移默认核验 | `pnpm migration:verify` 78 项中 71 项 `matched`、3 项 `blocked`、4 项 `pending`。原版回放计数 0，计划回放 16。浏览器 4/4 通过 |
| 未授权迁移门禁 | `pnpm migration:gate JM-005` 未取得单项授权时退出 1，明确报告原版回放待授权，符合授权前阻断要求 |
| 正式 QA 套件 | `pnpm --filter @optisensus/api test:qa` 覆盖 21 个正式 QA 文件，退出 0，耗时 192.459 秒。`QA_SHARED_REAL_COS=0`、`QA_SHARED_REAL_MODEL=0`，真实外跳关闭。日志为点状输出，本轮无汇总行 |

业务门禁未运行会触发原版回放的完整 `pnpm verify`。本轮按项目规则执行 `pnpm verify quick`、行为回归和迁移默认核验，原版回放次数保持 0。

临时资源审计见 `.cache/final-gate-bb1a2da0-1228/resource-audit.json`。本轮创建并停止 61 个隔离 PostgreSQL 16.9 实例，其中容器测试 1、行为回归 41、正式 QA 19，每条启动记录均匹配停止记录。13 个 Compose 项目的带标签与按名称查询结果均为容器 0、网络 0、卷 0。临时目录、相关 PostgreSQL 进程与记录端口监听均为 0。既存无关容器保持原样。

### tc-agent-runtime `bd1ab027`

证据目录为 `/Users/tongchong/Desktop/tc-agent-runtime/.cache/final-gate-bd1ab027-1228`。

| 检查 | 结果 |
| --- | --- |
| 平台检查 | 在 tc-agent-runtime 执行 `pnpm --dir /Users/tongchong/Desktop/tc-agent-runtime run platform:check`，退出 0，包含数据库依赖构建、模块边界、出站策略镜像、格式、类型、Oxlint 与脚本测试 |
| 完整平台验证 | 在 tc-agent-runtime 执行 `pnpm --dir /Users/tongchong/Desktop/tc-agent-runtime run platform:verify`，退出 0，耗时 198.3 秒 |
| 包级测试 | SDK 33/33、数据库 74/74、API 1,093/1,093、媒体 Worker 162/162，合计 1,362/1,362 |
| 运行演练 | API、Worker、配置失败、独立启动、令牌鉴权、发布目录切换与回退等 11/11 通过，两个生产包构建通过 |
| 数据库版本 | 官方 `postgres:17-alpine`，容器内实测 PostgreSQL 17.12，镜像摘要 `sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325` |
| 容器回收 | `container-audit.json` 通过。87 个随机容器名唯一，其中 `api-pg` 85、`mig` 1、`test` 1，端口映射唯一。验证前后既存 4 个 `tc-platform-*` 容器完全一致，本轮容器当前残留 0，临时迁移或测试容器残留 0，平台网络与卷残留 0 |

## 工单状态与交付边界

交付台账共 140 张执行票，当前 137 张 `done`，2 张 `in-progress`，1 张 `ready-for-human`，另有 8 张 `wontfix`。模型可完成且无残留技术缺陷的开发票均已收口。

剩余两张进行中票为：

- [MP-VAD](MP-VAD.md)：默认 `compatible` 路径保持兼容。可选分离的上游回轨把约 84% 的语音内短音效振幅投影到 voice，混音后目标指标仅 0.12646/0.12932，目标是约 0.8。需要改善同源回轨或取得授权独立无对白底轨后再做技术复验。人工听评不能替代该指标。
- [QA-PARITY](QA-PARITY.md)：作为最终签收前置，受 MP-VAD 技术质量阻断影响，保持 `in-progress`。

[QA-FINAL](../issues/QA-FINAL.md) 保持 `ready-for-human`。全部人工实机、外部条件、许可、差异裁决与签字事项统一见[人工验收清单](../human-acceptance.md)，共 21 张主责票、48 项。人工清单不阻塞其他开发与模型可验工作，本轮未代签。

历史分支与工作树去重结果显示，没有确认遗漏的产品提交。审计、旧分支和私有证据均保留，本轮未执行工作树清理、引用删除、`git gc` 或 `git prune`。

## 执行边界

- 未推送、未部署、未创建 PR，未申请或执行真实外联、真实扣费、生产迁移、删除权限或真实 COS 清理。
- 未运行原版应用，原版回放次数 0。`references/` 保持只读。
- 本轮为交付证据与最终验收，无产品界面代码改动，因此没有新增页面截图。页面前端证据继续引用各专项报告中的同版截图与 Playwright 记录。
- 本机保留的未跟踪文件为 Optisensus 的 `docs/cos-cam.md`、`docs/runninghub-seedance-2.5.md`，以及中台既有 `.cache/` 证据。上述文件未改动。
