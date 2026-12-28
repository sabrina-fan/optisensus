# QA-CY · 【CY·Studio】16 项独立验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** CY-001-B、CY-004、CY-007、CY-008、CY-013、CY-014、CY-015、CY-016、QA-FRAME@重开

**Status:** done

**负责人**　Claude Code（本工作树 `qa-cy-r2`，分支 `work/qa-cy-r2`）

**验收证据**　evidence/QA-CY.md

**复用核对**　已只读核对 `docs/baseline/original-behavior.md`、`docs/baseline/usage-issues.md`、`docs/Optisensus.md` 第 13、16～18 章、`.scratch/delivery/evidence/QA-FRAME.md`、`.scratch/delivery/evidence/QA-IC.md`、`.scratch/cy-007-frame/` 与 CY-001～016 工单/证据；在完整本地栈（临时 PostgreSQL/Redis、本地 COS 文件系统模拟器、真实 HTTP 跨仓、本地合成媒体与确定性 HTTP 模型供应商）复跑口播、图书与批注补丁主链路，复用 QA-FRAME 的远端/41 点/联合证据并补跑 `05cf79a8` 后差异。未修改共享 `docs/`、其他票、`references/`、`tc-agent-runtime`、`/data/tc-ai/runtime`、SCRM、Nginx；未使用真实 COS、真实模型/付费任务、私人素材或外部对标账号。

**写入文件**　Optisensus/apps/api/src/book-studio-platform.service.ts（真实缺陷一行修复）、Optisensus/apps/web/test/qa-cy-book.test.mts、Optisensus/apps/web/test/qa-cy-talk.test.mts、Optisensus/apps/web/test/qa-cy-patch.test.mts（新增）、Optisensus/apps/web/test/support/qa-cy-book-batch-ui.mts、qa-cy-book-batch.mts、qa-cy-book-flow.mts、qa-cy-book-projects.mts、qa-cy-book-scenario.mts、qa-cy-media-checks.mts、qa-cy-talk-flow.mts、qa-cy-web-services.mts、qa-cy-windows.mts、qa-cy-local-stack{,-types,-certs,-files,-platform,-provider,-proxy,-runtime}.mts（新增支撑）、qa-cy-patch-fixtures.mts、qa-cy-patch-flow.mts（新增支撑）、Optisensus/.scratch/delivery/issues/QA-CY.md、Optisensus/.scratch/delivery/evidence/QA-CY.md、Optisensus/.scratch/delivery/evidence/qa-cy/（更新报告与截图，旧随机 project-03 截图替换为稳定命名）。

**原任务归属**　QA-CY

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-CY**　只开 CY，分别走口播和图书，从选材、审批、多轮修改到下载及工程重开，逐项核对原版。
- [x] 复查历史审批、完整配音、批量补交与工程包，取帧通过或旧来源回放不能替代整片验收。
- [x] 不用外部对标账号完成图书出片。分步、自动两套工程均要跨机继续编辑。另验批注补丁、撤销、上传替换和旧审批失效。
- [x] **2026-12-28 补充验收**　口播审批与图书单条、批次子项均可确认移除空闲任务。核对同名隔离、在途拒绝、重启隐藏及素材、成片、历史和账务保留。[本地实证](../evidence/QA-CY.md#空闲制作任务移除)覆盖原版这一用户操作，真实供应商、真实 COS 与独立 `closed` 状态机不在本次验收内。

**进度（2026-12-25）**　已完成完整本地栈全链路复跑（取代先前内存 HTTP 桩）：口播（配对、上传、替换素材、初版与双轮修订、导出下载、历史导出不变、工程重开）与图书（6 页合成 PDF 选稿、完整 8.4 秒合成配音/逐词对齐锁定、三套排版分步审批、改稿旧审批失效与重绑、旧导出/旧审批保留、自由创作本地模型与定价规则、无网沙箱、批量部分失败补交/幂等/自动入工程、重开、Windows 跨机继续编辑、仅 CY 隔离）均通过；新增批注补丁全栈验收（批注、Shell 拒绝、两轮平台模型补丁、替换素材、应用与撤销、旧审批全部失效、本地 COS 落盘/清理）通过。平台版本摘要/落盘文件摘要与清理、后台创建运行记录与用量记录（`{providerFeeMicros:0}`，非真实计费）、代理请求与 provider 调用已写入 `qa-cy/talk-report.json`、`book-report.json`、`patch-report.json`。发现并 TDD 最小修复 1 个真实缺陷：`book-studio-platform.service.ts` 语音参数由数组 `language_hints` 改为平台 profile 声明的标量 `language`/`punctuation`（首败 `book-run2.log`，修复后图书全栈复跑通过）。实际复跑既有 14 个 CY 浏览器回归 15 项、API HTTP 3 组 108 项、22 个领域测试文件 137 点、QA-FRAME 后差异 API 18 文件 72 项与本地 Web 4 spec 9 项，均通过；`pnpm --filter @optisensus/api build`、`pnpm verify feature CY-007`、`pnpm migration:gate CY-007`、`pnpm check`、`pnpm architecture --fitness`（28/28、`newDebt=0`、可维护性提醒 0）、`git diff --check` 均退出 0。详细命令、证据与边界见 [QA-CY 证据](../evidence/QA-CY.md) 与 `evidence/qa-cy/`。

**确认边界（不作为真实外部已验证）**　当前无真实腾讯云 COS，使用本地 COS 文件系统模拟器（临时目录落盘），非真实 COS；模型/语音/自由创作由本地确定性 HTTP 供应商返回合成输出，未触发真实模型、语音或付费任务（持久化 usage 实测 `{providerFeeMicros:0}`）。QA-FRAME 证据复用自其远端本地 COS 文件系统模拟目录（非真实 COS）与 `254c672c` 运行时；41 点保留 2 个非整数 tick 未提交、1 个 `POINT_UNDECIDABLE` 与第 24 点精确帧差异，不声称 41 点全部出图；`pnpm verify feature CY-007` 仅覆盖登记的 4 个 migration 测试、16 条原版样例回放与新版一致 3/78。Windows 仅验证 Chrome 浏览器客户端，服务/数据库在 macOS。未运行、复制或修改 `references/`；远端主验与联合 38/38 未在本票重跑，引用 QA-FRAME 同版证据，`05cf79a8` 差异由本轮本地 API/Web 与 QA-IC 证据补齐。完整边界见 `evidence/QA-CY.md`。
