# MP-COST 逐单核价与供应商实扣

版本　中台 64f7460d、840cfd46，业务 b7de1e62、8cafdeee、cdd96dfe。下列数据来自临时 PostgreSQL 和合成模型回执。中台与业务分组结果单列，双仓整体验收尚在进行。

复跑　中台构建数据库包，运行 `pnpm --dir platform/api exec vitest run src/models-s.test.ts src/models/expected-model.test.ts src/usage.test.ts` 及 `pnpm --filter @tongchong/platform-db test`。业务运行 `pnpm exec vitest run contracts/mp-cost/contract.test.mts apps/api/test/unified-usage-gateway.unit.mts apps/api/test/budgeted-call-failure.unit.mts`、`pnpm contract:compare "$OPTISENSUS_RUNTIME_ROOT/platform"` 和 `pnpm formal`。

结果　中台 API 独立分组 381、416、259 项，最终调整后定向 27/27，数据库 74/74。账单响应增加差额后旧契约拒收，补齐未匹配、计算越界、差额及方向后契约和开发检查 15/15，双仓 10 份摘要一致。业务预算与用量单测 20/20。外部账单导入、真实费用和跨仓总验收未签。

## 可复验的账单

1. 平台管理员在 `POST /v1/models/cost/prices` 按模型、凭据账户、规格、输入类型、计量项和生效时间发布版本 seed-v1。首次设置账户上限，调价使用新版本。生成前用相同调用上下文请求 `POST /v1/models/cost/quote`，以 expectedPriceVersion 防止旧报价按新价派单。
2. 合成 720p 文生视频 5 秒，按每秒 10000 Token 预估。每百万总 Token 65 元，实测 50000 Token 算得 3.250000 元。只按价目指定的单一计量项，逐单套用最低用量后，统一四舍五入到微元。无实测时保留空值。
3. `POST /v1/models/cost/bills` 供平台管理员以 model.admin 权限导入逐单凭证。凭据账户和供应商请求号匹配，账单行 ID 去重。3.100000 元实扣低于计算值 0.150000 元，方向 below，账户只记实扣。只给汇总金额时不能分摊。冲突或无法唯一匹配保留待核。
4. 原主体用 `GET /v1/usage/{usageId}/cost` 查询订单。pending 和 conflict 均禁止返回实扣。confirmed 的零金额合法。正式账单 API 尚未直连供应商。
5. 旧实现出现价目 404、未核微元被结清、缺差额。修复后覆盖并发、调价、换模、迟到、乱序、重试、取消和超时查单。ModelCost.smt2 检查已核单笔在重复回执下余额守恒、缺单保留预留、零实扣释放和上述差额。它不模拟账户并发锁和实扣后新冲突的人工处置。
