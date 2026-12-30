# IC-SKILL-SELECT · 助手选择并使用创作技能

**What to build:** 输入创作需求时选择或移除公共和个人技能，随素材一起带入本轮助手。

**Blocked by:** IC-010、SH-004

**Status:** done

**负责人**　t1g8 · t1fx 集成

**验收证据**　evidence/IC-SKILL-SELECT.md

**交付记录**　[离线验收、复跑与两端截图](../evidence/IC-SKILL-SELECT.md)

**原任务归属**　IC-SKILL-SELECT

**增量覆盖**　IC-010

**产品追溯**　E · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 16](../follow-up/asset-library/README.md)

**复用核对**　原版输入区最多选五个技能。复用系统技能、个人自定义能力和服务端受控工具授权。

**改动边界**　创作输入区与画布助手交接。无需改首页整体布局，不授予技能新的工具权限。

## 验收标准

- [x] 创建个人技能，与公共技能一起选择，重复选择不重复加入，第六个被提示。移除后只发送当前选择。
- [x] 在画布中核对提示、素材和技能一致。切号、技能失效或越权不执行，旧技能不泄露给下一轮。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。
