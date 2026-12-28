# QA-JM · 【即梦自动生成工作台】16 项独立验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV、JM-011、JM-015、JM-016

**签收前置**　MP-VIDEO-PRICE、JM-WATERMARK、JM-PROGRESS

**Status:** done

**JM-009～011 缺号复验**　原调用终态暂缺用量号时保留预留，恢复原单后并发刷新仅结算一次。已补 [HTTP 回归与离线验收证据](../evidence/QA-JM.md#终态回执缺号恢复)。真实业务档案、授权、计费、取回和 COS 仍待验。全仓检查另受 QA-RUNTIME 工单命令校验阻断。

**原任务归属**　QA-JM

**负责人**　本机 Codex（GPT-6.3 Astra，本工作树 `work/qa-jm-close-1227`；承接既有离线验收）

**复用核对**　以当前 HEAD `367a2c7c` 复核 ENG-ENV、ENG-RIGHTS、JM-001～JM-016 相关证据、提交与当前实现，复用临时 PostgreSQL、本地 COS 文件系统模拟器、MP-005/MP-003 本机模拟器、离线 Chromium 与现有 API/Web 测试入口。本轮没有重做既有业务能力，也未修改产品代码、共享文档、其他 QA 票或 `references/`，只更新本票证据与当前 HEAD 实测截图。此前独立收口已修复 HappyWan 视频档案参数适配并补充 HTTP 回归，且修复 JM-009～011 用量串单、JM-008/010 模拟素材摘要碰撞；本轮复核这些实现，没有重复改写。离线模拟覆盖口播/带看、预算、重复刷新与丢回执、原单恢复、停止/取消、单段重做、参考/服装/尾帧连续性、合成/下载、回收站和草稿轮次。真实业务档案、参考链接、真人及音色授权、实际费用、无水印条件、真实连续性和真实 COS 均未验，不记作签收。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-JM.md、Optisensus/.scratch/delivery/evidence/QA-JM.md、Optisensus/.scratch/delivery/evidence/QA-JM/01-narration-initial.png 至 07-async-refreshed.png、Optisensus/apps/api/src/jm/generation-plan.ts、Optisensus/apps/api/test/jm-004-recovery-http.test.mts、Optisensus/apps/api/test/jm-happywan-profile.test.mts

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**验收证据**　evidence/QA-JM.md

**人工验收**　[未完成项目与通过标准](../human-acceptance.md#qa-jm)

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/QA-JM.md#close-1228)

**开发签收**　[6644368c / 397904f6 收口记录](../evidence/QA-JM.md#development-close-1228)覆盖本票开发验证。此前进度和首败保留供追溯。[正式账号、渠道实收、跨段连续性与听评](../human-acceptance.md#qa-jm)、[实拍肖像与音色授权](../human-acceptance.md#eng-rights)、[渠道标识与权益](../human-acceptance.md#jm-watermark)、[真实扣退](../human-acceptance.md#mp-video-price)及[云存储](../human-acceptance.md#eng-cos)按各自范围另验。真人资料和无水印权益不作为当前合成样片的前置。

## 验收标准

- [x] **QA-JM**　仅开即梦，用固定回执覆盖口播与带看的分段、参考传递、预算、重做、合成和下载。
- [x] 在模拟环境注入丢回执和重复通知，原授权查单且只结算一次，手工导入仅验恢复。
- [x] 离线核对 9:16 口播首段 720p、后续 480p 及第一段尾帧，带看各段 480p 与服装参考版本传递。
- [x] 按负责人决定，与 QA-AI 共用所选视频接口的最小真实生成、取回、保存与用量证据。同一接口无需逐模式反复付费。真实 COS 按 ENG-COS 验收。
- [x] 按 [JM-WATERMARK](JM-WATERMARK.md) 验证保留渠道标识的模拟合成、下载与版本重开。实际渠道连续性单独验收。
- [x] 按 [MP-VIDEO-PRICE](MP-VIDEO-PRICE.md) 验证有报价、仅管理员估价、无报价仍可提交、迟到账单及重复回执。费用未知和确认零元分列。
- [x] 按 [JM-PROGRESS](JM-PROGRESS.md) 实测口播、带看及单段重做的自动更新、返回恢复、完成提示和终态停查，核对草稿不被覆盖、原单不重发、账本不重复。

## 当前工作树独立复验

JM-009～011 修复成片激活后用量串单导致原单无法自动补结的问题。恢复正确明细后重复刷新，原成片 v1 保留，500 预留归零，80 只结算一次。JM-008/010 修复模拟换片同音高导致摘要相同的夹具问题。[复验与截图](../evidence/QA-JM.md#当前工作树独立复验)。真实联调仍阻断。

本轮定向 API 547/547，Web 73/73，Chromium 4+1，双仓本机计费 3/3，契约 88/88，数据库、两端包类型检查、定向 lint/format 和 formal 通过。上轮 3 项转写失败本轮通过。全仓 verify 复跑仍受 MP-003 未使用导出、FrameJobView 测试类型和 task-* lint 阻断。

## JM-010 / JM-011 回执复验

查单曾覆盖原供应商号，取消曾接受其他模型的终态。现由 `generation-apply.ts` 在任务锁内统一核对身份，配套调整 `generation-reconcile.ts`、`generation-reconcile-context.ts`、`generation-reconcile-marks.ts` 和 `jm-happywan-profile.test.mts`。冲突保留原单和预算，恢复后只结算或释放一次。[本地证据](../evidence/QA-JM.md) · [查单实测](../evidence/QA-JM/receipts/original.png)。

中台适配器等 56/56，修复后定向 API 53/53，Web 36/36，数据库、契约、两端类型检查及定向 lint/format 通过。架构边界 33 项通过，fitness 因范围外 14 项失败。QA-SHARED 三项依赖已复跑。上轮转写失败与真实业务阻断保留，本轮零外部调用，保持 `in-progress`。

## 并行收口

本轮在 `feature/sunwentong` 工作树复验 JM-001～016。新增 [HTTP 回归](../../../apps/api/test/jm-happywan-profile.test.mts) 覆盖口播两段、带看三段的档案版本、同装与换装参考，丢回执后并发刷新只激活一个版本、单笔结算。跨仓本机回环计费 3/3 通过。新增离线浏览器截图在 [QA-JM/recheck](../evidence/QA-JM/recheck/)。[本轮证据](../evidence/QA-JM.md) 记录临时 PostgreSQL、网关模拟、首败与复验。

Seedance 直连 403，既有 HappyWan 冒烟仅验证无参考的静音视频，临时档案已清理。业务档案、受控参考、真人和音色授权、真实费用、水印权益、跨段连续性及真实 COS 仍待确认。本轮新增真实调用 0，保留 `in-progress`。

离线 Chromium 19/19、Web 单测 62/62、MP-005 契约 36/36、数据库和两端类型检查通过。API 489/492，转写阶段 3 项单独复跑仍失败。架构测试 33 项通过，fitness 因范围外 5 项可维护性问题退出 1。位置与结果见本轮证据。

## 先前复测记录

当前 HEAD 的 16 项模拟路径见 [QA-JM 验收证据](../evidence/QA-JM.md)。本轮 API、Web 与数据库定向回归、`pnpm check`、文档检查和 `git diff --check` 通过，未复现新的行为缺口；`pnpm architecture --fitness` 的当前仓内既有维护性债务与 `pnpm verify` 的 3 个既有未使用导出仍失败，本轮未改源码或基线。各 JM 现有工单仍是前置证据，本票不代替真实供应商、授权、费用与存储验收。提交范围、命令、通过数、首次失败、截图和未验项均保存在证据中。

**当前进度（2026-12-27）**　本地合成环境下的口播、带看、预算、重复通知/丢回执、原单恢复、停止与取消、单段重做、参考/服装及尾帧连续性、合成与下载、回收和草稿轮次已按当前代码复跑。外部阻断仍为真实业务档案与账号开通、经授权参考链接、真实 Seedance/视频模型凭据、真人及音色授权、实际费用与失败计费口径、官方无水印确认、真实生成连续性和真实 COS 联调；不得由本机模拟结果替代。

**既有真实冒烟（2026-12-26，仅作共享参考）**　火山直连提交返回 403 后，负责人指定改用阿里 HappyWan。共享的[纯文本视频实测](../evidence/QA-AI/happywan-smoke-20261226.json)覆盖一次非真人、无参考创建、查单、取回、保存与回读，实扣未知；本轮没有新增任何供应商调用，也不能据此签收口播、带看、真人、音色或无水印交付。

**配置与签收**　任何模型均通过 MP-005 统一模型网关选择，工作台不得写死供应商或自动换档重投。JM 选择已授权、已发布的 `video.generate` 档案，按模型及版本核对参考能力、真实价目和预算。HappyWan 480P 的独立样片待遇、外部可读的受控参考链接、真人/声纹/音色授权、真实连续性与取回、实扣和官方无水印仍待核验。真实 COS 独立按 ENG-COS 验收。保持 `in-progress`。

**前次进度（2026-12-26，太平洋时间）**　QA-JM 复验修复了未声明 `draft` 的档案在提交前被拒绝的问题，口播两段和带看首段已通过[离线请求转换核对](../evidence/QA-JM.md#happywan-兼容性复验)。`jm-happywan-profile.test.mts` 已覆盖口播首段 720p、口播第二段 480p（尾帧）与带看首段 480p；JM-004 参数边界回归也已收紧。定向 15 文件退出 0，`jm-transcription-policy` 与 `jm-004-recovery-http` 分别通过；共享工作树另有 3 项转写 HTTP 阶段断言失败，详见证据。

**当前真实尝试（20261227 UTC）**　同版中台 `14e58961` 对 Seedance 纯文本 480p 仅提交并查询一次，返回 `MODEL_PROVIDER_REJECTED`、`retryable=false`，无任务号、输出或用量，未重投。见 [脱敏记录](../evidence/QA-AI/real-20261227/seedance-real-20261227.json) 与 [QA-JM 当前尝试](../evidence/QA-JM.md#当前部署-seedance-单次尝试2026-12-27-utc)。供应商账户或凭据不可用仍是外部阻断，不改变 `in-progress` 状态。

**HappyWan reference 真实调用（2026-12-27 UTC，release `9aee`）**　中台 release `9aee77e81c74`（当前部署 `14e58961` 的祖先，HappyWan provider 未变）完成一次视频+音频参考的 `omniReferenceTaskType=reference` 调用，invocation `da508f28-fab5-4fac-9add-94b9fd873f91`，`succeeded`。产物 480×854、24 fps、49 帧、实际 2.041667 秒，带 `AI Generated` 水印；回执 `durationMs=2000` 与媒体验证时长不同；用量 `unknown/0`、费用未知。见[证据](../evidence/QA-JM.md#9aee-happywan-reference-真实调用2026-12-27-utc)和[真实成片截图](../evidence/mediakit-20261227/remote-9aee-happywan.png)。平台侧不再只有带水印纯文本冒烟，但业务全链路、真人/音色授权、官方无水印、费用与真实 COS 仍阻断，继续 `in-progress`。

**2026-12-28 更新**　[独立中台实测](../evidence/QA-JM.md#独立中台转写及视频核价)确认转写、查单和业务撤权。视频核价缺价格，未新增生成。末项保持未签。

**计费记录范围**　按[最新决定](../cny-decision.md)记录实际渠道的报价、用量和实扣。缺报价可用管理员估价，两者都没有也允许生成。明确提示金额未知和超预算风险。已有价格的核额、权限、版本和重复提交保护不变。

**本次签收范围（2026-12-28）**　仅用合成人物和合成音色。真人专项另列未验。HappyWan 仅作功能测试，允许保留 AI 水印，无水印权益不作本次功能签收前置。后续目标为 Seedance。历史样片仅覆盖有证据的生成、查单、下载及解码，不能据此签收跨段连续性、实扣或 Seedance。前文缺价停单与无水印阻断为历史记录。
