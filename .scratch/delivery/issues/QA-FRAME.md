# QA-FRAME · 【CY·Studio】取帧跨机验收

**What to build:** 只做跨机验收和 CY-007 迁移样例统一登记。后续批注和改片由 CY-007 提供增量用例，QA-CY 复核完整编号。本轮无真实 COS，使用中台本地 COS 文件系统模拟器验证跨机链路与清理，不得宣称已验证真实 COS。

**Blocked by:** ENG-ENV、FRAME-02、FRAME-05、MP-009

**Status:** in-progress

**负责人**　Claude Code（本工作树 `work/qa-frame-2`）

**复用核对**　已只读核对 `references/` 取帧交互与回归依据、MP-003 契约 `0.2.0`/v3 探测 `0.3.0`、既有 FRAME-02/03/05 取帧页与任务对账实现、本地 Postgres/ffmpeg/Playwright 测试夹具及 CY-007 迁移门禁。上一轮复用现有 frame-studio 网页/API、`assets-platform-stub` 内存桩与旧样例；本轮改为复用现有 frame/web 测试支撑与真实公开业务 API/Web，连接已核验的真实远端中台 `https://airesp.tongchongpet.cn/platform-api`（版本 `0.1.0`，commit `ff502db5c94e396c38977f3d84125617dc2ee9a1`，releaseId `ff502db5c94e`）及其本地 COS 文件系统模拟目录（**不是真实 COS**），仅在测试侧新增远端身份/平台/代理/服务/流程/41 点/联合验证/取消脚本与必要生产修复；未重造平台服务、未修改共享 `docs/`、其他 QA 票、`tc-agent-runtime` 或 `references/`，未修改远端 `/data/tc-ai` 配置、Nginx、现有中台或 SCRM 服务，未复制或运行 `references/`，未使用真实 COS、生产凭据、付费任务或真实人物素材。

**写入文件**　Optisensus/tools/migration/cases.json、Optisensus/tools/migration/targets/CY-007.mts、Optisensus/apps/api/src/frame-output-write.ts、Optisensus/apps/api/src/task-media-observation.ts、Optisensus/apps/api/test/support/mp-003-simulator-storage.mts、Optisensus/apps/api/test/support/frame-studio-platform-http-proxy.mts、Optisensus/apps/web/test/qa-frame-remote.spec.mts、Optisensus/apps/web/test/support/qa-frame-remote-api.mts、Optisensus/apps/web/test/support/qa-frame-remote-identity.mts、Optisensus/apps/web/test/support/qa-frame-remote-platform.mts、Optisensus/apps/web/test/support/qa-frame-remote-proxy.mts、Optisensus/apps/web/test/support/qa-frame-remote-services.mts、Optisensus/apps/web/test/support/qa-frame-remote-preview.mts、Optisensus/apps/web/test/support/qa-frame-remote-evidence.mts、Optisensus/apps/web/test/support/qa-frame-remote-flow.mts、Optisensus/apps/web/test/support/qa-frame-remote-steps.mts、Optisensus/apps/web/test/support/qa-frame-remote-41.mts、Optisensus/apps/web/test/support/qa-frame-remote-41-support.mts、Optisensus/apps/web/test/support/qa-frame-remote-joint.mts、Optisensus/apps/web/test/support/qa-frame-remote-joint-support.mts、Optisensus/apps/web/test/support/qa-frame-remote-joint-media.mts、Optisensus/apps/web/test/support/qa-frame-remote-business-cancel.mts、Optisensus/apps/web/test/support/qa-frame-reopen-flow.mts、Optisensus/apps/web/test/qa-frame-reopen.spec.mts、Optisensus/apps/web/test/support/qa-frame-reopen-ui.mts、Optisensus/apps/web/test/support/qa-frame-reopen-evidence.mts、Optisensus/apps/api/test/support/frame-studio-ffmpeg.mts、Optisensus/apps/api/test/support/frame-studio-ffmpeg-clip.mts、Optisensus/apps/web/test/support/frame-studio-web-services.mts、Optisensus/.scratch/delivery/issues/QA-FRAME.md、Optisensus/.scratch/delivery/evidence/QA-FRAME.md、Optisensus/.scratch/delivery/evidence/qa-frame/remote-41-points.json、Optisensus/.scratch/delivery/evidence/qa-frame/remote-cancel.json、Optisensus/.scratch/delivery/evidence/qa-frame/remote-joint.json、Optisensus/.scratch/delivery/evidence/qa-frame/remote-cleanup.json、Optisensus/.scratch/delivery/evidence/qa-frame/reconciliation-remote.json、Optisensus/.scratch/delivery/evidence/qa-frame/remote-mac-flow.json、Optisensus/.scratch/delivery/evidence/qa-frame/windows-remote.json

**原任务归属**　CY-007/11

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**检查点**　重开

**重开证据**　evidence/QA-FRAME.md

## 验收标准

在 tools/migration/cases.json 登记 CY-007 的取帧样例，scope 为 frame。单项通过仍须阻断完整编号。

- [ ] [CY-007/11](../../cy-007-frame/issues/11-web-reconciliation.md)　CY 剪辑者在 Windows 和 macOS 重开网页仍能核对原版本、时间、附件及历史。Optisensus 的 CY、SH-002/003 与 tc-agent-runtime 的 MP-001～004 联合验收。逐条核对链接内原验收标准。

**进度（2026-12-25）**　已登记 5 条 `scope: "frame"` CY-007 样例（旋转样例探针输入已对齐 v3 契约的展示方向尺寸）；`pnpm migration:gate CY-007` 退出 0（4 个 migration 测试通过、原版 16 条样例通过、新版一致 3/78、待定 4）。已在 macOS 通过真实业务 Web/API + 真实远端 platform-api/本地 COS 模拟目录完成：旋转 90° 与非零首 PTS 225000 的网页取帧、输出登记、JPEG 720×1280/1280×720 校验、附件标记、`page.reload()` 重开历史和已有素材版本核对；错摘要失败单不登记不产图、预留释放零结算；60 秒旧预览链接实测 GET/Range 过期 410、刷新复用同摘要且不重执行、撤权后 410；真实远端 v3 探测/取帧/取消/续签/存储授权与持有联合验证 38/38；业务 API 取消单事件、释放与清理清单对账。Windows `sunlan` 无头 Chromium 实测登录、历史 3 单、旋转/非零/失败历史重开与已有素材版本核对通过；41 个原版组件点逐项表完成（39 可表示点执行 38 成功、38 请求帧匹配、2 非精确 tick 未提交、1 末点无法确认拒绝猜帧）。证据见 [QA-FRAME](../evidence/QA-FRAME.md) 与 `evidence/qa-frame/`。

**阻塞（保持 in-progress，不勾选）**　完整 CY-007/11 验收尚未全部满足：

1. **真实远端用量回执缺口。** 远端版本 `0.1.0/ff502db5c94e` 对成功帧执行的 `GET /v2/usage/{usageId}/detail` 返回 `state="settled"`、`quantity=1`、`receipts=[]`、`totals[].measured=null/estimated=null`，媒体 worker 未产生实测用量回执；业务按既有策略记录 `task.budget_review_required`（`reason="measured_usage_missing:compute_ms"`），两条成功单预留仍为 `reserved`、`settledAmount=0`、无 `task.budget_settled`（账户合计 reserved 2600 / settled 0），无法在现有边界内验收“成功单用量凭证与结算”。错误摘要单预算正常 released、零结算。未修改 `tc-agent-runtime` 或远端服务，也未在业务侧虚填用量；需中台/worker 补齐用量回执或由产品明确缺实测时的结算策略。
2. **41 点差异/边界。** CFR24 0.04166 与 0.04167 精确秒映射到 timebase 1/12000 非整数 tick，记录 `TIME_NOT_REPRESENTABLE` 未提交；VFR-offset 0.709 因真实 probe `endConfirmed=false`（`duration_mismatch`）返回 `POINT_UNDECIDABLE` 未出图（原版实截帧 3）；CFR24 精确边界 1/24 新系统取帧 1，原版浏览器回读取帧 0（请求帧列均为 1）。已逐项记录，不写成全部 41 点通过。
3. **其余未覆盖/既定边界。** 真实 COS 未验证（本轮为远端 platform-api 本地 COS 文件系统模拟目录，非真实 COS）；真实远端未注入盘满、确认取消后迟到对象、业务侧自动续签/丢回执重启（仅离线回归覆盖或仅接口级续签/取消验证）；Windows 仅验证 win32 Chromium 浏览器客户端，服务/临时数据库托管 macOS；SH-002/003 仅验证与取帧相关的读授权/Range/写授权/持有/清理清单边界，未宣称完成全部素材中心/其他工作台专项。
