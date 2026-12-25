# FRAME-05 · 【CY·Studio】续签、取消与撤权

**What to build:** 先验证 08 续签及 10 取消，再执行 09 撤权。仅维护 CY 操作与状态显示，授权和账本由基础能力处理。

**Blocked by:** FRAME-03、FRAME-04

**Status:** done

**验收证据**　evidence/FRAME-05.md

**原任务归属**　CY-007/08、CY-007/10、CY-007/09

**执行范围**　业务仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] [CY-007/08](../../cy-007-frame/issues/08-renew-access.md)　CY 用户在权限有效时自动恢复访问，终态失败由本人手动重试。Optisensus 的 SH-003 协调 tc-agent-runtime 的 MP-002～004。逐条核对链接内原验收标准。
- [x] [CY-007/10](../../cy-007-frame/issues/10-cancel-and-settle.md)　CY 用户能核实终态和预留释放。Optisensus 的 SH-003、素材持有与账本对照 tc-agent-runtime 的 MP-002～004 记录。逐条核对链接内原验收标准。
- [x] [CY-007/09](../../cy-007-frame/issues/09-access-revocation.md)　CY 合法成员可查看本单，越权者不能读图、收事件或取消。Optisensus 的 SH-002/003 和 tc-agent-runtime 的 MP-001～004 分别验证权限。逐条核对链接内原验收标准。
