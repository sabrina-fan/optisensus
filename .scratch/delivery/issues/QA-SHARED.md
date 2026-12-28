# QA-SHARED · 【三个工作台】共用能力与独立运行

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-OFF、QA-APP、QA-CY、QA-IC

**签收前置**　QA-JM

**Status:** done

**原任务归属**　QA-SHARED

**负责人**　QA-SHARED 独立验收线程（Claude Code）

**复用核对**　复用既有 `apps/api/test/{projects,canvas,assets,preview,permissions,delivery,drafts,jm-016-recycle,worker-*}-*.test.mts`、`apps/api/test/{qa-policy,models,canvas-archive,editor-delivery,book-pdf,personal-assets,library,project-history}-*.test.mts`、`apps/web/test/{permissions,sh-004-models,sh-005-workflows,delivery,drafts,ic-001b-canvas-archive,jm-016-recycle,jm-015-draft-reuse,frame-studio,qa-frame-reopen,jm-004-transcription}.spec.mts` 与 `sh-002-preview-browser`、`cy-016-delivery-browser` 入口；本次新增 QA-SHARED 三工作台同名隔离/关闭回退、禁用 Agent 直连网关、双引擎预览与原片保护、关浏览器后独立 Worker 终态的定向测试，并补默认跳过的真实 COS/模型隔离联调入口，未修改产品行为。

**写入文件**　Optisensus/apps/api/test/qa-shared-agent-gateway.test.mts、Optisensus/apps/api/test/qa-shared-isolation-http.test.mts、Optisensus/apps/api/test/qa-shared-real-external.test.mts、Optisensus/apps/api/test/support/qa-shared-real-external-common.mts、Optisensus/apps/api/test/support/qa-shared-real-external-fixtures.mts、Optisensus/apps/api/test/support/qa-shared-real-external-cleanup.mts、Optisensus/apps/api/test/support/qa-shared-real-external-cos.mts、Optisensus/apps/api/test/support/qa-shared-real-external-model.mts、Optisensus/apps/api/test/support/qa-load-environment.mts、Optisensus/apps/api/test/support/qa-load-environment-support.mts、Optisensus/apps/api/test/support/qa-load-environment-types.mts、Optisensus/infrastructure/database/support/qa-storage-cleanup-runtime-db.mts、Optisensus/apps/api/test/support/qa-shared-shared-setup.mts、Optisensus/apps/api/test/support/qa-shared-export-rename-checks.mts、Optisensus/apps/api/test/support/qa-shared-delete-restore-checks.mts、Optisensus/apps/api/test/support/qa-shared-closure-checks.mts、Optisensus/apps/api/test/support/qa-shared-compare.mts、Optisensus/apps/api/test/support/qa-shared-cy.mts、Optisensus/apps/api/test/support/qa-shared-jm.mts、Optisensus/apps/api/test/support/qa-shared-observe.mts、Optisensus/apps/api/test/support/api-http-test-env.mts、Optisensus/apps/web/test/qa-shared-preview-browser.test.mts、Optisensus/apps/web/test/qa-shared-worker-browser.test.mts、Optisensus/apps/web/test/qa-windows-browser.test.mts、Optisensus/apps/web/test/support/qa-shared-preview-checks.mts、Optisensus/apps/web/test/support/qa-shared-worker-browser-checks.mts、Optisensus/apps/web/test/support/qa-windows-browser-driver.mts、Optisensus/apps/web/test/support/frame-studio-web-services.mts、Optisensus/.scratch/delivery/evidence/QA-SHARED.md、Optisensus/.scratch/delivery/evidence/qa-shared/、Optisensus/.scratch/delivery/issues/QA-SHARED.md、Optisensus/.scratch/delivery/ownership.md、Optisensus/.scratch/delivery/ticket-plan.md

**验收证据**　evidence/QA-SHARED.md

**人工验收**　[待核项目与通过标准](../human-acceptance.md#qa-shared)

**前次进度**　QA-JM 仍在验收。火山直连创建被拒，已按要求验证一次[阿里 HappyWan 非真人纯文本视频](../evidence/QA-AI/happywan-smoke-20261226.json)，未覆盖口播、带看、真人参考与无水印交付。[Windows 视觉基线](../evidence/UI-001.md)和[跨机画布操作](../evidence/QA-IC.md)已有实机记录。仍需锁定双仓提交复跑共享预览、后台任务与硬件差异检查。

**历史进度（2026-12-26）**　Optisensus `ebaf8361`（仅追加 Windows 测试驱动修复，产品源码与 `f00bb911` 一致）、tc-agent-runtime `b1dc0579`。业务仓[离线复验](../evidence/QA-SHARED.md#本轮离线复验)通过 348/348；本轮在新版测试树上复跑 13/13，补测 macOS Chromium/WebKit 与 Windows 11 无独显设备的 Chrome 160/Edge 159 预览、播放、清理和原片保护均通过。三台隔离、关闭回退、独立 Worker、授权降级及导出覆盖保持有效，中台只比对 6 项契约。

**本轮前测（2026-12-27）**　`feature/sunwentong` 在 `b6b26f3a` 加未提交改动上[定向复核](../evidence/QA-SHARED.md#未提交工作树定向复核)去重 174/175 通过。重建后本票核心 5/5、Worker 与恢复 37/37 通过。IC 新增 Hypit 后项目入口实际 3 个，权限测试清单仍为 2 个，首败单例 `0/1`。按公开页面行为补齐 Hypit 入口、项目归属、可写上传与返回导航断言后，[IC 单例复跑](../evidence/QA-SHARED.md#ic-导航回归修复与复验2026-12-27) `1/1`、完整权限浏览器套件 `6/6` 通过；`pnpm fix` 完成全工作区检查。既有 348/348 只作历史覆盖依据。

**2026-12-27 进度**　业务 `a3e8c699` 三台交叉授权 7/7，`2a1d96bc` 回收测试首败 3 个监听，修后为 0。macOS 与 sunlan 实机的四种浏览器、后台继续执行及驱动回归通过，见[四浏览器复验](../evidence/QA-SHARED.md#2026-12-27-三台隔离与四浏览器复验)。2026-12-27 当前 HEAD `367a2c7c` 已补真实外部隔离联调入口和精确登记清理夹具，复跑本票核心 6/6。真实 COS 与真实模型均因本机 DNS 将目标域名解析为特殊用途地址而被默认出站守卫阻断，尚未取得真实成功证据，见[真实外部联调核对](../evidence/QA-SHARED.md#真实外部联调核对2026-12-27)。

**2026-12-27 缺口**　[QA-JM](QA-JM.md) 仍为 `in-progress`。真实 COS 在平台启动探测即失败，独立直连探测仍为 403，权限与出站条件均未满足。真实模型在发起网络请求前返回 `OUTBOUND_URL_BLOCKED`，未形成用量或费用证据。真实 Seedance/视频接口、真人授权、音色与无水印交付仍缺证据，本票继续保持 `in-progress`。macOS 与 Windows 无独显设备矩阵已有历史实测，Windows 无头浏览器不把 `powerEfficient=false` 写成硬件解码卸载。

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**2026-12-28 独立验收**　[IC 真实文本、JM 真实转写和 CY 远端导出](../evidence/QA-SHARED.md#独立中台联调)均有成功回执。[真实 COS 代理路径](../evidence/ENG-COS.md#三台真实代理留存)通过。模型实扣未知，[三台真实直传与回退](../evidence/ENG-COS.md#三台正式浏览器直传)已过，[云端测试数据按决定留存](../evidence/ENG-COS.md#测试数据留存决定)，QA-JM 未签收，维持 `in-progress`。

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/QA-SHARED.md#close-1228)

**S1 验收对象（2026-12-28）**　下列首项保留原文。[逐次回读与负控](../evidence/QA-SHARED.md#s1-objects-1228)覆盖同账号同空间三台同名项目与同名素材在创作完成后的改名，以及画布包、剪辑工程快照和口播剪辑稿的同名交付。每次操作回读另外两台的内容与历史。删除与找回分别核对 IC 画布包重导新 ID、CY 工程历史成片原 ID 恢复、JM 口播任务原 ID 恢复。三台项目素材删除后重选均建新记录。未验顶层项目删除或原 ID 恢复。专属测试及回归 54/54，本票保持 done。

## 验收标准

- [x] **QA-SHARED**　同名工程分别改名、删除、恢复和导出。依次关闭其他工作台，在两端浏览器用无独显设备验证预览与原片保护。
- [x] 关闭模块不丢持有，单模块回退不影响其他结果，中台离线按授权边界降级。
- [x] 禁用 Agent 后固定流程仍能直接调用网关。关闭浏览器后已受理任务继续，未上传文件重新选择。分别回归三类入口、策略、权限、模型缓存及导出格式。

**范围更新（2026-12-28）**　[QA-JM](QA-JM.md) 本次仅验合成人物及合成音色。真人专项另列未检。UI-001 的 [macOS 与 Windows 复验](../evidence/UI-001.md#逐台授权后双端复验)已覆盖 50 个场景。跨端业务专项仍按各自实际版本签收。

**前次签收状态**　本票分项已有通过记录。[QA-JM](QA-JM.md) 的视频计价验证尚未完成，原签收前置仍有效。

**2026-12-28 开发签收**　[QA-JM](QA-JM.md) 和 [MP-VIDEO-PRICE](MP-VIDEO-PRICE.md) 已完成开发验证。业务 `c074e3e5` 与中台 `c337e501` 的[共享能力复验](../evidence/QA-SHARED.md#final-c074e3e5)通过，S1～S3 开发验收完成。真实 COS、渠道账单、Windows 实机和真实音色连续性按[人工清单](../human-acceptance.md#qa-shared)另验。
