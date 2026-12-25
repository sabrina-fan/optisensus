# QA-CY · 【CY·Studio】16 项独立验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** CY-001-B、CY-004、CY-007、CY-008、CY-013、CY-014、CY-015、CY-016、QA-FRAME@重开

**Status:** in-progress

**负责人**　Claude Code（本工作树 `qa-cy`，分支 `work/qa-cy`）

**复用核对**　已只读核对 `docs/baseline/original-behavior.md`、`docs/baseline/usage-issues.md`（原版源码定位与实测基线）、`docs/Optisensus.md` 第 13、16～18 章、`evidence/QA-FRAME.md` 重开检查点及 CY-001～016 工单/证据；复用 `apps/web/test/support/editor-web-infra.mts`、`cy-011-book-studio-flow.mts`、`cy-012-book-studio-creation-flow.mts`、`cy-015-book-studio-batch-flow.mts`、`editor-delivery-web-verify.mts` 与既有 CY 浏览器/API/领域回归，新增本票独立口播/图书验收、双工程跨机继续编辑与证据采集；未重造平台或业务实现，未修改共享 `docs/`、`references/`、`tc-agent-runtime` 或其他票，未使用私人素材、真实 COS、生产凭据或付费任务。

**写入文件**　Optisensus/apps/web/test/qa-cy-book.test.mts、Optisensus/apps/web/test/qa-cy-talk.test.mts、Optisensus/apps/web/test/support/qa-cy-book-batch-ui.mts、Optisensus/apps/web/test/support/qa-cy-book-batch.mts、Optisensus/apps/web/test/support/qa-cy-book-flow.mts、Optisensus/apps/web/test/support/qa-cy-book-projects.mts、Optisensus/apps/web/test/support/qa-cy-book-scenario.mts、Optisensus/apps/web/test/support/qa-cy-editor-flow.mts、Optisensus/apps/web/test/support/qa-cy-evidence.mts、Optisensus/apps/web/test/support/qa-cy-isolation.mts、Optisensus/apps/web/test/support/qa-cy-media-checks.mts、Optisensus/apps/web/test/support/qa-cy-talk-flow.mts、Optisensus/apps/web/test/support/qa-cy-web-services.mts、Optisensus/apps/web/test/support/qa-cy-windows.mts、Optisensus/.scratch/delivery/issues/QA-CY.md、Optisensus/.scratch/delivery/evidence/QA-CY.md、Optisensus/.scratch/delivery/evidence/qa-cy

QA-FRAME 的「重开」检查点已满足，可先复用 `evidence/QA-FRAME.md` 开展本票；真实 COS、完整 CY-007/11 及 SH-002/003 与 MP-001～004 联合缺口仍保留在 QA-FRAME。

**原任务归属**　QA-CY

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [ ] **QA-CY**　只开 CY，分别走口播和图书，从选材、审批、多轮修改到下载及工程重开，逐项核对原版。
- [ ] 复查历史审批、完整配音、批量补交与工程包，取帧通过或旧来源回放不能替代整片验收。
- [ ] 不用外部对标账号完成图书出片。分步、自动两套工程均要跨机继续编辑。另验批注补丁、撤销、上传替换和旧审批失效。

**进度（2026-12-25）**　已完成仅 CY 权限隔离下的本地模拟验收：口播（配稿、上传替换、两轮修订、导出下载、历史导出不变与工程重开）和图书（分步选稿/改稿失效重绑审批/完整配音/三套排版/导出与 ZIP、本地自由创作与计费条件、批量部分失败补交/幂等/自动入工程、无外部对标、重开）均跑通；分步与自动两套工程已在 macOS 与本机 SSH `sunlan` 的 Windows Chrome 间继续编辑并回读；既有 14 个 CY 浏览器回归全部通过（2 例首轮环境瞬断后单独复跑通过），API 定向 3 组与 22 个领域测试文件通过，`pnpm check`、`pnpm architecture --fitness`（`newDebt=0`）、`git diff --check` 通过。详见 [QA-CY 证据](../evidence/QA-CY.md) 与 `evidence/qa-cy/`。

**阻塞（保持 in-progress，不勾选）**　本轮平台/媒体服务为仓库内 `assets-platform-stub` 内存 HTTP 桩，不是真实 COS，也不是本地 COS 文件系统模拟器（未验证落盘与清理）；模型/语音为本地确定性模拟器，未运行真实供应商或付费任务；Windows 仅验证 Chrome 浏览器客户端，服务与临时数据库托管在 macOS；QA-FRAME 保留的真实 COS、完整 CY-007/11、SH-002/003 与 MP-001～004 联合、41 个原版组件点等缺口未关闭；原版基线仅作预期核对，未在本票重新执行原版回放或迁移门禁。因此三项验收项均不能勾选或改为 `done`。
