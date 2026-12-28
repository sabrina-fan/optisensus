# JM-CNY · 即梦 API 人民币预算与网页积分隔离

**What to build:** 即梦 API 渠道直接输入人民币预算，按段显示预计费用、预留、计算费用、实际扣款和剩余额度。原版网页渠道保留积分体验。

**Blocked by:** MP-CNY、JM-009

**签收前置**　MP-COST

**原任务归属**　JM-CNY

**范围决定**　[API 人民币计费](../cny-decision.md)

**Status:** in-progress

**负责人**　t17c 负责 API，t17g 负责 Web，t4r 负责联测

**复用核对**　沿用 c430ea88 的逐段准入和 bbc4c8c8 的积分隔离。人民币费用只认原单实扣。

**写入文件**　Optisensus/apps/api/src/jm/budget-estimate.ts、Optisensus/apps/api/src/jm/budget-settle.ops.ts、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/narration/NarrationBudgetPanel.tsx、Optisensus/.scratch/delivery/evidence/JM-CNY.md

**归属与依据**　Optisensus 负责 JM-009/010 业务接口、预算视图与 UI-006。对照原版生成控制、credit_estimate.py、server.py 和确认稿 598d2f2a。复用已验逐段核额与现有网页积分改动，先核对 c430ea88 的合入情况。与 [MP-COST](MP-COST.md) 按冻结样例并行，最终签收须双仓贯通。

## 验收标准

- [ ] 新建、编辑、费用面板及重开统一按元。输入 100 保存为 100 元，3.2568 不丢精度，0.000001 不显示成免费。空白不偷偷写入默认微元值，1.0000000000000001 在页面和 API 均拒绝且旧值不变。
- [ ] 预算 100 元，预留 5 元时可用 95 元。仅有计算金额 3.25 元时显示待对账并保留预留，实扣确认 3.25 元后可用 96.75 元，无重复扣减。重复回执、重开、并发与重试结果一致。
- [ ] 分段报价 5 元和 3 元，上限 5.01 元且账户充足时可提交首段，剩余额度不足暂停下一段。核验改时长重报价、单段重做、授权撤销、取消恢复及同账户跨项目预算隔离与余额一致性。区分可提交与已对账。
- [ ] 网页渠道沿用原版默认 600 积分和有效报价，积分与人民币不得互换或混账。核对原版授权提示，切换渠道不继承另一渠道预算或授权，API 用户界面无微元文案。
- [ ] 在 ../evidence/JM-CNY.md 留存首败、HTTP 和浏览器回归、双主题窄屏截图、账本副作用与双仓版本。按[验收约定](../guide.md#验收约定)执行 JM-009/010 迁移检查、契约比对、计量形式验证与质量门禁。仅合成回环，不真实派单。
