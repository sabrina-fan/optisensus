# FRAME-04 · 【CY·Studio】提交、断线查单与幂等恢复

**What to build:** 先按 05 提交，再按 07 验证断网和重启。预置片源，调用 BASE-006 的查单和 BASE-007 的预留，不重建任务队列。

**Blocked by:** BASE-007

**Status:** done

**验收证据**　evidence/FRAME-04.md

**原任务归属**　CY-007/05、CY-007/07

**执行范围**　业务仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] [CY-007/05](../../cy-007-frame/issues/05-submit-and-resume.md)　CY 用户附上当前帧后能按业务号恢复进度。Optisensus 的 SH-002/003 管引用和任务，tc-agent-runtime 的 MP-001～004 管受理与执行。逐条核对链接内原验收标准。
- [x] [CY-007/07](../../cy-007-frame/issues/07-recover-original.md)　CY 用户连点、断网或重启后找回原单，无法确认时看到待核对。Optisensus 的 SH-003 和账本与 tc-agent-runtime 的 MP-003/004 核对次数。逐条核对链接内原验收标准。
