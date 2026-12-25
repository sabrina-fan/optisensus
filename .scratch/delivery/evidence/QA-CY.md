版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-cy`、分支 `work/qa-cy`（基于 `a6029d69`，本票改动仅本地提交、未 push）；实测环境 macOS Darwin 27.0.0 arm64、Node `v26.14.0`、pnpm `11.21.0`、Colima Docker 临时 `postgres:17-alpine`、本机 ffmpeg/ffprobe、Playwright 缓存 Chromium。业务 Web/API 由 `startEditorRuntime`/`startQaCyServices` 启动；平台/媒体服务为仓库内 `assets-platform-stub` **内存 HTTP 桩（不是真实 COS，也不是落盘 COS 文件系统模拟器）**，模型与语音为 MP-005 本地确定性模拟器（非真实供应商），素材均为仓库合成 PDF、PNG、MP4、WAV。浏览器拦截全部外联（`blocked=[]`、`external=[]`），未使用私人素材、真实 COS、生产凭据、付费任务或生产数据库；Windows 复验通过 SSH Host `sunlan` 既有测试身份（未读取/输出任何密钥）以 win32 Chrome `160.0.8195.45` 访问 Mac 托管服务，测试后已确认无临时 portproxy 残留。未修改、复制、导入、安装、格式化、构建或运行 `references/`，未修改共享 `docs/`、`tc-agent-runtime` 或其他票。

复跑　`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=1500000 apps/web/test/qa-cy-book.test.mts`（含 Windows 跨机复验）；`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=900000 apps/web/test/qa-cy-talk.test.mts`；逐一运行既有 CY 浏览器回归 `node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=1200000 apps/web/test/<cy-*.test.mts>`（`cy-001`、`cy-001-b`、`cy-003`、`cy-004`、`cy-005`、`cy-006`、`cy-007`、`cy-008`、`cy-011`、`cy-012`、`cy-013`、`cy-014`、`cy-015`、`cy-016`，运行期间备份并在结束后恢复历史证据目录）；API HTTP 三组：`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=300000 apps/api/test/editor-http.test.mts apps/api/test/editor-pause-http.test.mts apps/api/test/editor-delivery-http.test.mts apps/api/test/script-pairing-http.test.mts apps/api/test/script-pairing-draft-http.test.mts apps/api/test/manuscript-http.test.mts apps/api/test/sound-http.test.mts apps/api/test/edit-approval-http.test.mts apps/api/test/edit-approval-http-reference.test.mts apps/api/test/edit-approval-pause-http.test.mts apps/api/test/edit-revision-http.test.mts`，`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=600000 apps/api/test/book-http.test.mts apps/api/test/book-pdf.test.mts apps/api/test/book-studio-http.test.mts apps/api/test/book-studio-creation-http.test.mts apps/api/test/book-studio-creation-single-http.test.mts apps/api/test/book-studio-creation-batch-http.test.mts apps/api/test/book-batch-pairing.test.mts apps/api/test/book-batch-pairing-http.test.mts apps/api/test/book-batch-execution-http.test.mts apps/api/test/book-batch-modes-http.test.mts apps/api/test/book-batch-retry-http.test.mts apps/api/test/book-batch-quota-http.test.mts apps/api/test/book-batch-thirty-http.test.mts apps/api/test/book-studio-creation-render.test.mts`，`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=300000 apps/api/test/project-history-http.test.mts apps/api/test/project-history-http-access.test.mts apps/api/test/project-history-http-maintenance.test.mts apps/api/test/project-history-http-references.test.mts apps/api/test/animation-http.test.mts apps/api/test/gallery-http.test.mts apps/api/test/library-http.test.mts apps/api/test/reference-http.test.mts apps/api/test/reference-guard-http.test.mts apps/api/test/reference-model-http.test.mts apps/api/test/reference-switch-http.test.mts`；领域定向 22 文件：`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/editor-domain.test.mts apps/api/test/editor-pause-domain.test.mts apps/api/test/editor-pause-timeline.test.mts apps/api/test/editor-delivery-domain.test.mts apps/api/test/script-pairing-domain.test.mts apps/api/test/manuscript-domain.test.mts apps/api/test/sound-domain.test.mts apps/api/test/book-studio-domain.test.mts apps/api/test/book-studio-creation.test.mts apps/api/test/book-studio-creation-free-domain.test.mts apps/api/test/book-batch-pairing.test.mts apps/api/test/edit-approval-domain.test.mts apps/api/test/edit-approval-domain-rechoose.test.mts apps/api/test/edit-approval-domain-reference.test.mts apps/api/test/edit-approval-pause-domain.test.mts apps/api/test/edit-revision-domain.test.mts apps/api/test/project-history-domain.test.mts apps/api/test/animation-domain.test.mts apps/api/test/gallery-domain.test.mts apps/api/test/library-selection.test.mts apps/api/test/reference-domain.test.mts apps/api/test/book-pdf.test.mts`；`pnpm fix`（本票 14 个测试/支撑文件）；`pnpm check`；`pnpm architecture --fitness`；`git diff --check` 与提交暂存后的 `git diff --cached --check`。完整记录与截图在 `.scratch/delivery/evidence/qa-cy/`。

结果　本票改动方向的本地模拟验收通过，但 `QA-CY` 完整验收条件未满足，工单保持 `in-progress`、三项验收项均不勾选。`qa-cy-book.test.mts` 1/1 通过（退出 0，含 Windows 跨机）；`qa-cy-talk.test.mts` 1/1 通过（退出 0）；既有 14 个 CY 浏览器回归 14/14 通过（首轮 12 通过，CY-001-B 与 CY-003 各遇一次环境瞬断后单独复跑通过）；API 定向 HTTP 3 组共 115 个通过点（42+30+43，均退出 0）；22 个领域测试文件 137 个通过点（退出 0）；`pnpm check` 退出 0（JS/TS 3363、Python 10、TS 7.0.2）；`pnpm architecture --fitness` 退出 0（27 项通过、`newDebt=0`、可维护性提醒 0；保留既有出向依赖增长告警与重复率 8.55% 超过建议值 3.50%）；`git diff --check`/`git diff --cached --check` 退出 0。未发现真实产品缺陷；首败均属构建前提、测试脚本、格式/未使用项或环境瞬断，见下。真实 COS、本地 COS 文件系统模拟器落盘清理、真实模型/语音与付费任务、Windows 服务托管、原版回放及完整 CY-007/11 缺口未验证，不得宣称已通过。

## 实际入口与原版基线边界

- 仅打开 CY：测试账号只授予 CY 授权；直接 API 请求 CY 工程列表 200/count=1，IC/JM 均为 403 `WORKBENCH_FORBIDDEN`/count=0；浏览器打开 `/workbench/ic?workspaceId=…` 显示“无权访问该工作台”，CY 列表可见。截图 `qa-cy/isolation-01-ic-denied.png`、`qa-cy/isolation-02-cy-only.png`。
- 原版预期取自只读基线 `docs/baseline/original-behavior.md`、`docs/baseline/usage-issues.md`、`docs/Optisensus.md` 第 13/16～18 章及既有 CY 工单/证据（包含 CY-011 配音/稿件对齐与完整配音、CY-016 成片/SRT/工程 ZIP 与改写失效旧审批、CY-16 原版 BookFilm 工程打不开、CY-16 ZIP 夹带本机路径、CY-11 错字/多余尾句等基线问题）；本轮只用这些基线作预期来源，**未用新版结果反写预期**。本票未重新执行原版回放或迁移门禁，原版回放/严格比较结论仍以既有对应证据为准。

## 口播链路（本地模拟）

- 配对：上传合成 `talk-source.mp4` 与 `talk-source.txt`（`今天天气很好。今天天气很好。`），页面出现 `auto_matched` 配对与脚本；刷新后配对持久化；资产列表以 `currentVersion` 核对来源版本，随后 API 上传 `rounded.png` 作为替换素材。截图 `qa-cy/talk-01-pairing.png`。
- 编辑与多轮修订：编辑器选中来源 `ast_3976c924-e5ac-4553-9bf5-13e57f033dd4` 版本 `av_702c572b-1a5c-4a24-aa94-d8eebc910ecf`，初版修订 0 为 320×568、24 fps、48 帧并保留原音轨（`talk-02-editor-initialized.png`）；修订 1 增加首秒替换（`ast_547e9212-3c20-4e1f-9a83-976e03e4ab0f`，0–12 帧）与两条字幕并重载核对（`talk-03-first-revision.png`）；修订 2 改首条字幕为 `口播修订二：首秒替换并改稿`，保留第二条字幕与原音轨。
- 导出、下载与重开：对修订 2 创建导出 `exp_551c00b5-7cd3-4f23-9af5-350be0ca6aff`，实际下载视频/SRT/工程 ZIP 并 ffprobe 核对为 320×568、48 帧、H.264+AAC、约 2 秒；ZIP 工程包清单、来源/替换与字幕核对通过（`talk-04-export-ready.png`）。刷新后修订 2/三条修订/导出记录保持，历史导出的视频、SRT、ZIP SHA-256（`b69c764c…`、`c4995f14…`、`301e56d3…`）保持不变；返回工作台工程列表可再次打开（`talk-05-project-reopened.png`）。报告见 `qa-cy/talk-report.json`。

## 图书分步链路（本地模拟）

- 选稿到锁定：导入 6 页合成 PDF，生成 3 条以上 AI 选稿（本地模拟模型），选首条生成草稿；保存脚本文案后上传 8.4 秒合成 WAV（原音频 SHA-256 `c19883ee…`），锁定显示 8.4 秒/252 帧并保留完整配音。
- 排版审批与首片：生成 3 套排版预览，未审批时最终出片禁用；选排版 1 并审批后出片修订 2（`final-21bb44ba5b7eb40a`，`book-01-locked-layouts.png`）。下载成片/SRT/工程 ZIP 实际核对：1080×1920、30 fps、252 帧、H.264+AAC，总时长与音频时长均 ≥8.35 秒；ZIP 成员严格为 `audio.wav`、`data.json`、`script.txt`、`subtitles.srt`，无本机路径/日志成员，ZIP 内 `audio.wav` 与上传原音频 SHA-256 相同，`data.json` 审批/配色/修订/252 帧/8.4 秒一致，SRT 含“今天天气很好”（`book-02-first-film.png`）。刷新后作品、审批、成片与旧导出哈希不变（`book-03-reloaded-persisted.png`）。
- 改稿失效与重绑：修改脚本为 `STUDIO_REVISED_SCRIPT` 后页面保留原音频并提示原对齐失效，旧审批消失、最终出片禁用，旧导出仍在（`book-04-script-invalidated.png`）；重载后状态保持。重新绑定/锁定/生成三套排版，选择排版 2 重新审批并出片修订 3（`final-2cc4fa45fe4c0bfc`），新成片探测与 ZIP/配音/文案核对通过，旧导出仍可下载且哈希不变（`book-05-rebound-film-old-kept.png`）。首片/改稿片哈希分别为 `f7c4d7f3…`、`68e6ce85…`，旧 ZIP `80e592cf…`，详见 `qa-cy/book-report.json`。
- 分步工程交接与继续编辑：用分步成片建立来源工程，上传成片为素材，编辑器交接 `sourceId=final-2cc4fa45fe4c0bfc`、`bookId=27952b18736db9b8` 生成目标工程 `prj_a00381af-affd-4895-9707-89987595673d`（`project-01-stepwise-handoff.png`）；目标初版修订 0，编辑首秒替换并改字幕保存为修订 1，刷新核对修订 1/两版历史/替换与新字幕（`project-02-stepwise-revision1.png`）。

## 图书自由创作与自动批量（本地模拟）

- 本地自由创作（不使用外部对标账号）：选本地 `free-default` 档案，页面展示 `synthetic-book-free` 与定价规则 `prul_419ae568-d6db-4da2-a427-014d7d2e8b2d`，确认后出片并校验沙箱使用临时文件清理 true、成片可播放（`book-06-free-local-film.png`）。运行 `bcr_eacfa6630f259c1d`、导出 `final-68f35f0b89606ca7`、成片版本 `av_52de016b-8ca7-4a46-9a17-bdb1111e332c`、成片哈希 `5425bdeb…`。本路径为本地确定性模拟模型，不代表真实供应商或真实计费扣款。
- 批量部分失败、补交与自投工程：API 发起批次 `qa-cy-batch-1`（两项 `pick`，`enroll:true`），注入平台写入失败后首项失败、次项完成（STY-03/排版 2/attempts=1，导出 `final-c1a186e131809123`，自动入工程 `prj_812aca9a-626c-45dd-bd30-f02ccc98e1d8`）；`POST .../batches/qa-cy-batch-1/retry` 只补交项 1，结果 completed/attempts=2（STY-02/排版 1/新运行 `bcr_0a5b5f99de43c0a3`、导出 `final-260b22372314ae60`），已完成项快照不变；GET 批次、创建目录、批量状态三方一致且 `batchStatus.workTempFiles=0`，失败运行 `bcr_99e03c91aeabbd46` 保留在目录历史；重开页面仍显示 completed、两项与自动入工程状态，失败/完成/补交成片记录对应（`book-07-batch-reopened.png`）。

## 双工程跨机继续编辑（macOS + Windows）

- 机制：Mac 侧 TCP relay 绑定 Tailscale IP `100.115.9.71` 转发到本地随机 Web/平台端口，Windows 提升权限执行临时 `netsh portproxy` 将 `127.0.0.1` 同端口映射回 Mac，Windows 无头 Chrome（`win32`，`Chrome/160.0.8195.45`）经 CDP 打开网页；测试结束删除规则，复查 `netsh interface portproxy show v4tov4` 为空。Windows 请求记录 69 条均为本机地址/data URI（已剥离 query），`external=[]`。
- 分步工程 `prj_a00381af-affd-4895-9707-89987595673d`：Windows 打开前修订 1/历史 2/字幕 `分步图书交接字幕（分步初版）`/替换 1；追加 `（Windows 分步续编）` 保存为修订 2，页面提示“已另存为修订 2，旧修订仍保留。”，历史 3/替换 1/错误 0；返回 Mac 重载核对 currentRevision=2、3 个修订、字幕含续编标记（`project-03-prj_a00381af-affd-4895-9707-89987595673d-reloaded.png`）。
- 自动工程 `prj_812aca9a-626c-45dd-bd30-f02ccc98e1d8`：Windows 打开前修订 0/历史 1/字幕 `今天天气很好。`/替换 0；追加 `（Windows 自动续编）` 保存为修订 1，提示“已另存为修订 1，旧修订仍保留。”，历史 2/替换 0/错误 0；返回 Mac 核对 currentRevision=1、2 个修订、字幕含续编标记（`project-03-prj_812aca9a-626c-45dd-bd30-f02ccc98e1d8-reloaded.png`）。Windows 回传截图 `qa-cy/windows-stepwise.png`（SHA-256 `ef50e59c1ed7a97b2b04c79178bcaec33143eaf8bfb62c94a13d5c35f7c150ee`）、`qa-cy/windows-auto.png`（`2ee246e1dcd15e14881704e57adb3d7c3ef784e04c9aa45b010acb4636e7aa1d`），与报告一致。
- 边界：Windows 仅作为浏览器客户端，业务/API/临时数据库与渲染均托管在 macOS，未在 Windows 重建或托管服务；未读取或输出任何密钥。

## 历史审批、配音、批注补丁、撤销、替换与工程包复查

既有 14 个 CY 浏览器回归全部实际复跑通过，覆盖并有测试标题可查：CY-001（初版/替换首秒另存修订/历史摘要/旧版不覆盖）、CY-001-B（停顿剪辑默认关闭/复核/旧修订导出）、CY-003（动画快照/模板变更不改变旧结果/未授权配方拒绝）、CY-004（多选配稿/缺稿转写/失败保留）、CY-005（参考片/换片隔离）、CY-006（分步确认/换三套/撤销/换版与退回后旧确认失效/重新确认）、CY-007（批注改片附图、重开恢复、移除无残留、冲突选版、补丁审批、替换素材与撤销）、CY-008（暂停续作/版本历史/回收/摘要）、CY-011（选书出稿/三套排版/可播放成片/改稿重绑失效旧审批/一键出片）、CY-012（五种模式/风格范围/自由创作确认与沙箱阻断/批量）、CY-013（原稿校对/替换首秒保留原音轨）、CY-014（动作音效/轻柔/关闭首镜后完整口播保留/重开导出/外部授权边界）、CY-015（批量配对/轮换/单条补交/离线流程）、CY-016（成片/SRT/图书草稿交接与工程重开）。定向 API HTTP 3 组与 22 个领域测试文件均通过。截图由浏览器回归产生并已恢复历史证据，不把历史目录里的旧截图混入本票提交。

## 请求/响应摘要与后台对账

- 隔离与选择：见上节 API 200/403 状态、业务码与 count；`book-report.json` 保存响应摘要快照。
- 图书：直接 API 请求（上传/生成/保存/锁稿/排版/确认/导出/草稿详情/批次与重试/目录/批量状态）全部断言成功状态；报告保存 `stepwise`、`free`、`batch` 响应摘要与导出哈希。批次创建、重试与随后三次 GET（批次、目录、批量状态）逐字段对账；导出成片/SRT/ZIP 通过本地签发地址实际下载并做 ZIP 安全检查、ffprobe 与哈希对账；编辑器修订历史与重开状态通过 API 和页面双向核对。
- 口播：脚本配对/资产列表/编辑器修订/导出详情/替换素材 API 与页面双向核对，`talk-report.json` 保存项目、来源/替换素材与版本、导出 ID 与下载哈希。
- 后台对账范围为 API 返回的批次、目录、草稿/导出、编辑器修订、临时文件计数与本地模拟平台状态；未接真实中台任务/预算台账，本链路未启动独立 Redis 队列/Worker，不能据此宣称真实异步投递或计费对账已通过。

## 首败与修复

- 构建前提：首次运行缺少数据库生成物/API/Web 构建产物，执行 `pnpm --filter @optisensus/database generate`、`pnpm --filter @optisensus/api build`、`pnpm --filter @optisensus/web build` 后复跑（非产品缺陷）。
- 测试脚本：隔离断言在跳转后读取拒绝文本导致空值，改为跳转前取文本；批次状态响应位于 `body.batchStatus`，修正读取路径；工程列表 5 秒等待偶发超时，补充直接 API 列表断言并将页面等待调至 15 秒后通过（未确认产品缺陷）；口播资产列表只暴露 `currentVersion`，修正版本匹配；Windows 首版用 `execFile` 传 `input` 导致远程 `node -` 等 stdin，改为 `spawn` 写入 stdin；Chrome 临时目录清理前未完全退出报 EPERM，改为 `taskkill /F /T` 等待后再删除并允许重试，随后退出 0。
- 既有回归首败：首轮批跑 CY-001-B 在 15 秒报 Prisma `Connection terminated unexpectedly`，CY-003 在登录 5 秒报“业务服务暂不可用”；单独复跑两者均退出 0，属运行环境瞬断，不记为产品缺陷。
- 静态门禁首败：`pnpm check` 报 7 个新文件格式问题与 3 个未使用导入/参数；移除未使用项并 `pnpm fix` 后退出 0；`pnpm architecture --fitness` 退出 0、`newDebt=0`。

## 缺口与边界（不记为通过）

- **无真实 COS / 无落盘模拟器。** 仅用 `assets-platform-stub` 内存 HTTP 桩，未接真实腾讯云 COS，也未接本地 COS 文件系统模拟目录；上传确认、Range、短时授权、版本摘要在本链路可测，但落盘隔离、清理和真实 COS 联调未验证。
- **模型/语音为本地模拟。** 未运行真实文本/语音/Seedance 供应商或付费任务；合成音频无法替代人工试听与真实模型质量复核，CY-011 真实语音错字/多余尾句基线问题不能凭本轮合成样例宣称已复核真实供应商结果。
- **Windows 范围有限。** 仅验证 win32 Chrome 浏览器端继续编辑；服务与临时数据库在 macOS，未验证 Windows 服务、构建、ffmpeg 或清理。
- **完整验收缺口保留。** `QA-FRAME` 记录的真实 COS、完整 CY-007/11、SH-002/003 与 MP-001～004 联合验收、41 个原版组件点等缺口未关闭；本轮未重跑原版回放/迁移门禁，严格原版一致性与剩余取帧/批注/改片范围不能写成通过。因此 `QA-CY` 保持 `in-progress`，不勾选任何验收项。
