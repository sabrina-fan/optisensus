# MP-COST 逐单核价与供应商实扣

版本　中台 64f7460d、840cfd46，业务 b7de1e62、8cafdeee、cdd96dfe。下列数据来自临时 PostgreSQL 和合成模型回执。中台与业务分组结果单列，双仓专测在业务 f5eaca11、e0c42797 与中台 e818e38d 复验。

复跑　中台构建数据库包，运行 `pnpm --dir platform/api exec vitest run src/models-s.test.ts src/models/expected-model.test.ts src/usage.test.ts` 及 `pnpm --filter @tongchong/platform-db test`。业务运行 `pnpm exec vitest run contracts/mp-cost/contract.test.mts apps/api/test/unified-usage-gateway.unit.mts apps/api/test/budgeted-call-failure.unit.mts`、`pnpm contract:compare "$OPTISENSUS_RUNTIME_ROOT/platform"` 和 `pnpm formal`。

结果　中台 API 独立分组 381、416、259 项，最终调整后定向 27/27，数据库 74/74。账单响应增加差额后旧契约拒收，补齐未匹配、计算越界、差额及方向后契约和开发检查 15/15，双仓 10 份摘要一致。业务预算与用量单测 20/20。两仓公开接口已完成合成回环，真实供应商账单与费用未验。

## 可复验的账单

1. 平台管理员在 `POST /v1/models/cost/prices` 按模型、凭据账户、规格、输入类型、计量项和生效时间发布版本 seed-v1。首次设置账户上限，调价使用新版本。生成前用相同调用上下文请求 `POST /v1/models/cost/quote`，以 expectedPriceVersion 防止旧报价按新价派单。
2. 合成 720p 文生视频 5 秒，按每秒 10000 Token 预估。每百万总 Token 65 元，实测 50000 Token 算得 3.250000 元。只按价目指定的单一计量项，逐单套用最低用量后，统一四舍五入到微元。无实测时保留空值。
3. `POST /v1/models/cost/bills` 供平台管理员以 model.admin 权限导入逐单凭证。凭据账户和供应商请求号匹配，账单行 ID 去重。3.100000 元实扣低于计算值 0.150000 元，方向 below，账户只记实扣。只给汇总金额时不能分摊。冲突或无法唯一匹配保留待核。
4. 原主体用 `GET /v1/usage/{usageId}/cost` 查询订单。pending 和 conflict 均禁止返回实扣。confirmed 的零金额合法。正式账单 API 尚未直连供应商。
5. 旧实现出现价目 404、未核微元被结清、缺差额。修复后覆盖并发、调价、换模、迟到、乱序、重试、取消和超时查单。ModelCost.smt2 检查已核单笔在重复回执下余额守恒、缺单保留预留、零实扣释放和上述差额。它不模拟账户并发锁和实扣后新冲突的人工处置。

## 双仓回环复验

业务 be87608f 和 025dcc9e 集成于 ed03dec4，中台 e818e38d。两仓先构建，设置 OPTISENSUS_RUNTIME_ROOT 指向已编译的中台工作树，使用本机隔离 Docker 上下文。在业务 apps/api 运行 `node --test --test-timeout=150000 test/qa-model-cost-runtime.test.mts`。临时数据库、服务签名与模型网关实际运行，上游 Seedance 和供应商账单为合成样例。

- 换价后新订单沿用旧版本，中台正确拒绝，业务最初误报 502。加强回归后保留首败，修复状态码和错误说明，复测为 409 PRICE_CHANGED，提示重新核价，模型调用计数仍为 1。缺价或余额不足等明确接单前拒绝释放预留，幂等冲突与结果不明仍待核。
- 预留 3.250000 元，计算 3.250000 元，确认后预留清零，实扣 3.100000 元。并发重复账单不重复记账。改价后新报价 3.500000 元，原单重放未追改。矛盾账单回到待核，中台原预留恢复，不返回已确认金额。异主体读取、错单及用户自行确认均拒绝。
- 双仓专测 1/1，批次 qaload-261228-824296 完成回收。业务用量回归 6/6、图书计费 8/8 分批通过。中台整合前构建内容通过 SDK 27、数据库 74、API 1056、Worker 162 及启停切换演练 11 项，提交后按 e818e38d 重建并核对发布标记。即梦正式业务入口双仓复验另列。

## 报价绑定和即梦回归

- 业务 ca7dc591 绑定原单价目。首轮发现报价金额与预留不符及旧单缺少价目时仍可继续。修复后拒绝新旧价格冲突，旧单无价目提示查询原单。复跑 `pnpm exec vitest run apps/api/test/model-price-binding.unit.mts apps/api/test/budgeted-call-failure.unit.mts apps/api/test/unified-usage-gateway.unit.mts`，23/23。
- 除 Token 外，中台按次计费样例按每 2 单位 0.000001 元计算，最低 3 单位，整单取整得 0.000002 元。数据库 `model-cost.test.ts` 另验大额精度。余数在整单结算时处理。
- 业务 e0c42797、中台 e818e38d 的复跑命令沿用 [JM-CNY](JM-CNY.md)，在同一 Node 命令加入 `test/jm-009-budget-http.test.mts`，共 11/11。批次 qaload-261228-3adbcd、qaload-261228-58592a 均已清理。旧报价 409，签名回环保留计算 3.25 元与实际确认 3.10 元两项，未发生真实费用。
- `pnpm formal`、`pnpm architecture --fitness`、`pnpm check` 和 `pnpm test` 通过。按离线合成范围签收，外部凭证仍需管理员逐单导入。
