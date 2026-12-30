# IC-BOARD-CLEAR · 清空当前画布并恢复

**What to build:** 确认清空节点后可以恢复此前的画布内容。

**Blocked by:** IC-002

**Status:** ready-for-agent

**原任务归属**　IC-BOARD-CLEAR

**增量覆盖**　IC-002

**产品追溯**　B · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 13](../follow-up/asset-library/README.md)

**复用核对**　复用现有画布撤销、历史状态和文档版本。

**改动边界**　画布编辑命令、确认和恢复。禁止删除画布项目或素材原件。

## 验收标准

- [ ] 先取消再清空，恢复后核对节点、连线、分组和媒体引用。保存重开结果一致。
- [ ] 只读角色无法执行，其他画布不受影响，旧版本冲突不静默覆盖。
- [ ] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。
