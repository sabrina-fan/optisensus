# QA-JM 验收证据

## 当前 HEAD 复核（2026-12-27）

工作树　`/Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-jm`，分支 `work/qa-jm-close-1227`，复跑基线 `367a2c7c6d685139a3fa8efb1159b7bede64bf5a`。开工时工作树干净；本轮未修改产品代码，未调用真实 Seedance、HappyWan、COS 或供应商，未读取真实凭据，未访问远端服务，未改动 `references/`、共享文档、QA-FINAL 或其他 QA 工单。除 QA-JM 工单、本证据及本票 7 张截图外，无提交内容。

### 核对过的当前提交

- `e1a86ea1`，JM-006/007/010 全场景口播与带看出站请求回归。
- `05d0e1c7`，任一段有提交或消耗记录即锁定整单素材，覆盖零支出但已有提交记录的边界。
- `c79f53fb`，JM-001 建项缺省语速 6.3 与显式规划校验。
- `334bd5fe`，JM-008 场景选款图独立保存、生成输入隔离与换装副本。
- `feef98d9`，JM-014 按首段宽度选择高低清合片档位并兼容历史成片。
- `42bc9d40`、`853e8217`，JM-016 永久清理释放任务及参考版本持有，并串行化最后引用交接。
- `97ae6f29`、`979a7aa1`，JM-010/011 按原调用收据核实实耗、处理取消释放与用量故障后的原单恢复。
- `395ce942`，JM-009/010/012 绑定核价时的模型版本，热发布后不据旧报价新发。
- `a6f4099f`，JM-015 重制期间校验草稿轮次，拒绝跨轮检查点回放。
- `8986d9bc`，JM-011/012 重做绑定预览报价与片段版本，隔离并发手稿。

### 当前命令与结果

1. 构建　`pnpm --filter @optisensus/database build`、`pnpm --filter @optisensus/api build`、`pnpm --filter @optisensus/web build` 均退出 0。
2. 核心 API　`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/jm-009-budget-http.test.mts apps/api/test/jm-010-generation-http.test.mts apps/api/test/jm-011-budget-recovery-http.test.mts apps/api/test/jm-011-recovery-http.test.mts apps/api/test/jm-011-remake-http.test.mts apps/api/test/jm-014-composition-join.test.mts apps/api/test/jm-final-composition-http.test.mts apps/api/test/jm-015-draft-round-http.test.mts apps/api/test/jm-016-recycle-http.test.mts apps/api/test/jm-016-reference-purge.test.mts apps/api/test/qa-jmscenes-narration.test.mts apps/api/test/qa-jmscenes-route.test.mts apps/api/test/qa-jmscenes-tour.test.mts apps/api/test/qa-jmconf-budget.test.mts apps/api/test/qa-jmbill-http.test.mts apps/api/test/qa-jmbill-receipt.test.mts apps/api/test/qa-jmbill-usage.test.mts apps/api/test/qa-jmdraft-round-http.test.mts apps/api/test/qa71-jm-late-provider.test.mts apps/api/test/qa-spjm-recovery-http.test.mts` 退出 0，dot 报告 253 个通过点。
3. JM-001～008、015 领域与 HTTP　`OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000` 运行 `jm-001`、`jm-002`、`jm-004`、`jm-005`、`jm-006`、`jm-007`、`jm-008` 对应 29 个测试文件，`187/187` 通过。
4. JM 路由、复核、转写、并发与授权　同一 runner 运行 `jm-009-budget-domain`、`jm-010-order-parity`、`jm-013`、`jm-transcription`、`jm-domain`、`jm-http`、`jm-write-concurrency`、`qa-policy-jm`、`qa-runtime-jm`、`w7-jm-large-upload` 等 20 个文件，`254/254` 通过。
5. Web 模型与规则　`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=120000` 运行 JM-001/004/007/008/010/011/015 与页面超时测试，`67/67` 通过。
6. Web 页面　Web 构建后运行 Playwright `jm-001-narration`、`jm-004-transcription`、`jm-005-narration`、`jm-006-prompts`、`jm-007-tour`、`jm-008-reference`、`jm-009-budget`、`jm-010-generation`、`jm-011-recovery-remake`、`jm-013-segment-review`、`jm-014-final-composition`、`jm-015-draft-reuse`、`jm-016-recycle`，`41 passed`。为刷新本票实际截图单独复跑 `jm-010-generation`，`4 passed`。
7. 数据库　`pnpm --filter @optisensus/database test` 退出 0，dot 报告 36 个通过点，覆盖配置、容器上下文、数据库、重建、认证、归属登记与隔离。
8. 质量与文档　`pnpm check` 首次因工作树未安装 Python 检查工具失败；执行锁定依赖的 `pnpm python:sync` 后复跑通过，JS/TS 4,423 个、Python 33 个、TS 7.0.2。`python3 -B docs/check.py` 通过（157 项归属唯一、118 张工单、78 个编号），`git diff --check` 通过。
9. 影响范围　`pnpm affected --plan` 输出“回归范围 全量验证”；本轮最终 diff 只有 QA-JM 工单、证据与 7 张截图，没有产品源码、测试、契约或数据库变更。
10. `pnpm architecture --fitness` 部分失败　33 项架构行为测试通过，但当前 HEAD 仓内既有可维护性基线报 `newDebt=75`，包含多个无关工单文件，也有未改动的 `apps/api/test/jm-016-reference-purge.test.mts`、`apps/api/test/support/jm-014-composition-low.mts`、`apps/api/test/support/jm-008-reference-http-scene-scenario.mts` 与 `apps/api/src/jm/recycle.ops.ts`。本轮未提升基线、未修改这些文件；不得将此门禁记为通过。
11. `pnpm verify` 失败　工作区质量通过后，在 `knip` 阶段因当前 HEAD 的 3 个未使用导出失败，分别为 `apps/api/src/jm/reference-policy-base.ts` 的 `JM_REFERENCE_ROLES`、`apps/api/src/books/creation-types.ts` 的 `CreationRankingEntry`、`apps/web/lib/popost-types.ts` 的 `PopostDub`。三者均不在本轮 diff 中，本轮未改源码或基线；`pnpm verify` 记为失败。

### 16 项本地模拟核对

| 编号 | 当前 HEAD 复核结果 | 主要入口 |
|---|---|---|
| JM-001 | 通过。口播建项缺省语速 6.3，显式语速不被覆盖，预算、编辑、重开与只读边界一致 | `jm-001-narration-form`、`jm-001-creation-http`、`jm-001-narration` Web |
| JM-002 | 通过。人物/音色库上传、默认值、删除恢复、用途授权、旧引用与并发持有隔离一致 | `jm-http`、`jm-002-apply-hold` |
| JM-003 | 通过。平台身份、模型授权/撤权/停用、跨工作台、跨项目与只读成员均按门禁执行 | `jm-http`、`jm-010-generation-http`、`qa-policy-jm-http` |
| JM-004 | 通过。10 秒重复口播保留两遍、原文/校订版、时间、标点预览、备份与失败保留 | `jm-transcription-*`、`jm-004-*`、`jm-004-transcription` Web |
| JM-005 | 通过。参考语速测量、显式应用、均衡分段、手改保留、换音色与授权恢复一致 | `jm-005-*`、`qa-spjm-recovery-http`、`jm-005-narration` Web |
| JM-006 | 通过。逐段提示词、14,500 UTF-16、5～30 秒边界、首段 720×1280 尾帧和旋转/缓存/隔离一致 | `jm-006-*`、`jm-006-prompts` Web |
| JM-007 | 通过。六主题路线、连续/硬切、未生成段局部优化、全量锁定、历史与带看正文出站一致 | `jm-007-*`、`qa-jmscenes-*`、`jm-007-tour` Web |
| JM-008 | 通过。人物/产品/服装/场地与选款图隔离，裁切裁短、首段上衣缓存、同装引用、换装、整单锁与换装副本一致 | `jm-008-*`、`jm-010-generation-http`、`jm-008-reference` Web |
| JM-009 | 通过。逐段估价、预留、实耗、释放、未知价目暂停、预算上限、热发布与对账一致 | `jm-009-*`、`qa-jmconf-budget`、`qa-jmbill-*`、`jm-009-budget` Web |
| JM-010 | 通过。预检、口播首段 720p/后续 480p、带看全段 480p、尾帧/服装引用与供应商请求一致 | `jm-010-generation-http`、`jm-010-order-parity`、`jm-happywan-profile`、`qa-jmscenes-*`、`jm-010-generation` Web |
| JM-011 | 通过。停止持久化、同原授权/模型查单、丢回执、重复刷新、取消释放、重启恢复及不重复结算一致 | `jm-010-generation-http`、`jm-011-*`、`qa-spjm-*`、`qa71-jm-late-provider`、`jm-011-recovery-remake` Web |
| JM-012 | 通过。重做预览报价、只替换目标段、旧新版本/历史、失败保留旧片、预算不足阻断与切片下载一致 | `jm-011-remake-http`、`jm-014-*`、`qa-jmtext-remake`、`jm-011-recovery-remake` Web |
| JM-013 | 通过。漏词、1.50 秒静音、音高提示、人工确认绑定版本、损坏替换保留确认、有效换片只重置目标段与历史恢复一致 | `jm-segment-review-*`、`jm-013-segment-review` Web |
| JM-014 | 通过。4+4→8、换 6 秒→10、高低清档位、归档/预览/下载一致，缺许可与擦除门禁生效 | `jm-014-composition-join`、`jm-final-composition-http`、`jm-014-final-composition` Web |
| JM-015 | 通过。模板、模板套用、同任务重制、复制换装、草稿隔离/冲突、跨轮检查点、历史下载、剪辑稿导出与敏感字段过滤一致 | `jm-015-*`、`qa-jmdraft-round-http`、`jm-015-draft-reuse` Web |
| JM-016 | 通过。软删除、恢复保留内容/版本/历史、永久清理、全部任务持有释放、并发重试幂等与其余引用保护一致 | `jm-016-recycle-http`、`jm-016-reference-purge`、`jm-016-recycle` Web |

本轮审阅的本地确定性入口均与当前代码一致，未复现新的产品缺口，也未修改旧预期。上述“通过”仅指合成账号、合成文案/媒体、临时 PostgreSQL、本地 COS 文件系统模拟器、本机模型/媒体模拟器与离线 Chromium 中的行为。

### 真实条件未验与签收阻断

1. **真实业务档案**　缺少经批准的正式视频模型档案、企业账号/模型权限与可用凭据别名；本轮未读取任何密钥值，也未发布或切换模型档案。
2. **参考链接**　没有经授权、可追溯且适用于测试的视频/图片/人物/音色参考链接；本地只用合成上传资产，不能证明外部链接抓取、授权、保留期与失效行为。
3. **真实生成与取回**　未调用 Seedance、HappyWan 或任何供应商代码/接口；共享 HappyWan 记录只覆盖一次非真人、无参考纯文本视频，不能证明口播与带看完整请求、视频模型受理、取回、重做、取消或失败终态。
4. **真人及音色授权**　未取得真实人物、肖像、参考视频、录音与音色的使用授权，未验证真实 `asset://` 规则或音色一致性，禁止上传真人资料。
5. **实际费用与失败计费**　本轮只验证固定回执与本地账本；真实报价、预留金额、按秒/分辨率计费、失败或取消是否仍收费、晚到用量和退费口径均未知。
6. **无水印条件**　缺少供应商官方无水印书面许可与真实成片核验；本地仅验证许可门禁与禁止 `delogo` 擦除，不能证明实际产物无水印。
7. **真实连续性**　本地固定媒体验证了引用参数、尾帧尺寸、服装版本与拼接顺序；不能证明真实模型生成的脸部、人物、服装、镜头、动作、声音与接缝质量。
8. **真实 COS 与媒体服务**　本轮只用本地 COS 文件系统模拟器和模拟媒体处理，未验证腾讯云原生直传、桶权限、跨域、Range、缩略/下载时效、清理与临时授权。

结论　QA-JM 的 16 项本地模拟路径在当前 HEAD 均可复核，但真实业务档案、参考链接、真实供应商生成与取回、真人及音色授权、实际费用、无水印条件、真实连续性和真实 COS 仍是外部阻断。工单保持 `in-progress`，三个验收复选框均保持未勾选，不记作真实签收。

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

## 当前实测截图

以下为 2026-12-27 在当前 HEAD 用离线 Chromium 复跑 JM-010（4/4 通过，合成数据，外联拦截）后复制到本票目录的实际页面截图；JM-010 自有证据已通过 `git restore` 还原，未混入提交：

- [01-narration-initial.png](QA-JM/01-narration-initial.png)：口播任务初始生成面板与预算/参数
- [02-narration-segment1-720p.png](QA-JM/02-narration-segment1-720p.png)：首段 9:16 720p 生成结果
- [03-narration-tail-frame.png](QA-JM/03-narration-tail-frame.png)：首段尾帧提取就绪
- [04-narration-segment2-480p.png](QA-JM/04-narration-segment2-480p.png)：第 2 段 9:16 480p 与尾帧引用
- [05-narration-stopped.png](QA-JM/05-narration-stopped.png)：停止后状态保持、不再派发
- [06-async-pending.png](QA-JM/06-async-pending.png)：异步供应商任务待查单
- [07-async-refreshed.png](QA-JM/07-async-refreshed.png)：原授权查单成功、激活版本并结算

## 未验项与外部阻断

1. 真实业务档案与账号开通，包括正式视频模型档案、企业账号权限、供应商凭据别名、预算归属与具名责任人；本轮没有读取密钥值或发布配置。
2. 经授权的真实参考链接和正式样片，覆盖口播/带看完整请求、资产外发范围、保留期及失效行为；本轮只使用合成上传资产。
3. 真实视频接口生成、查单、取回、保存、重做、取消、丢回执和重复通知，以及真实请求/响应差异；“手工导入仅验恢复”不能替代真实生成。
4. 真实报价、实际扣费、失败/取消是否计费、晚到用量、退费与账单对账，本轮只使用固定回执和本地账本。
5. 真人肖像、真人参考视频、录音与音色授权，真实 `asset://` 规则、音色一致性及数据删除/保留边界；禁止以合成素材冒充。
6. 官方无水印书面许可与真实产物核验，本轮只验证默认禁止擦除的本地门禁。
7. 真实生成的人脸、人物、服装、尾帧、镜头、动作、声音、接缝与连续性质感，本地固定媒体仅能证明引用和拼接编排。
8. 真实 COS 与真实媒体处理服务，包括原生直传、桶权限、跨域、Range、短期下载授权、清理与回退；本轮仅使用本地模拟器。

结论：本票已完成当前 HEAD 可执行的离线独立复核并保留真实首败与缺口，真实条件仍缺失，**不得签收，状态保持 `in-progress`，全部 checkbox 保持未勾选**。待负责人提供正式档案、参考链接、授权与测试环境后，按同样公开入口复跑真实业务样片、费用、无水印及 COS 证据。
