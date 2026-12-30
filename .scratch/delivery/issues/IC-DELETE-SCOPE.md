# IC-DELETE-SCOPE · 确认后删除选中或全部画布

**What to build:** 用户在画布列表选择删除范围，核对实际数量后二次确认，看到逐项结果。

**Blocked by:** IC-001、IC-ARCHIVE-MULTI

**Status:** ready-for-agent

**原任务归属**　IC-DELETE-SCOPE

**增量覆盖**　IC-001

**产品追溯**　02 A · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 12](../follow-up/asset-library/README.md)

**复用核对**　原版画布管理页有删除选中、删除全部。复用单画布权限和版本校验。

**改动边界**　复用 IC-ARCHIVE-MULTI 的列表选择状态，仅负责删除确认及失败反馈，不涉及清空节点。

## 验收标准

- [ ] 三选二先取消再确认，未选项不变。全部删除显示范围和数量，确认后新增画布不受影响。
- [ ] 核对只读、跨工作空间、版本变化、部分失败和重试。失败项不能显示已删除，重复操作不连带清除资产。
- [ ] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

**负责人**　t1g1

**验收证据**　evidence/IC-DELETE-SCOPE.md

**交付记录**　按确认时的画布和版本逐项删除。取消、部分失败重试、变版与新增保护已离线通过，待组合签收。
