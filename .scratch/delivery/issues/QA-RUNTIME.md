# QA-RUNTIME · 【平台新增】跨仓契约与执行器验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV

**签收前置**　CY-006、CY-012、IC-013、IC-014、IC-016、JM-010、MP-005-C、MP-005-I、MP-006-R

先核对基础契约与真实取帧链路。模型、渲染与工作台专属流程按就绪情况分别复验。

**Status:** in-progress

**负责人**　Claude Code DeepSeek V4.1 Flash（`qa-runtime` 工作树）

**复用核对**　已核对 `AGENTS.md`、`docs/Optisensus.md` 第 13、16～18 章、`docs/to-do-list.md`、全部 `MP-*` 与 `ENG-RIGHTS` 证据及 `references/` 只读边界；复用 `contract:compare`、`pnpm test:contract`、临时 PostgreSQL/Redis 容器夹具、进程内模拟供应商/本地 COS 模拟器与 `tools/dev/integration.mts` 两批隔离联调，并定向复跑业务与平台测试。未修改共享文档、其他工单、`references/` 或只读 `tc-agent-runtime`。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-RUNTIME.md、Optisensus/.scratch/delivery/evidence/QA-RUNTIME.md、Optisensus/.scratch/delivery/evidence/qa-runtime

**检查点**　核心

**核心证据**　evidence/QA-RUNTIME.md

**原任务归属**　QA-RUNTIME、QA-RENDER

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [ ] **QA-RUNTIME**　逐项复核 MP-001～012 的提供方和调用方，按锁定 SDK 在本机和测试环境核对探测、任务、模型、计量与追踪；核对 MP-005-C 的共享模型目录、数据面命名空间隔离与 scope 白名单。
- [ ] 旧版本查单可用，失配拒绝，专属执行留业务仓，检查 SCRM、队列和凭据隔离。
- [ ] 用 IC-015、CY-007 和 JM-012 样片核对时间点、旋转和尾帧。核验契约、声明、SDK、错误样例、调用身份和兼容回退。两仓分别提交。
- [ ] **QA-RENDER**　干净 Linux 逐引擎核对中文字体、帧数、时长、音轨、整片重渲染和审批快照。
- [ ] 旧审批不放行，非法配方被拒，验证无网无凭据、超时清理及同轨构建差异。
- [ ] 核对 Player 与自动渲染许可。分别保留 Hypit 双片段同轨、单片段及分轨结果，未确认的原版差异不得静默修改。

**阻塞说明**　QA-RENDER 受 `evidence/ENG-RIGHTS.md` 七类许可/授权当前均为「未放行」阻塞，干净 Linux 逐引擎、中文字体及 Hypit/Remotion/Popost/Player 许可验收未执行；本轮也没有真实 COS、真实模型供应商或付费任务联调。另发现平台媒体 Worker 超时/取消竞态（`tc-agent-runtime/platform/workers/media/src/engine/read-cache.ts:528`）与根 `pnpm test` 的 2 项既有 Python 文档夹具失败，需主线程另行处理。已验证命令、脱敏记录与缺口见 `evidence/QA-RUNTIME.md`；全部验收项均有真实证据前保持 `in-progress`，不勾选全部验收项、不改为 `done`。
