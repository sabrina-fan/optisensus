# BASE-007 · 平台实耗、用户预算与结算

版本　Optisensus 独立提交 `7ae0689`，tc-agent-runtime 独立提交 `ea1eab17`，并在双仓 `feature/sunwentong` 上合并后由主线程独立复跑。tc-agent-runtime 合并提交为 `02896cc`。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Prisma 7.10.1、Vitest 4.1.12。仅使用合成样例、本机 MP-003 模拟器、临时 PostgreSQL 容器、本地事务与合成回执，未连接真实计费、真实 COS、真实模型、付费任务、生产数据库或远端部署。

复跑　合并后的 Optisensus 执行 `pnpm check`、`pnpm architecture --fitness`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm test`、`pnpm test:containers`、`pnpm formal`、`pnpm --filter @optisensus/web build`、`pnpm --filter @optisensus/web test`、`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`、`pnpm knip`、`pnpm migration:gate PL-002`、`pnpm migration:gate MP-010`、`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py` 与 `git diff --check`。合并后的 tc-agent-runtime 执行 `pnpm exec tsc --noEmit -p platform/tsconfig.json`、`pnpm exec oxlint --type-aware --deny-warnings platform/api/src platform/database/src platform/sdk/src platform/sdk/test`、`pnpm exec oxfmt --check platform/api/src platform/database/src platform/sdk/src platform/sdk/test`、`pnpm --filter @tongchong/platform-db test`、`pnpm --filter @tongchong/platform-api test`、`pnpm --dir platform/sdk test`、`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs`、平台 API 与媒体 Worker 构建、`node platform/scripts/verify.mjs` 与 `git diff --check`。

结果　Optisensus 合并态 `pnpm check` 通过，JS/TS 727 个、Python 10 个、TS 7.0.2，Oxlint/Oxfmt/dependency-cruiser/Python 检查与 3 项导入契约全部通过。`pnpm architecture --fitness` 通过，6 个套件 27 项测试、`newDebt=0`、可维护性提醒 0，重复片段对 250，新增重复率 7.01%（超过 3% 建议值，仅为非阻断提示）。数据库测试 19/19 通过，覆盖 44 张真实表、62 条合成读回记录、迁移重复执行、测试空间重建及角色最小权限。业务 API 全套测试 189/189 通过，其中 BASE-007 新增 5 项结算、并发、释放、核对与冲正 HTTP 测试全部通过。根测试组契约 16 文件 105/105、媒体 3/3、Python 22/22 通过。`pnpm test:containers` 通过，PostgreSQL 三模块各自读写，30 次越权操作全部拒绝，事务与 Redis 入队出队验证通过。`pnpm formal` 通过，TLC 96 状态 230 步、8 条规则成立，Lean Clean，Z3 正常模型可满足、错误目标无解、重复扣款反例可满足。Web 生产构建通过，43 项 Node 单测、5 项浏览器测试与 28 项 Playwright 场景全部通过。契约对照 MP-002、MP-003 与 MP-003-V2 三项均与 tc-agent-runtime 一致。`python3 docs/check_tickets.py --write` 与 `python3 -B docs/check.py` 通过，`git diff --check` 无输出。

合并后的 tc-agent-runtime 通过 TS7 严格检查、Oxlint 与 Oxfmt（78 个文件），平台数据库 6 文件 45/45、平台 API 14 文件 113/113（含新增用量回执 3 项）、SDK 9/9、边界与发布元数据脚本 14/14。平台 API 与媒体 Worker 构建成功，`platform/scripts/verify.mjs` 10/10 通过。`pnpm knip` 退出 1，输出只剩既有未改动模块的 16 条未使用函数导出与 76 条未使用类型导出，未出现 BASE-007、budget 或 usage 新增项。严格迁移门禁 `pnpm migration:gate PL-002` 与 `MP-010` 均在完整 verify 基础用例通过后，因本票编号尚未登记迁移样例与适配器而退出 1，原版 16 条样例回放通过，新版样例一致 0/78 项，待定 4 项，分别报 `样例对照未通过 1/1，PL-002` 与 `样例对照未通过 1/1，MP-010`。

## 验收覆盖

- **MP-010 中台实际消耗与供应商回执。** 保留旧 `GET /v2/usage/{usageId}` 的精确响应形状 `{usageId, executionId, assetVersionId, state, quantity}`。新增 `GET /v2/usage/{usageId}/detail`，按单位返回回执与 `measured`、`estimated`、`unknownCount` 汇总，无样本时 `measured`/`estimated` 为 `null`，未知不填零。新增 `POST /v2/executions/{id}/usage-receipts`，要求 media.worker 服务鉴权与执行归属校验，严格拒绝未知字段、重复单位、非法数量与非 null 未知数量。同一回执键或同一 `(provider, providerRequestId, sequence)` 重复投递只落一次，内容一致返回 `duplicate: true`，同键改内容返回 409 `RECEIPT_CONFLICT`。乱序回执按 `sequence` 排序读取但不重复计量，失败、取消或已完成后的迟到回执只记录平台实耗，取消/失败状态保持且不额外结算。并发 4 个重复回执仅 1 个非重复。跨命名空间执行查询返回 404，回执写入返回 403。
- **PL-002 业务仓独占预算账本。** 新增 `budget_accounts`、`pricing_rules`、`pricing_rule_terms`、`budget_reservations`、`ledger_entries` 五张业务表及迁移 `20261224120000_usage_ledger`，均归 `platform/assets` / `assets_app`，与业务任务创建共享现有数据库事务，不向业务仓复制中台账本。新增工作台用量接口：`PUT .../usage/budgets` 设置用户/模型/单位限额，`POST .../usage/pricing-rules` 创建版本化定价规则与单位估算/有理数倍率，`POST .../usage/reversals` 冲正已结算预留，`GET .../usage/summary` 按用户、工作空间、工作台、模型、单位、任务和项目汇总账户、预留、实耗、结算、释放与冲正流水。无预算账户的工作台沿用 BASE-006 旧路径。
- **预留、结算、释放与核对。** 任务创建事务内按每个单位独立估算并 CAS 版本更新账户，`reserved + settled - reversed <= limit`。并发两个任务抢预算仅一个 201，另一个 409 `BUDGET_EXCEEDED`，失败事务不残留任务、预留或流水。调低限额低于已占用返回 409 `BUDGET_LIMIT_BELOW_USED`。成功终态通过中台 `/detail` 的实测合计按单位一次性结算，有理数倍率向上取整，费用与时长分单位，同任务重复对账不重复写入流水或事件。缺少实测、未知或估算实耗保留预留并记录一次 `task.budget_review_required`，补齐全部单位实测后一次性结算。取消、审批拒绝、提交拒绝和执行失败的终态释放预留，释放后的迟到中台结果只保留中台侧记录，不结算业务已释放预留。
- **冲正与幂等。** 仅 `settled` 预留可冲正，金额必须不超过剩余可冲正额，超出返回 409 `REVERSAL_EXCEEDS_SETTLED`，已释放预留返回 409 `RESERVATION_NOT_SETTLED`，不存在预留返回 404 `RESERVATION_NOT_FOUND`。相同幂等键与相同内容重放返回 `replayed: true` 且不增加余额或流水，相同幂等键不同内容返回 409 `LEDGER_IDEMPOTENCY_CONFLICT`。保留原 reserve/settle 流水，只追加 reversal 流水，汇总与账户余额同步反映冲正，全额冲正后再次冲正继续被拒绝。
- **共享边界与合并集成。** 中台仅记录执行与供应商实耗，不决定用户收费，业务仓通过 `/detail` 读取并维护自有预算账本。实际运行中 30 次跨角色越权访问均被拒绝，数据库所有权静态登记与真实迁移/角色授权测试一致。合入 CY-002、CY-009 后同时保留 `library_app`、`gallery_app` 与 `USAGE_OWNERSHIP`，`ownership-tables.mts` 登记全部 44 张表，`roles.mts` 继续由拆分文件导出以维持单文件约束。未新增网页入口，故无页面截图。

## 首败与修复

1. 首次执行新迁移 `20261224120000_usage_ledger` 报 PostgreSQL `42P07 relation already exists`，唯一索引与普通索引经 63 字节截断后名称相同。为 schema 与迁移 SQL 补充显式短 `map:` 索引名并重新生成 Prisma 客户端后迁移、重建与权限测试全部通过。
2. 夹具初始化报 `pricingRule.create Unknown argument userId`，原因为规则行误带用户字段。任务创建随后报 500 `PrismaClientValidationError: ledgerEntry.create Unknown argument pricingRuleId`，原因为预留基础字段被直接展开到流水行。分别拆分规则基础字段、从流水数据剔除 `pricingRuleId` 后通过。首次 API 类型检查另报 `usage-store.ts(312) 'id' does not exist`，改为分支内显式账户查询后通过。
3. 首次 `pnpm architecture --fitness` 报 `newDebt=12`：`usageDetailBodyOf` 复杂度 12、`fixture-usage.mts` 参数 6/7 与函数 91 行、`reserveTerm` 70 行、测试文件 504 行及 4 个超长测试回调、`fixture.mts`/`roles.mts` 超出 400 行。拆分 `usageDetailBodyOf` 辅助解析，抽取 `reserveTerm` 账户占位函数，夹具改用对象参数与分块辅助，将用量所有权登记抽到 `usage-ownership.mts`，批量映射抽到 `usageBatchRows`，并拆分用量测试为两份测试文件加共享 `usage-http-harness.mts`。复跑 `newDebt=0`、可维护性提醒 0。
4. 首次修改运行时数据库集成测试后报 `expected 4 to be 3`（`integration.test.ts:679` 的第二处迁移计数）。把迁移计数更新为 4 后数据库测试 45/45 通过。
5. 运行时新增用量回执测试首次全部 401 `UNAUTHENTICATED`，原因是测试租户常量与配置的 `tenant-storage` 不一致。修正后又出现跨命名空间回执期望 404 与实际 403 `FORBIDDEN` 不一致，按服务所有权校验修正断言后 3/3 通过。
6. 运行时首次 `oxlint` 报 `platform/api/src/execution/http.ts` 导入顺序与内联 type 说明符错误，`oxfmt --check` 报 3 个新改文件格式差异。调整导入并定向格式化后通过。首次运行 `platform/scripts/verify.mjs` 因未构建媒体 Worker 产物在准备阶段失败，构建 `@tongchong/platform-media-worker` 后复跑 10/10 阶段通过。
7. 首次 `pnpm knip` 额外报本票新增的 5 条未使用导出，包括 `reservationEventView`、`ReserveInput`、`UsageUnit`、`UsageTotal`、`LedgerScope`。移除多余导出后，剩余 16 条函数导出与 76 条类型导出均为既有模块债务。
8. 首次尝试架构门禁时工作树缺少 Python 虚拟环境工具，执行 `pnpm python:sync` 同步 43 个锁定包后通过。删除多余导出后一次 `pnpm check` 发现 `budget-lifecycle.ts` 格式差异，定向 `pnpm fix` 后工作区检查通过。
9. 主线程合入已包含 CY-002、CY-009 的 `feature/sunwentong` 时，`package.json`、Nest 模块、Prisma schema、fixture、角色和归属登记同时冲突。合并保留全部现有测试、`GalleryController`/`UsageController`、`library_app`/`gallery_app` 与迁移，将五张用量表登记接入 `ownership-tables.mts`，最终为 44 表、62 条合成记录。合并后重新复跑全部检查并达到上述合并态结果。

## 缺口与边界

- 按用户要求仅执行本地独立提交与 `feature/sunwentong` 合并，未推送、未创建 PR、未部署或派生子线程。
- **严格迁移门禁未通过。** `pnpm migration:gate PL-002` 与 `pnpm migration:gate MP-010` 因本票编号没有已登记迁移样例和适配器而返回非零，未伪造、未跳过，也未宣称完成迁移回归放行。
- **工作区级 `pnpm verify` 被既有 Knip 债务阻断。** 阻断项为仓库既有未改动模块的 16 条未使用函数导出与 76 条未使用类型导出，不属于本次新增。其余检查已在合并态逐项执行并通过，未删除范围外导出或放宽规则来制造通过。
- **形式化模型范围。** `Frame.tla` / `Gate.lean` / `Quota.smt2` 验证的是既有 MP-003 单键受理、放行与额度守恒模型，本次新增的供应商回执接口与业务预算账本未纳入该模型。服务商身份去重、单位估算与账本冲正由真实 HTTP + 临时 PostgreSQL 行为测试覆盖，不等同于形式化证明。
- **环境与真实联调限制。** 本票仅验证合成回执、本机模拟执行器、临时 PostgreSQL 与本机角色隔离，没有连接真实供应商计费、真实 COS、真实模型、付费任务、生产数据库或远端部署，不能证明真实供应商回执格式、真实计费一致性、生产网络与容量表现。后端改动无页面入口，无法提供验证截图。
