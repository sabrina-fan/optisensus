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
3. **真实生成与取回**　本段 2026-12-27 早先复核时未调用供应商；后续 `9aee` 平台侧已完成一次带水印 HappyWan reference 模式真实生成、查单与取回（见文末），但仍不能证明 Optisensus 业务全链路、口播/带看完整请求、重做、取消或失败终态。
4. **真人及音色授权**　未取得真实人物、肖像、参考视频、录音与音色的使用授权，未验证真实 `asset://` 规则或音色一致性，禁止上传真人资料。
5. **实际费用与失败计费**　本轮只验证固定回执与本地账本；真实报价、预留金额、按秒/分辨率计费、失败或取消是否仍收费、晚到用量和退费口径均未知。
6. **无水印条件**　缺少供应商官方无水印书面许可；9aee 真实调用明确设置 `watermark=true`，产物可见 `AI Generated` 水印，不能证明无水印交付链路。
7. **真实连续性**　本地固定媒体验证了引用参数、尾帧尺寸、服装版本与拼接顺序；不能证明真实模型生成的脸部、人物、服装、镜头、动作、声音与接缝质量。
8. **真实 COS 与媒体服务**　本轮只用本地 COS 文件系统模拟器和模拟媒体处理，未验证腾讯云原生直传、桶权限、跨域、Range、缩略/下载时效、清理与临时授权。

结论　QA-JM 的 16 项本地模拟路径在当前 HEAD 均可复核。平台侧 `9aee` 已完成一次 HappyWan reference 模式（视频+音频参考）真实生成与取回，但该调用带水印且费用未知；真实业务档案与业务全链路、受控参考授权、真人及音色授权、实际费用、无水印条件、真实连续性和真实 COS 仍是外部阻断。工单保持 `in-progress`，三个验收复选框均保持未勾选，不记作真实签收。

## 终态回执缺号恢复

2026-12-26（太平洋时间）。业务仓 `feature/sunwentong`、HEAD `b6b26f3aebd22fd8dbfcc1af18d8d51fb1b14055` 加并行工作树。中台 `b1dc0579` 仅只读核对适配器。最终实现和测试的 git blob 分别为 `da116efede23fb28f4a8d8d0117b919c894ae1cd`、`8d1a91a57f741467b003b05d06e1417304571d1c`。使用 pstack 根因、幂等、领域状态和实证原则，Matt tdd、verify-optisensus 与 verify-optisensus-formal。临时 PostgreSQL、合成素材、模拟网关、本地存储和拦截外联的 Chromium。真实调用、付费均为 0。

### JM-009～011 首败和修复

[HTTP 用例](../../../apps/api/test/jm-happywan-profile.test.mts#L296) 省略提交回执的用量号。原实现对已完成片段反复读取同一个空号，原单恢复后实扣仍为 0，预期 80，退出 1。第一版补号后通过。再注入查不到明细的 `usage_other`，发现未验证的号被写入预算请求，预期为空，退出 1。

[最终实现](../../../apps/api/src/jm/generation-budget-intent.ts#L140) 首次留待核对，使用原授权查原调用，核对档案、调用号、供应商号和终态。候选号须经同单用量明细确认可结算或释放，才在任务锁内比对并替换原意图。供应商号冲突或明细不可用时预留 500、实扣 0。恢复后并发刷新保持同一 v1，预留归零，只有一笔 80 的结算，账本平衡，只提交一次。原授权缺失的历史数据不猜测身份，继续待核。

### 本轮覆盖和结果

- JM-008～012 对照原版 `browser_worker.py:125、471`。口播 9:16 首段 720p，次段 480p 携带首段 PNG 尾帧。带看三段均为 480p，同装传首段上衣版本，换装排除该参考。HappyWan 未声明 draft 时省略该字段，Seedance 模拟异步查单、取消与不支持取消均通过。预算不足阻断、受理丢回执按原授权找单、未受理同键续投、停止后不再派发、单段重做失败保留旧片均通过。
- 初版定向 API 130/130，最终缺号用例 1/1、计费和回执复跑 24/24，Web 73/73。Chromium 原 JM-010 场景 4/4，临时新增缺号场景最终 1/1。先让原调用返回冲突单号，再改回原单并并发读取生成记录、刷新报价。临时截图 `/tmp/qajm.dQP4EB/held.png`、`/tmp/qajm.dQP4EB/settled.png`，不覆盖基线。上述命令均退出 0，交叉覆盖不累加。
- doctor、API 构建、两端类型、22 文件 lint 和格式、git diff --check 均退出 0。formal 退出 0，18 项输入无漂移，Frame 96 状态 230 步、8 项规则成立，Lean 闭合，Z3 为 sat、unsat、sat。形式化检查覆盖共用协议，JM 补号由 HTTP 和浏览器实证。
- 离线全仓 verify 和 replay 分别为 `b5a98dcbfbc94f6ab55ec5dc377a0159`、`b49fc701580a4252918e3ae5c3bc3aa8`，均退出 1。两次均报 QA-RUNTIME.md 未声明命令 platform:verify，影响 tools/migration/tests/test_ticket_docs.py 三项和 tools/dev/checks.test.mts 一项。日志位于 `.cache/verify/<运行 ID>/run.log`。未修改其他工单，未据此签收全仓原版回放。

```sh
node --test --test-timeout=180000 --test-concurrency=3 apps/api/test/jm-0{08,09,10,11}-*.test.mts apps/api/test/jm-happywan-profile.test.mts apps/api/test/qa71-jm-late-provider.test.mts apps/api/test/qa-jmbill-*.test.mts apps/api/test/models-generation-seedance*.test.mts
node --test --test-timeout=180000 --test-concurrency=3 apps/api/test/jm-happywan-profile.test.mts apps/api/test/jm-011-budget-recovery-http.test.mts apps/api/test/qa71-jm-late-provider.test.mts apps/api/test/qa-jmbill-*.test.mts
node --test --test-timeout=120000 apps/web/test/jm-*.test.mts apps/web/test/video-generation-*.test.mts
pnpm --filter @optisensus/api build
pnpm --filter @optisensus/api --filter @optisensus/web typecheck
node node_modules/oxlint/bin/oxlint --type-aware --deny-warnings apps/api/src/jm/generation-*.ts apps/api/test/jm-happywan-profile.test.mts
node node_modules/oxfmt/bin/oxfmt --check apps/api/src/jm/generation-*.ts apps/api/test/jm-happywan-profile.test.mts
pnpm formal
UV_OFFLINE=1 pnpm --silent verify full --json
UV_OFFLINE=1 pnpm --silent verify replay b5a98dcbfbc94f6ab55ec5dc377a0159 --json
git diff --check
```

仍为 `in-progress`。尚缺获准的视频业务档案、受控参考取读、真人和音色授权、真实分辨率与跨段连续性、无水印权益、真实取回与账单、真实 COS。原版只读，未执行真实业务验收。

## 当前工作树独立复验

2026-12-26（太平洋时间），业务仓 `feature/sunwentong` 的 `b6b26f3a` 加并行工作树，中台 `b1dc0579` 本机构建。原版仅只读对照。使用 pstack 幂等与根因原则、Matt tdd、verify-optisensus 和 verify-optisensus-formal。临时 PostgreSQL、固定回执、合成素材、本地存储和回环服务，Chromium 拦截外联。新增真实调用 0。

### 本轮首败与修复

- JM-009～011 [用量串单 HTTP 回归](../../../apps/api/test/jm-happywan-profile.test.mts#L220) 在成片已激活时给用量明细注入另一 usageId。原实现记为待核后清除了平台结算意图，改回原单重复刷新仍实扣 0，首测 0/1，预期 80。[修复](../../../apps/api/src/jm/generation-budget-intent.ts#L99) 将 `usage_reference_mismatch` 纳入可再次核对的平台回执。保持原身份与原用量号，冲突时保留 500，正确明细恢复后同一 v1 仅结算 80 一次，预留清零，账本平衡，模型只提交一次。旧数据中已清掉的意图未批量回填。
- JM-008/010 [换片回归](../../../apps/api/test/jm-010-generation-http.test.mts#L90) 用尾号 002、011 的两个固定版本复现相同 SHA-256 `e718c96c2323dc25774e125da2ca0b224d632a3dad396bb4e3f5579f44c942f3`。模拟器把版本压缩为 260 种音高，同音高即同内容。[模拟 WAV](../../../apps/api/test/support/mp-005-simulator-generation.mts#L191) 将版本摘要写入前 256 个样本的最低位。两版摘要不同，同版重取稳定，实际换片后旧上衣失效并要求重新确认。

Chromium 复用 `jm-010-generation.spec.mts`，临时副本将截图重定向到临时目录。原场景 4/4。另在异步场景提交后覆盖该单用量号，点击查单和刷新报价，确认待核。撤销覆盖后读取原任务生成记录并刷新账本，确认结算，1/1。页面显示单位为模拟微元。[冲突时保留 500](QA-JM/receipts/held.png) · [纠正后结算 80](QA-JM/receipts/settled.png)。

### 原版对照与当前结果

原版位置均相对 `references/即梦自动生成工作台/app/`。下列结果仅覆盖离线样例。

| 编号 | 只读依据 | 本轮观察 |
| --- | --- | --- |
| JM-001～003 | core.py、asset_library.py:93、browser_worker.py:125 | 口播建项、素材默认值与恢复、工作台隔离、只读和撤权。平台模型授权取代原版网页登录。 |
| JM-004～006 | transcript_punctuation.py:56、balanced_segments.py:63、core.py:131 | 重复句、标点预览、备份、语速和均衡分段、手改保留、提示词原文。上轮 3 项转写阶段失败本轮通过。 |
| JM-007～008 | tour_itinerary.py:88、wardrobe_reference.py:11 | 路线和已回片段保护，人物、产品和场地加工版本，同装绑定首段上衣版本和摘要，换装排除旧上衣。 |
| JM-009～010 | credit_estimate.py:108、browser_worker.py:125、592 | 预算不足拦截，报价换版拒绝。模拟 HappyWan 请求全为 9:16，口播 5 秒 720p、6 秒 480p，后一段带首段尾帧 PNG。带看 24、22、20 秒均为 480p。模拟产物 2.4 秒，仅核请求及编排。 |
| JM-011～012 | browser_worker.py:210、task_restart.py:71、segment_remake.py:29 | 受理丢回执按原授权查单，并发刷新与重复通知单次结算，重启保持停止。重做预览核价、成功仅替换指定段、失败保留旧片。手工上传只作恢复验证。 |
| JM-013～014 | speech_review.py:35、core.py:301 | 静音、漏词与人工确认绑定版本，4+4 秒合成 8 秒，换片后 4+6 秒合成 10 秒，历史标识、归档与下载一致。 |
| JM-015～016 | editor_draft.py:9、task_reuse.py:50、task_store.py:21 | 旧轮迟到保存不能覆盖新稿，复制换装、重制与历史下载，软删除恢复保留分段和引用。 |

### 本轮验证结果

API 定向汇总 547/547（0 跳过）。套件执行期间重建 API，换片固定用例从独立文件归入已登记的 JM-010 套件。重建后独立复跑分段 17/17、档案与回执恢复 14/14。复用 JM-008 的 WardrobeExtractionView 核对档案请求，最后再跑档案 6/6。以上交叉覆盖，不累加。Web 单测 73/73。双仓本机计费 3/3，37 微元仅结算一次，仅 token 或用量未知时保留 800 待核。数据库标准套件退出 0。MP-003/005/006 契约 88/88。API 构建、两端包类型检查、四个本轮代码文件的 lint 和 format 退出 0。formal 退出 0，Frame 96 状态 230 步，8 项规则成立，Lean 证明闭合，Z3 依次 sat、unsat、sat。

全仓 verify 首轮 `8309d076c3e74da4bf7d1c0d34323e70`，复跑 `1364a8a0ab034ee890fa2924f5bae649` 均退出 1。JM-008 未使用导出已消除。复跑剩 MP-003 的 3 个值导出、9 个类型导出，frame-jobs-recovery-http.test.mts:262～263 的 FrameJobView 缺 cancelRequested、cancelState，以及 task-cancel-attempts.ts:3 和 task-store.ts:216 的 lint。详见 `.cache/verify/1364a8a0ab034ee890fa2924f5bae649/run.log`。全仓原版回放阶段未执行。

### 本轮命令

```sh
node --test --test-reporter=spec --test-concurrency=3 --test-timeout=180000 apps/api/test/jm-*.test.mts apps/api/test/qa*-jm*.test.mts apps/api/test/qa-spjm-recovery-http.test.mts
node --test --test-timeout=180000 apps/api/test/jm-010-generation-http.test.mts
node --test --test-timeout=180000 --test-concurrency=1 apps/api/test/jm-happywan-profile.test.mts apps/api/test/qa71-jm-late-provider.test.mts apps/api/test/jm-011-budget-recovery-http.test.mts
node --test --test-timeout=120000 apps/web/test/jm-*.test.mts apps/web/test/video-generation-*.test.mts
OPTISENSUS_RUNTIME_ROOT=/Users/tongchong/Desktop/tc-agent-runtime node --test --test-timeout=120000 apps/web/test/qa-jmbill-cross.test.mts
pnpm --filter @optisensus/database test
pnpm exec vitest run contracts/mp-003 contracts/mp-005 contracts/mp-006
pnpm --filter @optisensus/api build
pnpm --filter @optisensus/api --filter @optisensus/web typecheck
node node_modules/oxlint/bin/oxlint --type-aware --deny-warnings apps/api/src/jm/generation-budget-intent.ts apps/api/test/jm-happywan-profile.test.mts apps/api/test/support/mp-005-simulator-generation.mts apps/api/test/jm-010-generation-http.test.mts
node node_modules/oxfmt/bin/oxfmt --check apps/api/src/jm/generation-budget-intent.ts apps/api/test/jm-happywan-profile.test.mts apps/api/test/support/mp-005-simulator-generation.mts apps/api/test/jm-010-generation-http.test.mts
pnpm formal
UV_OFFLINE=1 pnpm --silent verify full --json
UV_OFFLINE=1 pnpm --silent verify replay 8309d076c3e74da4bf7d1c0d34323e70 --json
```

真实签收仍缺有效 Seedance 权限或已发布 HappyWan 业务档案、受控参考、真人与音色授权、供应商实际分辨率与连续性、真实取回及费用、无水印权益、真实 COS。历史纯文本静音冒烟和本轮模拟结果均未用于勾选这些项。

## Seedance 直连适配器与 JM 回执复验（2026-12-26，太平洋时间）

`feature/sunwentong` 基线 `b6b26f3a` 加工作树改动，中台 `b1dc0579`。按 pstack 边界、幂等及根因原则追踪请求与取回，仅使用本机回环、合成样本、固定回执和临时 PostgreSQL。未读取密钥，外部调用 0。原版对照和上一轮 16 项矩阵见下。

### JM-010 / JM-011 串单修复

新增两项 [HTTP 行为测试](../../../apps/api/test/jm-happywan-profile.test.mts#L220)。首轮 3/5。查单返回另一模型和供应商号，原记录的 `provider-7` 被改为 `provider-other`。取消只替换回执模型，旧实现仍写成 `cancelled`。查单在写锁外检查后接纳了冲突单号，取消和首次提交走另一条写入路径，只有供应商号冲突检查。

修复将用途、档案、模型、配置版本、已知调用号和双方均有的供应商号统一放到 [任务锁内的回执处理](../../../apps/api/src/jm/generation-apply.ts#L323) 核对。冲突保留原标识，阻止成片激活和取消终态写入，500 预留待核、已扣 0。恢复同一原单后，成功分支仅登记 v1、结算 80 一次，取消分支收到明确释放凭据才释放一次。重复刷新后两支均只提交一次，账本闭合。最终 5/5。

Chromium 使用 JM-010 的本地合成 Seedance 异步档案，拦截外联。首次提交后在模拟器改写模型与供应商号，点击查单，核对 HTTP 和页面均保留原单、版本为空、显示 `MODEL_INVOCATION_MISMATCH`。恢复原标识，再查单成功并激活 v1。[保留原单](QA-JM/receipts/original.png) · [异常详情](QA-JM/receipts/mismatch.png) · [恢复后](QA-JM/receipts/recovered.png)。

### 离线边界

| 核对项 | 结果 |
| --- | --- |
| 请求与参考 | 中台 `seedance-provider.ts` 校验视频单产物、4～30 秒整数或 -1、draft 限 480p。人物视频、尾帧图片、音色分别映射为 reference_video、reference_image、reference_audio。纯帧场景必须有一张 first_frame，可带一张 last_frame，只接受 adaptive，不能混入全模态参考。JM 固定 9:16 走混合参考，首段尾帧由 MP-003 提取，未启用 return_last_frame。 |
| 查单、取消、异常 | 本地供应商回环覆盖受理后改版沿原配置查单和取消、取消能力缺失或 405、超时、500、畸形回执、回片中断和归档失败。丢回执按原幂等键查记录，禁止自动换模型。未知费用保留待核，补齐原单费用才结算。 |
| 取回与媒体 | 中台流式入库与轨道尺寸解析独立验证。直连 9:16 固定比例回退值为 480×854、720×1280。业务模拟器的 496×864 和 2.4 秒合成样本仅用于编排，实际供应商的媒体和连续性待验。 |
| QA-SHARED | `qa-shared-agent-gateway`、`qa-shared-isolation-http` 共 3 项通过。禁用 Agent 后固定流程可走网关，三工作台同名项目隔离，依次关闭 CY、IC 后保留 JM 持有和命名空间隔离，回退后 2 份素材和 2 份归档。QA-JM 仍是签收前置。 |

### 定向复验

架构检查首轮检出范围外 MP-003 v3 / v31 循环依赖，最终复跑架构边界和 33 项测试通过。`pnpm architecture --fitness` 退出 1，14 项新增可维护性问题均在 MP-003、task-dispatch、tasks-policy、hypit 和 QA-AI 测试范围。

中台 7 文件 56/56、业务 API 网关与共用能力 31/31、修复后 JM 与共用能力 53/53（两组有重叠）、Web 36/36、MP-005 契约 36/36、数据库标准套件退出 0。API 类型检查先后遇到范围外 `task-lookup.ts`、`hypit-remake/controller.ts` 编译错误，最终两端 typecheck 均通过。改动文件 Oxlint、Oxfmt 与空白检查通过。

修复后第一轮带看换片在 `jm-010-generation-jm008-tour-source.mts:82` 两个版本的摘要相同，原命令复跑通过。独立复现 `mp-005-simulator-generation.mts:191` 仅按 260 种频率生成 WAV，`jmGeneratedBytes('av_sim_000000000000000000000002')` 和尾号 `000000000000000000000011` 的 76844 字节完全一致。夹具与原始断言在范围外。上一轮转写 HTTP 三项失败仍单列。

```sh
pnpm --dir ../tc-agent-runtime/platform/api exec vitest run --no-cache --maxWorkers=1 src/models/seedance-provider.test.ts src/models/seedance-outbound.test.ts src/models/streaming-seedance.test.ts src/models/video-lookup.test.ts src/models/invocation-lookup.test.ts src/models/invocation-state.test.ts src/models-s.test.ts
node --test --test-concurrency=2 --test-timeout=180000 --test-reporter=spec apps/api/test/models-generation-{seedance*,async,collect-count}.test.mts apps/api/test/qa-shared-*.test.mts apps/api/test/qa-jmbill-*.test.mts apps/api/test/qa71-jm-late-provider.test.mts
node --test --test-concurrency=2 --test-timeout=180000 --test-reporter=spec apps/api/test/jm-{010*,011*,happywan-profile}.test.mts apps/api/test/qa71-jm-late-provider.test.mts apps/api/test/qa-jmbill-*.test.mts apps/api/test/qa-shared-*.test.mts
node --test --test-reporter=spec --test-timeout=180000 apps/api/test/jm-happywan-profile.test.mts
node --test --test-timeout=120000 apps/web/test/jm-{010*,011*,008*}.test.mts apps/web/test/video-generation-*.test.mts
pnpm --filter @optisensus/database test
pnpm exec vitest run contracts/mp-005
pnpm --filter @optisensus/api --filter @optisensus/web typecheck
node node_modules/oxlint/bin/oxlint --type-aware --deny-warnings apps/api/src/jm/generation-{apply,reconcile,reconcile-context,reconcile-marks}.ts apps/api/test/jm-happywan-profile.test.mts
node node_modules/oxfmt/bin/oxfmt --check apps/api/src/jm/generation-{apply,reconcile,reconcile-context,reconcile-marks}.ts apps/api/test/jm-happywan-profile.test.mts
pnpm architecture --fitness
```

真实 Seedance 首次提交 403、真实 COS、真人和声纹音色授权、受控参考可读性、实扣、无水印及跨段连续性仍阻断。历史 HappyWan 静音无参考样片仅沿用原始记录。QA-JM 保持 `in-progress`。

## 并行收口（2026-12-26，太平洋时间）

本轮用 `feature/sunwentong` 的 `b6b26f3a` 加工作树改动，跨仓回环使用本机中台 `b1dc0579` 已有构建。采用 pstack 幂等与根因原则、verify-optisensus 离线流程。仅使用合成数据、临时 PostgreSQL、本机模型与媒体模拟器、模拟存储。原版只读对照，未运行原版。沿用工作树已有的 `generation-plan.ts` 修复，档案声明 `draft` 才注入该字段。登录授权、模型版本与幂等遵循 MP-005 0.7.0。

| 原版流程 | 本轮核对入口和判据 |
| --- | --- |
| JM-001～003 | `jm-http`、`jm-002-apply-hold`、`jm-010-generation-http` 核对口播创建、素材库套用与持有、仅即梦授权、只读及跨项目拒绝、撤权或模型变更不得送单。 |
| JM-004～006 | `jm-004-*`、`jm-transcription-*`、`jm-005-*`、`jm-006-*` 覆盖重识别备份、丢单号恢复、语速与授权变化、长短稿边界、重复文本、重算保留手改段和提示词对照。 |
| JM-007～008 | `jm-007-*`、`jm-008-*`、`qa-jmscenes-*` 核对路线、镜头、衣服、参考裁切、失效重确认。原版 `tour_itinerary.py:88` 使用“本段唯一服装”，本轮首次按旧证据匹配“【换装】”失败，按原文改查深蓝色工装并排除旧同装要求。 |
| JM-009～010 | `jm-009-*`、`jm-010-*`、`jm-happywan-profile` 核对预算、模型与配置版本锁定。口播 5 秒 720p、6 秒 480p，人物、首段尾帧、音色依次传递。带看 24/22/20 秒均为 480p。五次请求均为 9:16。同装发送首段上衣版本与摘要，换装仅人物和音色。前段版本用于连续性记录。 |
| JM-011～012 | `jm-011-*`、`qa71-jm-late-provider`、`qa-jmbill-*` 核对停止后重启、原授权查单、取消、失败、超时、迟到费用、冲突回执、单段重做与历史下载。手工导入仅用于恢复。 |
| JM-013～014 | `jm-segment-review-*`、`jm-014-composition-join`、`jm-final-composition-*` 核对复核绑定、静音、换片、拼接、历史与当前下载、水印许可门禁。 |
| JM-015～016 | `jm-015-draft-round-http`、`jm-016-recycle-http` 核对任务草稿隔离、复制与重制轮次、历史、导出、删除恢复与引用保护。 |

新增 HTTP 回归通过模拟网关在受理后丢弃响应，按键找回 pending 原单，再并发刷新两次并复查。验证同一调用号、供应商号、成片 v1、一次提交、单笔结算 80、余额预留归零和账本闭合。重复通知覆盖方式为重复消费同一查单结果。外部供应商推送未实测。

跨仓回环 `qa-jmbill-cross` 首次遗漏中台路径，指定路径后 3/3 通过。合成实耗 37 仅结算一次，仅有 token 或用量未知时保留 800 待核。Web 单测 60/60，数据库标准测试退出 0，契约初次误用 Node 测试器，改用 Vitest 后 36/36。JM-010 Chromium 首次异步页面加载超过 5 秒，原阈值复跑 4/4。外联拦截，运行时仅重定向截图目录到本票。[两段确认](QA-JM/recheck/04-two-segments-confirmed.png) · [查单结算](QA-JM/recheck/08-async-refreshed.png) · [参考重确认后的第二段](QA-JM/recheck/12-reference-generated-focus.png)。模拟器固定音视频样本 2.4 秒，图中时长与请求秒数分别记录。

真实放行仍阻断。共用 [QA-AI 已有记录](QA-AI/happywan-smoke-20261226.json) 中台版本 `15b296d7`，Seedance 提交 403，HappyWan 仅一次纯文本静音、无参考、开启水印，7 次查询、1 次取回，本地回读一致，480×854，费用未知。临时档案已清理。当前缺少已确认可用的已发布业务档案、Seedance 有效凭据与权限、真实 COS、可供供应商读取的受控参考、真人肖像及声纹音色授权、480p 价目与实扣、官方无水印和连续性样片。未读取密钥，新增真实请求 0。保持 `in-progress`。

离线 Chromium 共 19/19 通过。除 JM-010 外，[带看](QA-JM/recheck/JM-007/04-tour-partial-locked.png) 2 项，[恢复与重做](QA-JM/recheck/JM-011/02-panel-remake-preview.png) 3 项，[合成下载](QA-JM/recheck/JM-014/04-panel-second-10s-composition.png) 2 项，[草稿与轮次](QA-JM/recheck/JM-015/14-budget-authorized-history.png) 6 项，[回收站](QA-JM/recheck/JM-016/04-restored-active.png) 2 项。FFprobe 独立检查下载文件，4+4 秒成片 192 帧，第二段替换后 4+6 秒成片 240 帧。两份均为 720×1280 H.264 及 AAC，SHA-256 分别与[合成摘要](QA-JM/recheck/JM-014/verification-summary.json)一致。许可勾选与红蓝色块素材均为测试数据。

### 本轮结果与范围外阻断

- API 489/492 通过，退出 1，无跳过。首轮串行带看产品替换出现 `ECONNRESET`，完整复跑通过。新增档案回归 3/3，JM-004 查单与恢复、JM-005、JM-010～016、延迟回执与取消计费均通过。
- `jm-transcription-http.test.mts` 单独复跑 2/5 通过。三处期望 `normalizing`，`support/jm-004-transcription-happy.mts:198` 和 `support/jm-004-transcription-recovery.mts:239` 读到 `transcribing`，后者第 108 行读到 `saving`。影响重复台词、重识别备份和进行中重入场景的完整验收。转写实现与这三处断言在写入范围外。
- 共享树新增两项 Web 测试后最终 62/62，API 与 Web typecheck、定向 Oxlint、Oxfmt、diff 空白检查通过。架构测试 33 项通过，fitness 退出 1。本票新增测试首轮单函数 66 行，拆分口播与带看后消除。最后一次报告的 5 项均在范围外，分别是 `apps/api/src/task-execution.ts:229,453` 复杂度和文件行数、`apps/web/lib/jm-transcription-form.ts:138` 复杂度、`apps/web/test/jm-transcription-model.test.mts:420` 文件行数、`apps/api/test/qa-ai-file-asr.test.mts:310` 函数行数。

### 本轮复跑入口

Playwright 使用 `apps/web/playwright.config.mts`，单 worker、拦截外联。运行时以 Node 预加载将各测试的截图目标从 `.scratch/delivery/evidence/JM-编号` 定向到本票 `QA-JM/recheck` 下。首组 `jm-010-generation.spec.mts`，第二组 `jm-{007-tour,011-recovery-remake,014-final-composition,015-draft-reuse,016-recycle}.spec.mts`，分别限时 280 和 285 秒。API 首轮串行外层命令超过 300 秒，改用下列命令，单项限时 180 秒。

```sh
pnpm run doctor
node --test --test-reporter=spec --test-concurrency=2 --test-timeout=180000 apps/api/test/jm-*.test.mts apps/api/test/qa71-jm-late-provider.test.mts apps/api/test/qa-jmbill-*.test.mts apps/api/test/qa-jmscenes-*.test.mts
node --test --test-reporter=spec --test-timeout=120000 apps/web/test/jm-*.test.mts
OPTISENSUS_RUNTIME_ROOT=/Users/tongchong/Desktop/tc-agent-runtime node tools/dev/node-test.mts --test-timeout=240000 apps/web/test/qa-jmbill-cross.test.mts
pnpm exec vitest run contracts/mp-005
pnpm --filter @optisensus/database test
pnpm --filter @optisensus/api --filter @optisensus/web typecheck
pnpm architecture --fitness
```

## 视频接口复测（2026-12-26）

负责人指定用 HappyWan 接替本次无法创建任务的 Seedance。与 QA-AI 共用[真实接口证据](QA-AI/happywan-smoke-20261226.json)，只验证中台纯文本视频。尚未验收带真人或音色参考的完整业务链路。实扣未知，禁止自动切换供应商。

## HappyWan 兼容性复验

版本　2026-12-26（太平洋时间），Optisensus `feature/sunwentong` 基线 `b6b26f3a` 加本次工作树修复，tc-agent-runtime `b1dc0579`。QA-AI 的既有真实记录来自中台 `15b296d7`，临时档案已清理。此次仅用测试账号、临时数据库、合成素材、本地存储和模拟网关。原版只读核对，未新增付费调用。

复跑　此前已在 Optisensus 与中台分别运行构建和类型检查；2026-12-26 收口时在当前 Optisensus 工作树重新运行 `pnpm run doctor`、`pnpm --filter @optisensus/api typecheck`、`pnpm --filter @optisensus/api build`。根目录运行下列回归与静态检查，中台定向测试沿用锁定版本 `b1dc0579` 的记录。

```sh
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/jm-004-recovery-http.test.mts apps/api/test/jm-{002-apply-hold,008-reference-http,009-budget-http,010-generation-http,010-order-parity,011-budget-recovery-http,011-recovery-http,011-remake-http,014-composition-join,final-composition-http,happywan-profile}.test.mts apps/api/test/qa-jmscenes-{tour,narration,route}.test.mts
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/jm-transcription-policy.test.mts
node node_modules/oxlint/bin/oxlint --type-aware --deny-warnings --format agent ./apps/api/src/jm/generation-plan.ts ./apps/api/test/jm-004-recovery-http.test.mts ./apps/api/test/jm-happywan-profile.test.mts
node node_modules/oxfmt/bin/oxfmt --check ./apps/api/src/jm/generation-plan.ts ./apps/api/test/jm-004-recovery-http.test.mts ./apps/api/test/jm-happywan-profile.test.mts
git diff --check -- apps/api/src/jm/generation-plan.ts apps/api/test/jm-004-recovery-http.test.mts apps/api/test/jm-happywan-profile.test.mts .scratch/delivery/issues/QA-JM.md .scratch/delivery/evidence/QA-JM.md
# 以下中台命令在 tc-agent-runtime/platform/api 执行
pnpm exec vitest run --maxWorkers=1 src/models/happywan-provider.test.ts src/models/video-lookup.test.ts src/models/invocation-lookup.test.ts src/models-s.test.ts -t 'HappyWan|happywan'
```

结果　按 pstack 边界与根因原则、TDD 和 verify-optisensus 走 JM HTTP 提交。首败为 HTTP 400 `JM_MODEL_PARAMETERS_INVALID`，提示“参数 draft 不在模型定义内”。`generation-plan.ts` 给标准段也强注入 `draft:false`，给样片段强注入 `true`。在档案虚设该字段会触发中台 `happywan-wire.ts` 未知字段拒绝。现仅在档案声明后注入，显式未知参数仍由原校验拒绝，初次提交与单段重做共用该逻辑。新增 [HTTP 回归](../../../apps/api/test/jm-happywan-profile.test.mts) 覆盖口播首段 720p、口播第二段 480p（含首段尾帧）和带看首段 480p：三段均不发送 `draft`，参考顺序与人物、尾帧、音色传递保持不变；档案声明 `draft` 时的 `false/true` 由 `jm-010-generation-http` 对照覆盖。使用通用模拟网关替身，不改中台供应商实现。

JM 定向 15 个测试文件退出 0，覆盖口播两段、带看、参考与尾帧、授权、预算、丢回执、停止恢复、单段重做、合成下载及 QA-JMSCENES 提示词对照；`jm-transcription-policy` 6 项通过，`jm-004-recovery-http` 6 项通过。当前工作树 3 个相关 TypeScript 文件的 Oxlint、Oxfmt 与 `git diff --check` 通过。中台 HappyWan 定向测试沿用锁定版本 `b1dc0579` 的 7 项通过、12 项被筛选记录。下方截图为既有离线页面记录，本次修复在 HTTP 请求参数层验证。

JM-004 参数边界同步收紧：仅发布 `language` 的语音档案拒绝无法送达的非 `medium` 识别模式与热词，不再静默丢弃后返回成功。对应 HTTP 与策略回归通过；`transcription-policy.ts` 不在 QA-JM 写入范围。

**统一模型选择**　任何模型均由 MP-005 统一模型网关选择。JM 按租户、环境、授权选取已发布的 `video.generate` 档案，锁定 profileKey、modelId、configVersion、原授权和幂等键。供应商、凭据和 endpoint 归中台配置，调用方禁止硬编码、绕网关、失败后换供应商自动重投。档案须支持单视频、9:16、480p/720p、reference 和 audio_reference、足够的参考数量与提示长度，声明 prompt、durationSec、omniReferenceTaskType 可取 reference，按需声明 generateAudio 和 watermark。不得复用含 draft 的其他厂商档案。重新发布前按真实模型核对价目、账户、素材授权和访问策略。

**请求核对**　只读对照原版 `app/browser_worker.py:573,795`、`asset_library.py:76`、`task_restart.py:71`、`segment_remake.py:17`、`core.py:287` 与新版 JM-002/010/011/014。沿用上述测试档案，用 `narrationBase`、`tourBase` 提交首段，口播确认后经 `extractGeneratedTail` 提取尾帧再提交第二段。取模拟网关 `invocationSubmitBodies` 的 input 与 parameters，在独立中台进程将 JSON 交给 `buildHappyWanWireBody`，用合成 HTTPS 地址按版本签发，断言提示词逐字相同且媒体 URL 按版本顺序一致。以下三次转换均为 reference、9:16、audio=true、watermark=true。记录为当次提示词 UTF-16 长度和 SHA-256，轮次变化可能改变文案。

| 样例 | 规格 | 中台转换后的参考顺序 | 提示词 |
| --- | --- | --- | --- |
| 口播首段 | 5 秒 720P | reference_video、reference_audio | 3494 · `038e321266b91e97b9c3818d1786b1c5596bb160a3203d97e1ccdd1daf6819f9` |
| 口播第二段 | 6 秒 480P | reference_video、reference_image、reference_audio | 3221 · `1383827d7aca830a28c91f7f87a2705c580a2d8f65b3c28cd1a45271933252c0` |
| 带看首段 | 24 秒 480P | reference_video、reference_audio | 6164 · `d62376b53e42079186c2ef9fd2bf5d701e3272b5d7a4da87765c037279277aae` |

| 核对项 | 当前能力、差异及验收条件 |
| --- | --- |
| 分辨率、时长、提示 | `budget-estimate.ts` 默认口播首段 720p，后续与带看 480p。HappyWan 接受 480P/720P/1080P、固定 9:16、2～45 整秒或 -1，提示上限 25000 码点。JM 手编 5～30 秒，提示上限 14500 UTF-16 单元，另受档案和整个参数 JSON 32768 字节限制。超限拒绝。480P 只对应分辨率，HappyWan 无独立 draft 开关，需按实际价格核对 JM 内部 draft 预算档。 |
| 首段尾帧 | `generation-references.ts` 后续口播按人物、首段尾帧、音色、可选产品及服装传递。尾帧为普通 reference_image，能与视频、音频混用。严格 first_frame/last_frame 模式要求 adaptive 且排斥其他参考，无法同时保证固定比例和首帧像素锁定。连续性待样片人工复核。 |
| 带看、前段视频 | `tour/generation.ts` 顺序为人物、音色、可选产品和场地、同款时首段上衣图。换装按提示词。前段版本用于复核与连续性记录，遵循原版不上传前段成片。适配器可收 reference_video，延长模式受比例与媒体限制，不能替代现有混合参考。 |
| 人物、服装、产品、场地、声音 | 通用 reference 按 MIME 映射图片或视频，audio_reference 映射 reference_audio。网关最多 8 个参考。官方要求同类媒体按序引用，模型理解原提示词、音色一致性和服装还原均待核验。视频与音频各最多 5 个、各自总长最多 45 秒，音频须配图或视频。需在实际素材授权与时长、格式、尺寸检查后用平台受控 HTTPS 链接验证取读，当前模拟器仅证明传参。 |
| 真人授权 | JM 只传角色、版本、摘要、媒体类型，未传 realPerson 或 assetUri。适配器拒绝 realPerson=true 或任何 assetUri。现有库授权与火山 asset:// 均无法充当阿里真人凭证。真人、声纹与音色授权的供应商支持范围和绑定方式均待确认，需在网关增加可核验的授权绑定和提交前拒绝机制，再用获准样片验收。 |
| 音频与水印 | generateAudio 和 watermark 分别映射 audio、watermark，适配器默认均为 true。官方支持开关，QA-AI 实测仅静音、保留水印。关闭水印的权益、实际成片和授权单独验，JM-014 禁止擦除。 |
| 查单、归档、费用 | `happywan-provider.ts` 异步创建后按 task_id 查单，取消后再查确认，输出按 output_video_duration 归档，`generated-video.ts` 流式导入。QA-AI 的 2 秒 480×854 无参考样例仅证实一次创建、七次查询、一次取回和本地模拟存储回读。usage=unknown、数量 0，实扣待账单核对。丢回执、停止与单次结算在本地模拟回归，真实 COS 独立待 ENG-COS。 |

协议依据为[阿里云百炼 HappyWan API](https://help.aliyun.com/zh/model-studio/happywan-video-generation-api-reference)。本轮保持 `in-progress`，以下旧记录中的 Seedance 凭据阻塞仅描述当时环境。

## QA-JM 分段请求断言复验

2026-12-26（太平洋时间），`feature/sunwentong` 的 `b6b26f3a` 加当前工作树改动。按 pstack 行为测试原则和 TDD 核对 JM-010 的 HTTP 回执与模拟网关请求。口播两段和带看首段的预期时长分别固定为 5、6、24 秒，并逐段核对提示词包含对应合成文案。人物与音色的摘要和媒体类型取自提交前的任务素材。第二段另核对首段成片摘要与缓存来源一致，按人物视频、尾帧 PNG、音色音频的顺序核对请求，尾帧摘要取自提取接口的 `cache.image_sha256`。

用 Node `registerHooks` 在测试进程内分别注入两种错误。交换第二段两个 `reference` 后，摘要和媒体类型断言失败。同步将第二段回执与请求时长改成 5 秒后，断言报 `5 !== 6`。两次均按预期退出 1。常规离线 HTTP 用例通过 1/1，下列命令均退出 0。此次复验覆盖发往模拟网关的参数，真实 HappyWan 与 Seedance 参考生成、成片时长和连续性仍待验收。

```sh
pnpm run doctor
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/jm-happywan-profile.test.mts
node node_modules/oxlint/bin/oxlint --type-aware --deny-warnings --format agent ./apps/api/test/jm-happywan-profile.test.mts
node node_modules/oxfmt/bin/oxfmt --check ./apps/api/test/jm-happywan-profile.test.mts
pnpm --filter @optisensus/api typecheck
git diff --check -- .scratch/delivery/evidence/QA-JM.md
```

## 既有离线回归

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-jm`（分支 `work/qa-jm`，HEAD `e0cd4f8a`，已含 JM-011 `a465e0ec` 与 JM-015 `857cc1d2` 合并）；Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。本轮仅使用合成账号、合成文案、合成视频/音频/图片、临时 PostgreSQL、本地 COS 文件系统模拟器、MP-005/MP-003 本机模拟器与离线 Chromium，拦截全部外联；未使用真实外网、真实 COS、真实视频/语音供应商、付费任务、生产凭据、生产数据库、真实人物素材或真实人物授权，未读取或输出任何密钥值，未修改 `references/`、共享 `docs/`、其他 QA 票或 `/Users/tongchong/Desktop/tc-agent-runtime`。本票因真实视频生成与取回、真人/声纹/音色授权及真实 COS 证据缺失保持 `in-progress`，未勾选任何验收 checkbox。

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
| 口播两段编排 | `apps/api/test/jm-010-generation-http.test.mts`；`apps/web/test/jm-010-generation.spec.mts` | 首段 9:16 720p + 人物/音色参考，确认门禁，首段尾帧提取 720×1280 PNG；第 2 段 9:16 480p 并以 `reference` 传入标记为 `tail_frame` 的首段尾帧；预算预估 500/300、实测结算 80，停止后不再派发；Web 4/4 通过，截图见下 |
| 带看路线与服装连续性 | `jm-010-generation-http.test.mts` 带看场景；`apps/web/test/jm-007-tour.spec.mts` | 各段 480p；首段上衣提取；同装段传 `first_segment_wardrobe`，前一成片仅记版本，换装排除上衣参考并写明本段唯一服装；Web 2/2 通过 |
| 丢回执、重复通知与幂等查单 | `jm-010-generation-http.test.mts` 异步/丢回执场景；`jm-011-recovery-http.test.mts` | `loseNextResponseAfterCommit` 后按原授权幂等查单；同一幂等键重放不重复提交、只结算一次；异步 `pending → refresh` 成功且重复刷新仅 1 次查单/提交，预算与版本不重复；重启恢复按原授权查单，不换身份重投 |
| 恢复、停止、下载与单段重做 | `jm-011-recovery-http.test.mts`、`jm-011-remake-http.test.mts`；Web `jm-011-recovery-remake.spec.mts` | 停止状态重启保持、已完成段原授权下载并校验摘要；重做预览无副作用，成功/失败/旧成片转历史与当前/历史关系、预算释放、守卫与隔离均通过；手工上传片段仅作为恢复/重做基线，未当作真实生成；Web 3/3 通过 |
| 合成与下载 | `jm-final-composition-http.test.mts`；Web `jm-014-final-composition.spec.mts` | 4+4 秒合成，第 2 段换 6 秒后旧 8 秒转历史；许可与防擦除门禁生效；当前成片可下载；Web 2/2 通过 |
| 草稿、模板与轮次 | `jm-015-draft-round-http.test.mts`；Web `jm-015-draft-reuse.spec.mts` | 草稿按任务隔离、本地/服务端备份与刷新恢复、冲突恢复/放弃、显式保存合并分段与提示词、模板/复制/轮次/合成历史通过；API 5 项、Web 6/6 通过 |
| 回收站 | `jm-016-recycle-http.test.mts`；Web `jm-016-recycle.spec.mts` | 软删除、恢复保留文案/分段/素材版本与历史、`asset_ref_holds` 保护与清理、并发与重复操作幂等；API 4 项、Web 2/2 通过 |
| 工作台隔离与只读 | `jm-http-access-scenarios`、JM-001/010 Web 场景 | 仅即梦工作台授权；跨工作台/跨项目/只读成员写操作被拒；只读成员可查看与下载但无写请求；Web JM-001 2/2、JM-005 3/3 通过 |
| 预算与费用 | `jm-009-budget-http.test.mts`、JM-010 API/Web | 预留、结算、释放、待核对、对账与预算上限；模拟器已验证，真实 Seedance 计费/回执未验；Web JM-009 2/2 通过 |
| 转写与标点 | `jm-004-recovery-http.test.mts`、`jm-transcription-policy.test.mts`、`jm-transcription-http.test.mts`；Web `jm-004-transcription.spec.mts` | QA-JM 本次复跑前两项分别 6/6、6/6 通过；旧测试断言按原版自动保存草稿语义修正并补核对后台正式任务仍为 `v2`、原文未落库后，Web 2/2 通过。当前共享工作树另跑 `jm-transcription-http` 有 3 项阶段推进断言失败，见下节，不宣称全量转写 HTTP 通过 |

## 首败、问题与处理

1. **JM-004 Web 交互期望漂移（已修复，产品代码未改）**：`apps/web/test/jm-004-transcription.spec.mts` 第 1 项在标点预览后刷新重开任务，期望 `narration-task-script` 回到已保存原文；实际刷新后恢复了预览时写入表单的未保存草稿文本。核对原版 `references/即梦自动生成工作台/app/editor-draft.js` 后确认：原版页面离开时自动保存编辑草稿，刷新后 `editorApply` 会恢复未保存的文案、设置与分镜，同时“编辑草稿不授权生成，也不改变已保存计划”。因此这是 JM-015 草稿恢复按原版语义生效后的旧测试漂移；产品行为不应回退。主线程已更新测试期望为恢复预览文案，并同时断言服务端任务仍为 `v2`、正式 `script` 仍是未修改原文，定向复跑 `JM-004` Web 2/2 通过。
2. **数据库定向直接调用临时错误**：直接以 `node --test` 调用数据库测试时曾出现临时 PostgreSQL `57P03 database system is in recovery mode`；按仓内标准命令 `pnpm --filter @optisensus/database test` 复跑退出 0、20/20 通过。未修改测试或数据库实现。
3. **真实生成阻塞**：无 Seedance 直连凭据、无 `video.generate` 模型档案、即梦正式接口与真人资料未放行；未调用真实付费 API，真实连续性、预算回执、取回、重做、合成与下载均缺少真实证据，不能用模拟器结果替代。
4. **当前共享工作树转写 HTTP 阶段断言（范围外，未修）**：额外运行 `jm-transcription-http.test.mts` 时 3 项失败，分别期望 `normalizing` 实际读到 `transcribing` 或 `saving`。`jm-transcription-policy.test.mts` 与 `jm-004-recovery-http.test.mts` 单独复跑均退出 0；`transcription-policy.ts` 与 `jm-transcription-policy.test.mts` 存在其他未提交改动且不在 QA-JM 写入范围，本次未改断言或实现，保持单列待对应负责人处理。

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

## 既有离线回归的未验项与阻塞清单（切换前）

1. 真实 Seedance 直连：凭据（`ARK_VIDEO_API_KEY`/`VOLCANO_API_KEY` 对应的独立 Seedance 密钥）、模型档案、正式授权、账号开通、预算/费用归属、具名责任人。
2. 真实获准样片生成口播与带看，以及真实 API 下的 9:16 首段 720p/后续 480p、首段尾帧、带看各段 480p 与服装连续性、真实取回/重做/合成/下载。
3. 真实 Seedance 丢回执与重复通知下的原授权查单、单次结算、真实计费与失败计费口径；“手工导入仅验恢复”只验证恢复/重做链路，不能替代真实生成。
4. 真实火山 Seedance API 差异（提示词长度、样片/普通时长下限、像素与尾帧约束、`asset://` 真人规则）。
5. 真人肖像、声纹与音色授权及真实音色参考；官方无水印书面确认及真实产物水印状态。
6. 真实 COS 联调与真实媒体处理服务（本轮仅本地 COS 模拟器与媒体模拟器）。

结论：本票已完成当前 HEAD 可执行的离线独立复核并保留真实首败与缺口；本地模拟项按工单记录勾选，真实条件仍缺失，**不得签收，状态保持 `in-progress`，真实生成、授权、费用、无水印和 COS 门禁均未勾选**。待负责人提供正式档案、参考链接、授权与测试环境后，按同样公开入口复跑真实业务样片、费用、无水印及 COS 证据。

## 当前部署 Seedance 单次尝试（2026-12-27 UTC）

在 `tc-agent-runtime/platform-api 0.1.0`、提交 `14e58961` 的测试部署上，对 `volcengine-seedance-2-5-default` 仅提交一次纯文本、9:16、480p、4 秒、开启水印、静音、无参考的请求，随后只读查询一次，没有重投。脱敏记录在 [QA-AI 共用证据](QA-AI/real-20261227/seedance-real-20261227.json)：调用 463 ms 后以 `MODEL_PROVIDER_REJECTED`、`retryable=false` 失败，无供应商任务号、输出和用量，未形成可验收视频任务。该次结果确认当前供应商账户或凭据仍不能创建任务；不证明口播、带看、参考、真人、音色、无水印或费用链路，QA-JM 维持 `in-progress`。

## 9aee HappyWan reference 真实调用（2026-12-27 UTC）

**版本边界**　真实调用记录在 release `9aee77e81c74`（commit `9aee77e81c7470132814efce773a32d39d555ba4`，`dirty=false`），是本次取证时部署版本 `14e58961` 的祖先；`9aee` 到 `14e58961` 在模型目录内仅调整出站解析与相关测试，另有 COS、媒体执行器和 PostgreSQL 夹具等变更，HappyWan provider 未变。不得写成在 `14e58961` 上发起。

**实际调用**　invocation `da508f28-fab5-4fac-9add-94b9fd873f91`，provider request `a4f355d9-3ea3-4c6a-bd6a-e259168881ac`，状态 `succeeded`。参考输入为 `crate-9aee.mp4`（role `reference`，SHA-256 `8714907c…365521cc`）和 `voice-9aee.wav`（role `audio_reference`，SHA-256 `68c23962…b62de7`）；参数为 `durationSec=2`、`watermark=true`、`generateAudio=false`、`omniReferenceTaskType=reference`，480p、9:16。

**产物与费用**　产物为 H.264 480×854、24 fps、49 帧，实际 2.041667 秒（261,647 字节，SHA-256 `a8eb8fdc1f28335d961d8d4cb4edda7dd725d55dc5f10a5f27aca26840a0c743`），画面可见 `AI Generated` 水印。平台回执 `durationMs=2000` 与下载后实际媒体验证时长不同。用量记录 `state=unknown`、`quantity=0`，`provider_fee_micros` 为 `null/unknown`，实际费用未知。

**证据与结论**　[脱敏调用与计量](QA-AI/real-20261227/remote-successful-invocations-20261227.json)、[MediaKit 与媒体回放统计](mediakit-20261227/remote-9aee-verification.json)、[真实成片截图](mediakit-20261227/remote-9aee-happywan.png)。该调用关闭了平台侧“HappyWan 仅纯文本冒烟”的旧缺口，但仍未验证 Optisensus 业务全链路、真实人物/音色授权、官方无水印、费用结算与真实 COS 清理，因此不改变 `in-progress` 状态。

## 所选接口的最小真实样片复查（2026-12-28 UTC）

复用 QA-AI 上节所列 HappyWan 参考视频原单。业务 `9d424897` 通过已部署中台 `14e58961` 核验原主体，订单、用量 GET 均为 200，关联一致，单条成功回执。对已保存版本重新申请短时授权 201，下载 200，完整解码 49 帧，261,647 字节，SHA-256 与原件一致。见[回执、时长与摘要](qa-final-1228/cloud-9d424897.json)。没有新建视频订单。该结果只满足与 QA-AI 共用的接口冒烟项。

供应商用量未知，未确认实扣。成片仍有水印。跨段连续性、业务档案、真人与音色授权、真实 COS 和带看流程仍需独立核对。带看本机回归另发现仅首段时长冲突时第二段自定义场景和服装被重置，需独立修复及回访，不签整票。

## 独立中台转写及视频核价

2026-12-28 UTC，业务 `520dcb2c`、独立中台 `0e29dc19`，正式 HTTP 与测试身份。合成视频的 10.078 秒音轨只提交一次，百炼返回 34 字一段。重启后同单同账，业务撤权后 403，无新增出站。用量未知，账单 pending，预留 100 token 待核。HappyWan 五秒 720p、480p 均 409 PRICE_NOT_FOUND，未预留、未生成。既有带水印样片不能证明无水印或跨段连续性。已释放素材并清理临时库。

**视频费用记录范围**　当前按实际渠道分别记录报价、用量及供应商确认实扣，精确核价暂缓。第三方通道未披露时保留未知，不套用直连价。五秒无参考的 HappyWan 与 Seedance 各两档，四次询价均 409 PRICE_NOT_FOUND。未创建价目或改变预算放行逻辑。

## 2026-12-28 对标时长与计量

[16 项入口与分支](QA-actions-jm.md)列出原版、确认稿、HTTP、页面和渠道。首败为 11 秒对标显式选择返回 422，自动按文案得到 10 秒。`bf19ac7f` 经 `ff3ac974` 合入，两路均为 11 秒，换片 10 秒、校速 12 秒和手填优先均已复测。损坏素材保留旧稿且不发分析单。[实页](QA-AI/jm-005-duration.png)及[校速回环](QA-AI.md)均用合成素材。历史 HappyWan 仅两秒带水印且未生成音频，Seedance 拒绝无产物。真实连续性、授权人声和无水印仍未通过，未知报价与实扣按渠道留空。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　358663c1、2a2ed621、5f420f56、1cc8b7f2、02e361bd。

复跑　在 apps/api 执行 `node --test test/qa-spjm-recovery-http.test.mts` 和 `node --test --test-name-pattern="JM 视频定价拒绝" test/jm-009-budget-http.test.mts`，在 apps/web 配置本机 OPTISENSUS_RUNTIME_ROOT 后运行 `node --test test/qa-jmbill-cross.test.mts`。

结果　两处定价首败 403，补本次开通号后语音 15/15、视频回环 3/3、缺号及错号 1/1。正向 201，拒绝不占版本，转写前无模型提交、预留或实扣。进度 16/16、模拟合成 4/4 分别见 [进度](JM-PROGRESS.md) 与 [水印](JM-WATERMARK.md)。仍需完成 MP-VIDEO-PRICE 前置和混合报价分段全链核对。

原始记录　../sh-ai-mode-1228/.cache/qa-ai-fixtures/ 下 report.md、red-api、red-web、scan、api-final、wrong、web，归档 ic011-import-qa/jm-progress/final.log。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

相邻工作树路径以业务仓工作树根目录为起点。

<a id="development-close-1228"></a>

## 2026-12-28 · QA-JM 开发签收

版本　业务主线 6644368c，计价页面复验 397904f6，双仓回归 7ee753e7，中台 c337e501。002c3687、7ee753e7 与源提交 3d95c67d、14820b23 的 Git 树分别相同。核对 7ee753e7 至 6644368c 的变更，JM 业务实现和双仓回归文件无变化。以下按实际执行版本复用，不计作 6644368c 全量重跑。

复跑　按下列记录在业务根执行 `pnpm build:business`，指定已构建的本机中台 `OPTISENSUS_RUNTIME_ROOT`，使用隔离 PG 16.9、Compose Redis、本机签名 HTTP、合成供应商与离线 Chromium。在 apps/web 用各批次日志首行的 PG 预载参数执行 `node --test --test-concurrency=1 --test-timeout=239000 test/qa-jmbill-cross.test.mts`，按混价五例和断流重启两例分组。页面确认及零价分支复用 [MP-VIDEO-PRICE](MP-VIDEO-PRICE.md#development-close-1228)。

结果　[16 项动作索引](QA-actions-jm.md)与前轮素材、双遍转写、语速、片段复核、合成下载、独立剪辑稿及回收保护记录沿用。新增双仓组源树 5/5、2/2。合入后独立复验两次混价组均 4/5，带看分拆 1/1，重启组 2/2，去重七项均有通过记录。MP-VIDEO-PRICE、[JM-WATERMARK](JM-WATERMARK.md) 与 [JM-PROGRESS](JM-PROGRESS.md) 的开发前置已满足。

- 口播首段 720p、后段 480p 双向混价。正向仅预留 5.000125 元一次，反向预留 6.000150 元两次。两种顺序含重做各三单，模拟净支出各 9.75 元。变价 409 后无新增请求、预留或派单。
- 带看各段 480p。首段及继承首段服装后的续段分别撤权，均返回 403，账户、请求、分录和派单数不变。首段无价零预留，续段管理员估价 6.000150 元，换渠道报价后旧重做预览返回 409。重新确认 6.461700 元才增单。重启后首段不变，第二段 v1 摘要保留、v2 激活，三单扣退后净额 7.75 元。
- 签名提交受理 202 后中断业务进程，双端重启，90 秒租约自然到期后仅同键查原单 200，调用号和用量号不变。有价仅预留一次，无价零预留。取消、失败及无价重启后取消均核对错单拒绝、并发重复账单、迟扣 3.25 元、两笔各 1 元冲正及净额 1.25 元。

**首败与边界**　两轮带看首段均报 502 `JM_REFERENCE_PROCESS_FAILED`。首轮隔离副本缺 Python 环境，补齐后仍出现一次，未确定根因。原断言单跑通过，计价页面另有完整复跑。保留以往 JM-006 续段 500 和进度页 502 的观察记录。独立稿仅签导出和跨任务拒收，文件回导范围由 [QA-PARITY](../human-acceptance.md#qa-parity) 裁决。

**真实与人工**　历史 HappyWan 纯文本及 9aee 音视频参考仅覆盖对应回执，费用未知。Seedance 未受理，未用其他渠道代签。按[即梦人工清单](../human-acceptance.md#qa-jm)另核正式账号、实收附件、跨段人物服装和声画连续性、试听与签字。实拍和声音权利、无水印声明、真实账单及 COS 分别见[许可](../human-acceptance.md#eng-rights)、[标识](../human-acceptance.md#jm-watermark)、[财务](../human-acceptance.md#mp-video-price)和[存储](../human-acceptance.md#eng-cos)。本轮未外联或付费。

原始记录　从同级工作树父目录查阅以下私有证据。

- `qa-shared-final-1228/.cache/qa-jm-current-1228/` 的 report.md、matrix.json 及 `qa-shared-final-1228/.cache/qa-jm-close-1228/` 的 report.md、mixed-final.log、restart-final.log、preview-true.png。
- `eng-cos-close-1228/.cache/verify-qa-jm-merge-1228/` 的 versions.log、mixed.log、mixed-replay.log、tour.log、restart.log、audit.txt 和 preview-true.png。audit.txt 含退出码、逐单净额、同键核对与批次回收。
