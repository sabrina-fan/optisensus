# MP-COST · 模型用量计费与供应商账单对账

**What to build:** 生成前能看预计费用，生成后能查实际用量、计算金额和供应商确认的扣款。缺少扣款依据时显示待对账。

**Blocked by:** MP-CNY

**原任务归属**　MP-COST

**范围决定**　[API 人民币计费](../cny-decision.md)

**Status:** in-progress

**负责人**　t4r 与 t17b

**复用核对**　复用统一用量、调用人授权和预算预留。计价与逐单凭证区分处理，见 [分组记录](../evidence/MP-COST.md)。

**写入文件**　tc-agent-runtime/platform/database/src/model-cost.ts、tc-agent-runtime/platform/api/src/models/http.ts、Optisensus/apps/api/src/model-cost.ts、Optisensus/apps/api/src/budget-model-cost.ts、Optisensus/tools/formal/ModelCost.smt2、Optisensus/.scratch/delivery/evidence/MP-COST.md

**归属与依据**　承接 MP-005 和 JM-009。tc-agent-runtime 负责价目、用量、账单匹配和计量，Optisensus 消费统一结果。先跑通 Seedance 视频，IC、CY、JM 同类调用共用规则。与 JM-CNY 并行，沿用 MP-CNY 样例和契约。

## 验收标准

- [ ] 提交前按模型、规格、输入类型、生效时间及适用计费单位核价，记录价格版本与预留依据。参数变化重新报价，缺价或额度不足不派单。价格更新不追改历史订单。
- [ ] 用合成回执验证每百万 Token 65 元、计费用量 50000 Token 得 3.25 元。按供应商规则选择计量项，避免总量与分项重复计算。覆盖阶梯或最低用量、非 Token 计价和小数边界，记录舍入时点与规则。无可用用量时保留未知。
- [ ] 计算金额单列。只有可核验且同账户、同订单、同币种的实扣回执或账单才确认扣款。支持账单自动匹配和差额追溯，计算 3.25 元、实扣 3.10 元时最终只扣 3.10 元。无逐单依据、金额冲突或仅有汇总账单时保留待核，禁止猜测分摊。明确区分零费用与费用未知。
- [ ] 通过公开接口验证迟到、乱序、重复、并发、超时恢复、取消及跨主体错单，预留只处理一次，费用未知不冒充已结清。无供应商账单接口时记录真实限制与可用的账单导入路径，模拟结果单列。
- [ ] 在 ../evidence/MP-COST.md 留存价目版本、合成回执、账本前后值、首败与复测。执行双仓回环、契约比对、计量形式验证及架构质量门禁。按[验收约定](../guide.md#验收约定)分报离线和真实联调，外联及付费另行授权。
