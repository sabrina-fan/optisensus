# BASE-007 · 平台实耗、用户预算与结算

**What to build:** 中台记录执行实耗，业务仓独占用户预算与结算。JM-009 只计算分段报价、展示和申请额度，禁止自建账本。

**Blocked by:** BASE-006

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（`base-007` 工作树续接执行）

**验收证据**　evidence/BASE-007.md

**复用核对**　已复用 BASE-006 的任务创建事务、任务事件、审批/取消/失败终态、对账与 MP-003 客户端/模拟器结构，复用 `@optisensus/database` 的 `assets_app` 运行角色与合成夹具；业务仓只新增自有预算、定价预留与账本表，通过 MP-003 `/detail` 获取中台实测汇总，未复制中台账本；中台沿用既有执行与尝试表扩展供应商回执明细，不做用户收费决策。

**写入文件**　Optisensus/apps/api、Optisensus/infrastructure/database、Optisensus/tools/dev/ownership.json、Optisensus/.scratch/delivery、tc-agent-runtime/platform/api、tc-agent-runtime/platform/database

**原任务归属**　BASE-007、MP-010、PL-002

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**MP-010 总要求**　中台范围为「按请求记录共用任务实际消耗与供应商回执」。业务仓范围为「记录专属任务消耗，保留用户预算、定价和结算规则」。完整记录，付费前核对。

**PL-002 总要求**　汇总资源消耗，按工作台命名空间单独记录计量单位、预留与结算。视频 API 费用和渲染时长分单位记录。

## 验收标准

- [x] [BASE-007](../../foundation/issues/07-usage.md)　用同一合成任务分别核对用户账本和执行资源记录。逐条核对链接内原验收标准。
- [x] **MP-010**　按请求号核对一次成功、失败重试和已取消的资源记录，区分实测、估算和未知。
- [x] 重复或乱序回执不重复计量，供应商费用与计算时长分单位。
- [x] **PL-002**　按用户、空间、工作台、模型与任务查看预留、实耗、结算和释放。
- [x] 并发超额只批准预算内任务，重复冲正不增余额。
