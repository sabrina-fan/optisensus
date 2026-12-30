# IC-VIDEO-FRAMES · 首尾帧控制与复验

**What to build:** 核对从画布指定、交换、清除首尾帧到视频任务回读的完整路径，按差异补齐。

**Blocked by:** IC-003、IC-008

**Status:** ready-for-agent

**原任务归属**　IC-VIDEO-FRAMES

**增量覆盖**　IC-003、IC-008

**产品追溯**　画布第二批 D3 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　沿用 canvas-node-plan.ts 的帧角色与 mp-005-video-preflight.ts 的模式判断，不另设帧引用协议。

**改动边界**　只补本票场景，保留既有操作入口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [ ] 分别核验仅首帧、首尾帧和交换后重开，按模型能力比对角色、素材版本、模式与提交顺序。
- [ ] 尾帧单独输入、重复、断连、撤权或与其他参考互斥时依契约处理，不丢帧或错误换位。已有等价路径仅补证据。
- [ ] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。
