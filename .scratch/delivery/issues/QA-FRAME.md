# QA-FRAME · 【CY·Studio】取帧跨机验收

**What to build:** 只做跨机验收和 CY-007 迁移样例统一登记。后续批注和改片由 CY-007 提供增量用例，QA-CY 复核完整编号。本轮无真实 COS，使用中台本地 COS 文件系统模拟器验证跨机链路与清理，不得宣称已验证真实 COS。

**Blocked by:** ENG-ENV、FRAME-02、FRAME-05、MP-009

**Status:** ready-for-agent

**原任务归属**　CY-007/11

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

在 tools/migration/cases.json 登记 CY-007 的取帧样例，scope 为 frame。单项通过仍须阻断完整编号。

- [ ] [CY-007/11](../../cy-007-frame/issues/11-web-reconciliation.md)　CY 剪辑者在 Windows 和 macOS 重开网页仍能核对原版本、时间、附件及历史。Optisensus 的 CY、SH-002/003 与 tc-agent-runtime 的 MP-001～004 联合验收。逐条核对链接内原验收标准。
