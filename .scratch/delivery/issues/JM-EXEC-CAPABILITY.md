# JM-EXEC-CAPABILITY · 预留用户本机执行能力契约

**What to build:** 用离线替身验证未来本机执行能力的接入点，未配置时现有模型渠道照常工作。

**Blocked by:** JM-001、MP-005、BASE-006

**Status:** ready-for-agent

**原任务归属**　JM-EXEC-CAPABILITY

**增量覆盖**　SH-003、MP-005

**产品追溯**　M · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 21](../follow-up/asset-library/README.md)

**复用核对**　按[即梦适配规划](../../jimeng-adapter/spec.md)核对已有的受管 jimeng-hub、模型 API 和 MP-005 契约。受管节点与用户自有电脑分别识别。

**改动边界**　先证明现有能力能否表达目标。仅补缺失的契约与测试，不实现本机客户端、登录、安装、真实任务或不可用按钮。

## 验收标准

- [ ] 验证能力发现、任务关联、提交、查询、取消、结果回传和断线恢复。对不支持取消的渠道返回真实能力。
- [ ] 同键重放和状态不明时查回原单，不自动跨渠道重投或重复计费。现有供应商档案不变，跨仓只经已核对的 SDK。
- [ ] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。
