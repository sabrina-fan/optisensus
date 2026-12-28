# QA-RUNTIME · 【平台新增】跨仓契约与执行器验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV

**签收前置**　CY-006、CY-012、IC-013、IC-014、IC-016、JM-010、MP-005-C、MP-005-I、MP-006-R

先核对基础契约与真实取帧链路。模型、渲染与工作台专属流程按就绪情况分别复验。

**Status:** done

**验收证据**　evidence/QA-RUNTIME.md

**签收范围**　[第 23 节](../evidence/QA-RUNTIME.md#23-同机隔离联验与逐引擎复验)补齐同版测试环境和逐引擎检查。测试环境为同一宿主上的独立 Colima Linux。异机同版部署、生产沙箱、外部存储、供应商实扣和上游许可另验。以下早期轮次的状态仅代表各自版本。

**负责人**　Codex（当前工作树复验，R2 由 Claude Code DeepSeek V4.1 Flash 执行）

**复用核对**　ENG-ENV 和九项签收前置均为 `done`。已核对两仓契约、调用方策略指纹、原版语音入口及 QA-AI、QA-FRAME、ENG-COS 的覆盖范围。R2 镜像、日志与截图保留在 [历史证据目录](../evidence/qa-runtime/r2/)，仅对应当时版本。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-RUNTIME.md、Optisensus/.scratch/delivery/evidence/QA-RUNTIME.md

**检查点**　核心

**核心证据**　evidence/QA-RUNTIME.md

**原任务归属**　QA-RUNTIME、QA-RENDER

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-RUNTIME**　逐项复核 MP-001～012 的提供方和调用方，按锁定 SDK 在本机和测试环境核对探测、任务、模型、计量与追踪；核对 MP-005-C 的共享模型目录、数据面命名空间隔离与 scope 白名单。
- [x] 旧版本查单可用，失配拒绝，专属执行留业务仓，检查 SCRM、队列和凭据隔离。
- [x] 用 IC-015、CY-007 和 JM-012 样片核对时间点、旋转和尾帧。核验契约、声明、SDK、错误样例、调用身份和兼容回退。两仓分别提交。
- [x] **QA-RENDER**　干净 Linux 逐引擎核对中文字体、帧数、时长、音轨、整片重渲染和审批快照。
- [x] 旧审批不放行，非法配方被拒，验证无网无凭据、超时清理及同轨构建差异。
- [x] 核对 Player 与自动渲染许可。分别保留 Hypit 双片段同轨、单片段及分轨结果，未确认的原版差异不得静默修改。

**历史进度（2026-12-26，R3）**　业务仓 `a6b264aa`、中台 `b1dc0579` 的 `contract:compare` 6/6 一致；MP-005 `0.7.0`、MP-006 `0.5.0` 的 SHA-256 与两仓 pin 一致。洁净 Linux 镜像 `optisensus-qa-runtime-r3:a6b264aa` 从当前锁版构建，`references=0`；`--network none` 离线套件 92/92、HTTP 四组 28/28、探针 10/10 检查项全部通过。首败均定位为验证容器显式驱动、PID 1 回收与 Docker CLI 挂载，补齐验证环境后复跑通过，未修改或放宽产品断言。离线套件 `render-process` 超时测试证实产品已 SIGKILL 整个进程组，未启用 `--init` 时子进程为 `Z (zombie)`，启用容器 init 后通过。完整产物、首败与复跑命令见[本轮证据](../evidence/QA-RUNTIME.md)及 [R3 证据目录](../evidence/qa-runtime/r3/)。业务缓存和语音幂等键已接入 `policyFingerprint`，本地策略测试 21/21、即梦旋转尾帧与指定段重做 3/3 通过。

**历史进度（2026-12-27，R4/R5）**　R4/R5 三项本地可复现阻断已按根因关闭：提交超时是否补交严格服从请求重试策略，取消补偿耗尽后受 outbox 次数约束，中台异步视频调用在崩溃后转为可查的未知态。业务最终 `pnpm verify`、`pnpm affected`、`pnpm architecture --fitness`、`pnpm formal`、`pnpm test`、`pnpm test:containers` 全部退出 0，MP-004 与 IC-013 严格迁移门禁零差异。任务调度、取消补偿、Worker 恢复与迟到查单定向回归 `60/60`，Hypit 正式流程 `3/3`，权限浏览器套件 `6/6`。中台 `pnpm --dir ../tc-agent-runtime platform:verify` 退出 0，脚本 29、SDK 18、数据库 66、API 878、媒体 Worker 136，合计 `1127` 项通过，并在本轮额外修复半毫秒时间戳舍入与 VFR 密集帧丢失两项真实缺陷。详见[最终收口证据](../evidence/QA-RUNTIME.md#8-2026-12-27-最终本地复验与三项阻断关闭)。

**R5 待验**　真实身份、权限与远端队列，真实模型和语音质量，独立深度与 VAD，Langfuse/OTLP，远端容量及真实 COS 仍未在当前环境闭环。真实 Seedance/HappyWan 档案、费用与许可，上游 Hypit/Popost/Remotion、商业字体及真人资料继续按授权逐项放行。保留 `in-progress`。

**R6 独立复验（2026-12-26 PST）**　保持 `in-progress`。复现并修复 MP-003 / MP-004 在途请求被并发查单 204 误判为断连的重复提交。双 API 实测由 2 次 POST 降至 1 次，崩溃接管后同键仍只生成一个执行。修复前业务 93/93，修复后定向 54/54，中台 80/80、SDK 18/18，双仓本机联调和重复清理通过。真实服务、容量与授权待验。详见[本轮证据第 9 节](../evidence/QA-RUNTIME.md)。

**本轮复验**　见[三台末帧、成品清理、独立执行器与双实例](../evidence/QA-RUNTIME.md#10-本机双仓与独立执行器复核)。本机 2 轮各 4/4，十份成片及 141 项 Linux 测试通过，追加挂载修正后 root 和降权各 14/14。七份契约已联检，MP-006 为 0.5.1。保留远端与授权待验，不以本机结果代签。

**历史 HEAD 本地复验（2026-12-27）**　业务 `367a2c7c`、中台 `9057a581` 的七份契约 7/7 一致，平台 SDK 20/20，MediaKit 双仓本机回环 1/1，深度网页逐帧用例 23/23。补齐仓库默认 Python 解释器、Vite 开发依赖、动态测试入口和 3 个内部导出，`pnpm knip`、`pnpm check`、容器数据库与无网渲染 Docker 套件通过。`pnpm verify` 在既有 `python:types` strict 债处阻断，本轮未改检查预期。继续保留 `in-progress`。

**远端只读复验（2026-12-27）**　业务 `b1cccf38`，线上中台 `9057a5818b2f`。API 与媒体 Worker 就绪，已核对鉴权拒绝、6 个发布档案和历史队列汇总。线上使用本地存储，真实 COS 缺 CAM 权限。业务测试 JWT、线上有状态流程及并发容量仍待验。中台 `7a962951` 修正百炼非法档案发布断言，全量通过。契约 7/7，业务隔离 75/75，总门禁阻于 python:types。保持 `in-progress`，不放行 QA-FINAL。详见[第 12 节](../evidence/QA-RUNTIME.md#12-远端只读与同版隔离复验2026-12-27)。
