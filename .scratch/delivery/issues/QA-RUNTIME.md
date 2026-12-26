# QA-RUNTIME · 【平台新增】跨仓契约与执行器验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV

**签收前置**　CY-006、CY-012、IC-013、IC-014、IC-016、JM-010、MP-005-C、MP-005-I、MP-006-R

先核对基础契约与真实取帧链路。模型、渲染与工作台专属流程按就绪情况分别复验。

**Status:** in-progress

**负责人**　Codex（当前工作树复验，R2 由 Claude Code DeepSeek V4.1 Flash 执行）

**复用核对**　ENG-ENV 和九项签收前置均为 `done`。已核对两仓契约、调用方策略指纹、原版语音入口及 QA-AI、QA-FRAME、ENG-COS 的覆盖范围。R2 镜像、日志与截图保留在 [历史证据目录](../evidence/qa-runtime/r2/)，仅对应当时版本。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-RUNTIME.md、Optisensus/.scratch/delivery/evidence/QA-RUNTIME.md

**检查点**　核心

**核心证据**　evidence/QA-RUNTIME.md

**原任务归属**　QA-RUNTIME、QA-RENDER

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [ ] **QA-RUNTIME**　逐项复核 MP-001～012 的提供方和调用方，按锁定 SDK 在本机和测试环境核对探测、任务、模型、计量与追踪；核对 MP-005-C 的共享模型目录、数据面命名空间隔离与 scope 白名单。
- [x] 旧版本查单可用，失配拒绝，专属执行留业务仓，检查 SCRM、队列和凭据隔离。
- [ ] 用 IC-015、CY-007 和 JM-012 样片核对时间点、旋转和尾帧。核验契约、声明、SDK、错误样例、调用身份和兼容回退。两仓分别提交。
- [ ] **QA-RENDER**　干净 Linux 逐引擎核对中文字体、帧数、时长、音轨、整片重渲染和审批快照。
- [x] 旧审批不放行，非法配方被拒，验证无网无凭据、超时清理及同轨构建差异。
- [x] 核对 Player 与自动渲染许可。分别保留 Hypit 双片段同轨、单片段及分轨结果，未确认的原版差异不得静默修改。

**当前进度（2026-12-26）**　业务仓 `f00bb911` 及复核点 `0503a966`、`1c944b88`、中台 `b1dc0579` 的 `contract:compare` 6/6 一致；最后两笔仅修订 QA-AI 旧测试、测试替身与证据，未改产品源码或契约。MP-005 `0.7.0`、MP-006 `0.5.0` 的 SHA-256 与两仓 pin 一致，完整摘要及复跑命令见[本轮证据](../evidence/QA-RUNTIME.md)。业务缓存和语音幂等键已接入 `policyFingerprint`，本地策略测试 21/21、即梦旋转尾帧与指定段重做 3/3 通过。

**待验**　最终锁版仍需复跑两仓 HTTP 联调、三台样片与隔离 Linux 渲染。历史真实抽检仅覆盖已留证的合成样片，Seedance 提交曾返回 403，HappyWan 一次回读成功但费用未核实。真实 COS 由 [ENG-COS](ENG-COS.md) 单独验收。上游引擎、商业字体及真人资料按授权逐项放行。保留 `in-progress`。
