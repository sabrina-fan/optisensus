# QA-FRAME · 【CY·Studio】取帧跨机验收

**What to build:** 只做跨机验收和 CY-007 迁移样例统一登记。后续批注和改片由 CY-007 提供增量用例，QA-CY 复核完整编号。本轮无真实 COS，使用中台本地 COS 文件系统模拟器验证跨机链路与清理，不得宣称已验证真实 COS。

**Blocked by:** ENG-ENV、FRAME-02、FRAME-05、MP-009

**Status:** in-progress

**负责人**　Claude Code（本工作树 `work/qa-frame`）

**复用核对**　已只读核对 `references/` 取帧交互与回归依据、MP-003 契约 `0.2.0`、既有 FRAME-02/03/05 取帧页与任务对账实现、本地 Postgres/ffmpeg/Playwright 测试夹具及 CY-007 迁移门禁。复用现有 frame-studio 网页/API、`assets-platform-stub` 平台桩、合成素材生成与任务测试支撑，仅在测试侧新增旋转/非零起点素材参数、frame scope 样例适配、跨机网页重开与后台对账用例及证据；未重造平台服务、未修改共享文档或其他票、未复制或运行 `references/`，未使用真实 COS、生产凭据或付费任务。

**写入文件**　Optisensus/tools/migration/cases.json、Optisensus/tools/migration/targets/CY-007.mts、Optisensus/apps/api/test/support/frame-studio-ffmpeg.mts、Optisensus/apps/api/test/support/frame-studio-ffmpeg-clip.mts、Optisensus/apps/web/test/support/frame-studio-web-services.mts、Optisensus/apps/web/test/qa-frame-reopen.spec.mts、Optisensus/apps/web/test/support/qa-frame-reopen-ui.mts、Optisensus/apps/web/test/support/qa-frame-reopen-evidence.mts、Optisensus/apps/web/test/support/qa-frame-reopen-flow.mts、Optisensus/.scratch/delivery/issues/QA-FRAME.md、Optisensus/.scratch/delivery/evidence/QA-FRAME.md、Optisensus/.scratch/delivery/evidence/qa-frame

**原任务归属**　CY-007/11

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**检查点**　重开

**重开证据**　evidence/QA-FRAME.md

## 验收标准

在 tools/migration/cases.json 登记 CY-007 的取帧样例，scope 为 frame。单项通过仍须阻断完整编号。

- [ ] [CY-007/11](../../cy-007-frame/issues/11-web-reconciliation.md)　CY 剪辑者在 Windows 和 macOS 重开网页仍能核对原版本、时间、附件及历史。Optisensus 的 CY、SH-002/003 与 tc-agent-runtime 的 MP-001～004 联合验收。逐条核对链接内原验收标准。

**进度（2026-12-25）**　已登记 5 条 `scope: "frame"` CY-007 样例并适配 `tools/migration/targets/CY-007.mts`，`pnpm migration:gate CY-007` 不再因缺少 frame scope 阻断且退出 0。已在 macOS 通过真实公开网页入口完成旋转/非零起点/边界、当前播放版本、已有输出与上传来源、版本回读、时间码/PTS、JPEG 格式与长边、附件标记与换片不串图、重开核对与错摘要失败态，并完成后台逐单对账；Windows 测试机以 win32 Chromium 复验了重开核对。证据见 [QA-FRAME](../evidence/QA-FRAME.md) 与 `evidence/qa-frame/`。

**阻塞（保持 in-progress，不勾选）**　完整 CY-007/11 验收尚未全部满足：本轮平台/媒体服务为内存 HTTP 桩，非真实 COS，也非中台本地 COS 文件系统模拟目录；Windows 仅验证浏览器客户端，服务托管在 macOS；SH-002/003 与 tc-agent-runtime MP-001～004 联合验收、41 个原版组件点、网页旧链接 60 秒实测等未完成。真实 COS 联调未验证，不得写成已通过。
