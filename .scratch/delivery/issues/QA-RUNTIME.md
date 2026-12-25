# QA-RUNTIME · 【平台新增】跨仓契约与执行器验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV

**签收前置**　CY-006、CY-012、IC-013、IC-014、IC-016、JM-010、MP-005-C、MP-005-I、MP-006-R

先核对基础契约与真实取帧链路。模型、渲染与工作台专属流程按就绪情况分别复验。

**Status:** in-progress

**负责人**　Claude Code DeepSeek V4.1 Flash（`qa-runtime-r2` 工作树）

**复用核对**　R2 在 `/Users/tongchong/Desktop/worktrees/optisensus/qa-runtime-r2`（分支 `work/qa-runtime-r2`，基线 `10725fd1fd21bb6f208081a666c9be05f1affc90`）执行；已核对 `AGENTS.md`、`.scratch/delivery/guide.md`、`docs/Optisensus.md` 第 13～18 章、原 QA-RUNTIME/QA-RENDER 验收标准、MP-001～012 与 ENG-CACHE/ENG-RIGHTS/CY-006/CY-012/IC-013/IC-014/IC-016/JM-010/MP-005/MP-006 工单与证据；`references/` 严格只读，`tc-agent-runtime` 只读未修改，未连接真实 COS/供应商或付费任务。本轮实际建立洁净 Linux 容器镜像并执行可用引擎、沙箱与许可门禁验证，复跑契约对照（当前平台 HEAD `a4883bf21dbd18b2693d3eb3331c909805aa4ad6` 使 MP-005 契约失配，见证据），复跑平台与业务定向测试。未修改共享文档、其他工单或 `references/`。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-RUNTIME.md、Optisensus/.scratch/delivery/evidence/QA-RUNTIME.md、Optisensus/.scratch/delivery/evidence/qa-runtime/r2（探针脚本与脱敏证据）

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

**阻塞说明**　R2 已按实际许可边界收窄并在洁净 Linux 实测洁净室/自研可用引擎：FFmpeg/FFprobe 与受控 Chromium、洁净室 Hypit 兼容实现（`hypit.export@1` / `@hypit/hypit 0.3.8 CLI surface` / `internalUseOnly`）、自研 `self` Popost 引擎，以及受门控的 `internal-popost` 兼容适配器门禁测试均通过（隔离镜像 `optisensus-qa-runtime-r2:base-10725fd1`，Ubuntu 26.04.1、Node v26.14.0、FFmpeg/ffprobe 8.0.1、Chromium 161.0.8219.4；`--network none` 离线 89/89，HTTP 组 1/1、5/5、12/12、10/10）。上游 Hypit 0.3.8、上游 Popost 4.6.28、Remotion Player 4.0.484、Remotion 自动渲染 4.0.484、商业字体仍保持阻断且未运行；`internal-popost` 测试中的批准为合成门控验证，不代表书面放行。仍然存在以下精确剩余项，故保持 `in-progress`：① 平台只读 HEAD 已推进到 `a4883bf21dbd18b2693d3eb3331c909805aa4ad6`（其中 `e21e5cf28f75e71282fdb9f8a8b7a7e76f524c66` 更新 MP-005 契约），业务基线 `10725fd1` 仍固定旧哈希：`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform` 在 MP-002/MP-003/MP-003-V2/MP-003-V3 通过后，对 MP-005 断言失败（实际 `61be352796ef7f14de2fcb00eec9ed8a5c938c3f5bb2073df35abba58426baf8`，期望 `013a86fb60e54cd35df42db878b3e1124596e2b4564f4d49166550637c3afe5d`）；MP-006 直接哈希仍一致。需业务同步 MP-005 契约并复跑契约对照与相关业务测试后才能关闭跨仓契约项。② 无真实腾讯云 COS，仅本地 COS 文件系统模拟器；无真实 Seedance/模型供应商/付费任务（需 JM 工作台 + MP-005/MP-010 + 项目负责人授权与凭据、计费安排）。③ 上游 Hypit/Popost 的书面授权（无限画布业务仓 + 项目负责人；采购/法务待定）、Remotion Player/自动渲染的免费资格或 Company License 与遥测/用量确认（负责人待定）、商业字体授权（各工作台/镜像负责人 + 项目负责人）、真人资料授权（JM-002/008 + 项目负责人/法务）均未取得，相关引擎与字体不得运行或伪造通过。④ 旧 `policyFingerprint` 仍只在 `packages/storage-driver` 及测试中，未接入业务缓存路径，未计为通过；历史平台媒体 Worker 竞态修复（`ab3aa290`）与上一轮联调结果仅作历史记录，R2 未重跑真实跨仓 HTTP 联调。已验证命令、首败/复跑、脱敏日志与截图见 `evidence/QA-RUNTIME.md` 及 `evidence/qa-runtime/r2/`；全部验收项均有真实证据前不勾选全部、不改为 `done`。
