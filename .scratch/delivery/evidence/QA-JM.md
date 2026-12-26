# QA-JM 验收证据

## 视频接口复测（2026-12-26）

负责人指定用 HappyWan 接替本次无法创建任务的 Seedance。与 QA-AI 共用[真实接口证据](QA-AI/happywan-smoke-20261226.json)，只验证中台纯文本视频。尚未验收带真人或音色参考的完整业务链路。实扣未知，禁止自动切换供应商。

## 既有离线回归

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-jm`（分支 `work/qa-jm`，HEAD `e0cd4f8a`，已含 JM-011 `a465e0ec` 与 JM-015 `857cc1d2` 合并）；Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。本轮仅使用合成账号、合成文案、合成视频/音频/图片、临时 PostgreSQL、本地 COS 文件系统模拟器、MP-005/MP-003 本机模拟器与离线 Chromium，拦截全部外联；未使用真实外网、真实 COS、真实 Seedance/语音供应商、付费任务、生产凭据、生产数据库、真实人物素材或真实人物授权，未读取或输出任何密钥值，未修改 `references/`、共享 `docs/`、其他 QA 票或 `/Users/tongchong/Desktop/tc-agent-runtime`。本票因真实 Seedance 授权与凭据缺失保持 `in-progress`，未勾选任何验收 checkbox，本票改动仅在当前分支本地提交，未 push。

复跑　`pnpm --filter @optisensus/database generate`、`pnpm --filter @optisensus/api build`、`pnpm --filter @optisensus/web build`；API：`node tools/dev/node-test.mts --test-concurrency=1 apps/api/test/jm-010-generation-http.test.mts`（12/12）、`node tools/dev/node-test.mts --test-concurrency=1 apps/api/test/jm-011-recovery-http.test.mts apps/api/test/jm-011-remake-http.test.mts apps/api/test/jm-016-recycle-http.test.mts apps/api/test/jm-015-draft-round-http.test.mts apps/api/test/jm-final-composition-http.test.mts`（17/17）、JM-005/006/007/008/009/013、转写与 `jm-http` 相关 API 回归（48/48）；Web：`pnpm --filter @optisensus/web build` 后 `cd apps/web && pnpm exec playwright test -c playwright.config.mts test/jm-010-generation.spec.mts test/jm-011-recovery-remake.spec.mts test/jm-014-final-composition.spec.mts test/jm-007-tour.spec.mts --reporter=line`（11/11）、`test/jm-015-draft-reuse.spec.mts test/jm-016-recycle.spec.mts test/jm-001-narration.spec.mts test/jm-005-narration.spec.mts`（13/13）、`test/jm-006-prompts.spec.mts test/jm-008-reference.spec.mts test/jm-009-budget.spec.mts test/jm-013-segment-review.spec.mts`（9/9）；修正 `JM-004` 草稿恢复旧断言后，`test/jm-004-transcription.spec.mts` 复跑（2/2）；Web 单元：`node --test --test-reporter=spec --test-concurrency=1 --test-timeout=120000 test/jm-007-tour-form.test.mts test/jm-007-tour-model.test.mts test/jm-008-reference-model.test.mts test/jm-010-generation-model.test.mts test/jm-011-remake-model.test.mts test/jm-015-draft-model.test.mts test/jm-transcription-model.test.mts test/narration-timeout.test.mts`（48/48）；数据库：`pnpm --filter @optisensus/database test`（20/20，退出 0）、`pnpm test:containers`；质量：`pnpm check`、`pnpm architecture --fitness`、`git diff --check`。

结果　**未完成（`in-progress`）**。离线模拟环境下口播与带看的编排、分段、预算预留/结算、提交/查单、丢回执/幂等、停止/恢复、单段重做、参考素材、`9:16` 720p/480p 与首段尾帧连续性、带看服装连续性、合成/历史版本/下载、回收站以及草稿/轮次均实测通过；`pnpm --filter @optisensus/database test` 20/20、`pnpm check`、`pnpm architecture --fitness`（27/27，`newDebt=0`）、`git diff --check` 均通过。**首要未满足项为真实 Seedance 生成与取回**：当前测试中台没有任何 `video.generate`/Seedance 模型档案，本机私有模型环境文件无 `ARK_VIDEO_API_KEY`/`VOLCANO_API_KEY` 变量（未读取密钥值），远端仅 5 个百炼/火山 Agent Plan 文本、TTS、转写、OCR、实时 ASR 档案与 2 条加密凭据；`ENG-RIGHTS` 明确即梦正式接口与真人资料均“未放行”，无正式授权、账号开通、无水印书面确认、采购/费用与具名责任人。因此不得调用真实付费 API，不能将本模拟验收写成真实生成、真实取回或真实 COS 联调；验收 checkbox 全部保持未勾选。

## 环境与条件核对

- **测试中台模型档案**：`ENG-ENV` 记录的 5 个已发布档案为 `bailian-chat-default`（`text.generate`）、`bailian-tts-default`（`speech.synthesize`）、`bailian-file-transcription`（`speech.transcribe`）、`bailian-ocr-default`（`vision.ocr`）、`volcengine-realtime-asr-default`（`speech.transcribe.realtime`）；没有 Seedance/视频生成档案，2 条加密凭据对应百炼与火山 Agent Plan，不是 Seedance 直连凭据。
- **凭据配置缺口（仅核对变量名，不读密钥值）**：`/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-model.env` 仅有 `PLATFORM_MODEL_CREDENTIAL_KEY`、百炼 `QWEN_API_KEY`/`QWEN_BASE_URL` 与 Agent Plan `ARK_API_KEY` 等映射；文件注释写明待提供 Seedance 火山直连 API（来源 `ARK_VIDEO_API_KEY`/`VOLCANO_API_KEY`，与 Agent Plan 不同）及腾讯云 COS 凭据。`ENG-ENV` 亦记录 `ARK_VIDEO_API_KEY` 与 `VOLCANO_API_KEY` 属于 Seedance 直连 API，本次未导入。
- **授权缺口**：`ENG-RIGHTS` 第 06 项“即梦正式接口”未放行，放行条件包括负责人批准范围/预算/具名责任人、企业账号与模型权限、服务协议/价格/账单、官方无水印书面确认、最小额度小样片、数据外发/保留/删除规则及实际 API 产物与失败计费口径；第 07 项“真人资料”未放行，当前只允许合成测试身份与合成素材，真实人脸/音色/录音/参考视频一律未获准使用或上传。
- **无水印与擦除门禁**：`apps/api/src/jm/composition-policy.ts` 默认 `watermarkErase=false`、`watermarkEraseEnabled=false`，说明为“成片使用官方无水印授权的即梦产物，默认不启用 delogo 擦除水印”；未确认官方无水印许可返回 `403 JM_WATERMARK_LICENSE_REQUIRED`，请求擦除返回 `403 JM_WATERMARK_ERASE_FORBIDDEN`，JM-014 API/Web 测试均已覆盖。
- **API 差异与本地限制**：`apps/api/src/jm/prompt-edits.ts` 明列本地约束 5～30 秒整秒、提示词安全上限 14,500 个 UTF-16 单元（原版网页 15,000）；仓内 Seedance 模拟器允许 1～30 秒且仅校验提示词非空，480p 9:16 像素表 496×864、720p 9:16 为 720×1280；尾帧提取要求首段至少 720×1280 同尺寸 PNG；真实火山 Seedance 的提示词上限、样片/普通时长下限、真人 `asset://`、音色与无水印条件均标注 `live_api.status=unverified`，待正式授权后联调核对。
- **音色与真人条件**：JM-002/JM-008 素材库与参考只使用合成测试文件；平台虽有 `bailian-tts-default`（`qwen-audio-3.1-tts-flash`）且 `ENG-ENV` 记录过合成语音真实调用，但这不是 Seedance 真人音色参考授权，真实人物/音色素材与 `asset://` 授权未验；模拟器对 `realPerson=true` 缺 `assetUri` 返回 `422 MODEL_GENERATION_AUTHORIZATION_REQUIRED`。
- **COS 边界**：本轮没有真实 COS 测试环境，统一使用本地 COS 文件系统模拟器；不将本地模拟写成真实 COS 已验证。

## 验收覆盖与实测结果

| 验收范围 | 实测入口 | 结果与证据 |
|---|---|---|
| 口播两段编排 | `apps/api/test/jm-010-generation-http.test.mts`；`apps/web/test/jm-010-generation.spec.mts` | 首段 9:16 720p + 人物/音色参考，确认门禁，首段尾帧提取 720×1280 PNG；第 2 段 9:16 480p 并引用 `first_frame` 尾帧；预算预估 500/300、实测结算 80，停止后不再派发；Web 4/4 通过，截图见下 |
| 带看路线与服装连续性 | `jm-010-generation-http.test.mts` 带看场景；`apps/web/test/jm-007-tour.spec.mts` | 各段 480p；首段上衣提取；同服装段引用 `first_segment_wardrobe` 与前一成片，换装排除并写入 `【换装】`；Web 2/2 通过 |
| 丢回执、重复通知与幂等查单 | `jm-010-generation-http.test.mts` 异步/丢回执场景；`jm-011-recovery-http.test.mts` | `loseNextResponseAfterCommit` 后按原授权幂等查单；同一幂等键重放不重复提交、只结算一次；异步 `pending → refresh` 成功且重复刷新仅 1 次查单/提交，预算与版本不重复；重启恢复按原授权查单，不换身份重投 |
| 恢复、停止、下载与单段重做 | `jm-011-recovery-http.test.mts`、`jm-011-remake-http.test.mts`；Web `jm-011-recovery-remake.spec.mts` | 停止状态重启保持、已完成段原授权下载并校验摘要；重做预览无副作用，成功/失败/旧成片转历史与当前/历史关系、预算释放、守卫与隔离均通过；手工上传片段仅作为恢复/重做基线，未当作真实生成；Web 3/3 通过 |
| 合成与下载 | `jm-final-composition-http.test.mts`；Web `jm-014-final-composition.spec.mts` | 4+4 秒合成，第 2 段换 6 秒后旧 8 秒转历史；许可与防擦除门禁生效；当前成片可下载；Web 2/2 通过 |
| 草稿、模板与轮次 | `jm-015-draft-round-http.test.mts`；Web `jm-015-draft-reuse.spec.mts` | 草稿按任务隔离、本地/服务端备份与刷新恢复、冲突恢复/放弃、显式保存合并分段与提示词、模板/复制/轮次/合成历史通过；API 5 项、Web 6/6 通过 |
| 回收站 | `jm-016-recycle-http.test.mts`；Web `jm-016-recycle.spec.mts` | 软删除、恢复保留文案/分段/素材版本与历史、`asset_ref_holds` 保护与清理、并发与重复操作幂等；API 4 项、Web 2/2 通过 |
| 工作台隔离与只读 | `jm-http-access-scenarios`、JM-001/010 Web 场景 | 仅即梦工作台授权；跨工作台/跨项目/只读成员写操作被拒；只读成员可查看与下载但无写请求；Web JM-001 2/2、JM-005 3/3 通过 |
| 预算与费用 | `jm-009-budget-http.test.mts`、JM-010 API/Web | 预留、结算、释放、待核对、对账与预算上限；模拟器已验证，真实 Seedance 计费/回执未验；Web JM-009 2/2 通过 |
| 转写与标点 | `jm-transcription-*` API；Web `jm-004-transcription.spec.mts` | API 全部通过；旧测试断言按原版自动保存草稿语义修正并补核对后台正式任务仍为 `v2`、原文未落库后，Web 2/2 通过 |

## 首败、问题与处理

1. **JM-004 Web 交互期望漂移（已修复，产品代码未改）**：`apps/web/test/jm-004-transcription.spec.mts` 第 1 项在标点预览后刷新重开任务，期望 `narration-task-script` 回到已保存原文；实际刷新后恢复了预览时写入表单的未保存草稿文本。核对原版 `references/即梦自动生成工作台/app/editor-draft.js` 后确认：原版页面离开时自动保存编辑草稿，刷新后 `editorApply` 会恢复未保存的文案、设置与分镜，同时“编辑草稿不授权生成，也不改变已保存计划”。因此这是 JM-015 草稿恢复按原版语义生效后的旧测试漂移；产品行为不应回退。主线程已更新测试期望为恢复预览文案，并同时断言服务端任务仍为 `v2`、正式 `script` 仍是未修改原文，定向复跑 `JM-004` Web 2/2 通过。
2. **数据库定向直接调用临时错误**：直接以 `node --test` 调用数据库测试时曾出现临时 PostgreSQL `57P03 database system is in recovery mode`；按仓内标准命令 `pnpm --filter @optisensus/database test` 复跑退出 0、20/20 通过。未修改测试或数据库实现。
3. **真实生成阻塞**：无 Seedance 直连凭据、无 `video.generate` 模型档案、即梦正式接口与真人资料未放行；未调用真实付费 API，真实连续性、预算回执、取回、重做、合成与下载均缺少真实证据，不能用模拟器结果替代。

## 实测截图

以下为本轮离线 Chromium 复跑 JM-010（4/4 通过，合成数据，外联拦截）后复制到本票目录的实际页面截图；旧票原有截图已通过 `git restore` 还原，未混入本票：

- [01-narration-initial.png](QA-JM/01-narration-initial.png)：口播任务初始生成面板与预算/参数
- [02-narration-segment1-720p.png](QA-JM/02-narration-segment1-720p.png)：首段 9:16 720p 生成结果
- [03-narration-tail-frame.png](QA-JM/03-narration-tail-frame.png)：首段尾帧提取就绪
- [04-narration-segment2-480p.png](QA-JM/04-narration-segment2-480p.png)：第 2 段 9:16 480p 与尾帧引用
- [05-narration-stopped.png](QA-JM/05-narration-stopped.png)：停止后状态保持、不再派发
- [06-async-pending.png](QA-JM/06-async-pending.png)：异步供应商任务待查单
- [07-async-refreshed.png](QA-JM/07-async-refreshed.png)：原授权查单成功、激活版本并结算

## 未验项与阻塞清单

1. 真实 Seedance 直连：凭据（`ARK_VIDEO_API_KEY`/`VOLCANO_API_KEY` 对应的独立 Seedance 密钥）、模型档案、正式授权、账号开通、预算/费用归属、具名责任人。
2. 真实获准样片生成口播与带看，以及真实 API 下的 9:16 首段 720p/后续 480p、首段尾帧、带看各段 480p 与服装连续性、真实取回/重做/合成/下载。
3. 真实 Seedance 丢回执与重复通知下的原授权查单、单次结算、真实计费与失败计费口径；“手工导入仅验恢复”只验证恢复/重做链路，不能替代真实生成。
4. 真实火山 Seedance API 差异（提示词长度、样片/普通时长下限、像素与尾帧约束、`asset://` 真人规则）。
5. 真人肖像/音色授权与真实音色参考；官方无水印书面确认及真实产物水印状态。
6. 真实 COS 联调与真实媒体处理服务（本轮仅本地 COS 模拟器与媒体模拟器）。

结论：本票已完成可执行的离线独立验收并保留真实首败与缺口，但真实生成与取回缺失，**不得签收，状态保持 `in-progress`，全部 checkbox 保持未勾选**。待上述授权与凭据由负责人提供后，按同样入口复跑真实样片生成与取回并补证。
