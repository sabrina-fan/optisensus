# 功能地图

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

62 个功能，118 个命名空间，801 个可调用导出或工厂成员，1236 条登记。待验证 1080，边界 154，实际可用（离线读取） 2。跨功能操作按登记行去重。

## [ic](ic.md)

| 编号 | 功能 | 操作数 | 命名空间 |
|---|---|---|---|
| [IC-001](ic.md#ic-001) | 画布项目管理 | 26 | `ic.canvas`、`ic.canvasAccess`、`ic.canvasBundle`、`ic.canvasPackage`、`shared.bundles` |
| [IC-002](ic.md#ic-002) | 画布视图与编辑 | 10 | `ic.canvasMedia`、`ic.canvasClipboard` |
| [IC-003](ic.md#ic-003) | 媒体节点与连线 | 92 | `ic.canvas`、`ic.canvasMedia`、`ic.canvasNodes`、`ic.nodeWorkflow`、`ic.nodeWriteback`、`ic.nodeMediaEdit`、`ic.nodePromptSnapshot`、`ic.canvasPng`、`ic.image`、`ic.imageProfiles`、`ic.video`、`ic.generationPrompt`、`ic.voiceClone` |
| [IC-004](ic.md#ic-004) | 摄像机与全景图 | 3 | — |
| [IC-005](ic.md#ic-005) | 三维导演台 | 19 | `ic.director`、`ic.directorActor`、`ic.directorModels`、`ic.panorama`、`ic.canvas`、`shared.personalAssets`、`shared.bundles` |
| [IC-006](ic.md#ic-006) | 图片工作流 | 20 | `ic.imageWorkflow`、`ic.workflowBatch` |
| [IC-007](ic.md#ic-007) | AI 图片创作 | 43 | `ic.image`、`ic.imageProfiles`、`ic.imageEdit`、`ic.imageUpload`、`ic.generationHistory`、`ic.generationPrompt`、`ic.canvas`、`shared.upload` |
| [IC-008](ic.md#ic-008) | AI 视频创作 | 36 | `ic.video`、`ic.videoAccess`、`ic.videoRequests`、`ic.generationPrompt`、`ic.generationHistory` |
| [IC-009](ic.md#ic-009) | 提示词库 | 15 | `ic.promptLibrary`、`ic.generationPrompt`、`shared.personalAssets` |
| [IC-010](ic.md#ic-010) | 画布助手与工具调用 | 33 | `ic.assistant`、`ic.hypitBuild`、`ic.hypitFile`、`ic.hypitTransfer`、`shared.models`、`ic.remake` |
| [IC-011](ic.md#ic-011) | 我的素材与素材库 | 27 | `ic.canvasLibrary`、`shared.personalAssets`、`shared.personalPreviews`、`shared.bundles` |
| [IC-012](ic.md#ic-012) | 账号与管理后台 | 21 | `shared.auth`、`shared.admin`、`shared.models`、`shared.budgetReview`、`ic.promptLibrary` |
| [IC-013](ic.md#ic-013) | Hypit 创作入口 | 47 | `ic.hypit`、`ic.hypitStudio`、`ic.hypitBuild`、`ic.hypitFile`、`ic.hypitTransfer`、`ic.video`、`shared.upload`、`ic.popostHandoff`、`ic.remakeUpload` |
| [IC-014](ic.md#ic-014) | Popost 视频创作 | 27 | `ic.popost`、`shared.upload`、`ic.popostHandoff`、`ic.video`、`shared.bundles`、`shared.models`、`ic.remakeUpload` |
| [IC-015](ic.md#ic-015) | 视频复刻 | 38 | `ic.remake`、`ic.remakeUpload`、`ic.remakePlan`、`shared.upload`、`shared.bundles`、`shared.models` |
| [IC-016](ic.md#ic-016) | 视频深度捕捉 | 12 | `ic.depth`、`ic.depthSource`、`shared.preview` |
| [IC-017](ic.md#ic-017) | 脚本视频与示例工程 | 24 | `ic.scriptVideo` |

## [cy](cy.md)

| 编号 | 功能 | 操作数 | 命名空间 |
|---|---|---|---|
| [CY-001](cy.md#cy-001) | 工程剪辑 | 22 | `cy.editor`、`cy.editorDelivery`、`cy.sound`、`shared.preview` |
| [CY-002](cy.md#cy-002) | 本地素材与自动选镜 | 12 | `shared.library`、`cy.frameStudio`、`cy.libraryVideo` |
| [CY-003](cy.md#cy-003) | 代码动画 | 35 | `cy.animation`、`cy.animationSpoken`、`cy.cyAssets`、`cy.editor`、`cy.scriptPairing`、`shared.preview`、`shared.bundles`、`shared.upload`、`cy.scriptPairingUpload` |
| [CY-004](cy.md#cy-004) | 口播原片与文案配对 | 21 | `cy.scriptPairing`、`cy.scriptPairingUpload`、`shared.upload`、`shared.models` |
| [CY-005](cy.md#cy-005) | 参考片研究与风格提案 | 35 | `cy.referenceProposal`、`cy.cyAttempt`、`cy.cyAssets`、`cy.editor`、`shared.bundles`、`shared.upload`、`cy.scriptPairingUpload`、`shared.preview`、`shared.models` |
| [CY-006](cy.md#cy-006) | 截图与样片审批 | 33 | `cy.editApproval`、`cy.editApprovalOriginal`、`cy.projectHistory`、`cy.animation`、`cy.editor`、`cy.editRevision`、`cy.referenceProposal` |
| [CY-007](cy.md#cy-007) | 取帧批注与多轮改片 | 64 | `cy.editRevision`、`cy.editRevisionRetry`、`cy.frameJobs`、`cy.frameStudio`、`cy.cyAttempt`、`shared.upload` |
| [CY-008](cy.md#cy-008) | 暂停续作与历史版本 | 25 | `cy.editApproval`、`cy.projectHistory`、`cy.bookCreation` |
| [CY-009](cy.md#cy-009) | 风格图鉴与模板 | 17 | `cy.gallery`、`cy.cyAssets`、`shared.bundles` |
| [CY-010](cy.md#cy-010) | 书架与 PDF 导入 | 7 | `cy.bookStudio`、`cy.bookPages` |
| [CY-011](cy.md#cy-011) | 图书剪辑与一键出片 | 48 | `cy.cyAttempt`、`cy.bookStudio`、`cy.bookCreation`、`cy.cyAssets`、`cy.frameJobs`、`cy.frameStudio`、`cy.gallery`、`cy.scriptPairingUpload`、`shared.bundles`、`shared.upload`、`shared.models` |
| [CY-012](cy.md#cy-012) | 图书创作模式 | 12 | `cy.bookCreation`、`cy.bookStudio`、`cy.bookBatch`、`cy.projectHistory` |
| [CY-013](cy.md#cy-013) | 原稿校对与截图插入 | 9 | `cy.manuscript`、`cy.editor`、`shared.preview` |
| [CY-014](cy.md#cy-014) | 动作音效与配乐 | 29 | `cy.sound`、`cy.cyAssets`、`shared.bundles`、`shared.upload`、`cy.scriptPairingUpload`、`cy.bookCreation`、`cy.bookBatch` |
| [CY-015](cy.md#cy-015) | 图书批量出片 | 11 | `cy.bookBatch`、`cy.bookCreation`、`cy.bookStudio` |
| [CY-016](cy.md#cy-016) | 成片、字幕与工程交接 | 17 | `cy.editorDelivery`、`cy.bookDownload`、`cy.editor`、`cy.bookStudio` |

## [jm](jm.md)

| 编号 | 功能 | 操作数 | 命名空间 |
|---|---|---|---|
| [JM-001](jm.md#jm-001) | 口播任务 | 23 | `jm.narration`、`jm.form`、`jm.tasks`、`jm.save` |
| [JM-002](jm.md#jm-002) | 人物与音色素材库 | 30 | `jm.library`、`jm.tasks`、`jm.parts`、`jm.narration` |
| [JM-003](jm.md#jm-003) | 平台登录与模型授权 | 10 | `jm.narration`、`jm.tasks`、`jm.models`、`jm.presets` |
| [JM-004](jm.md#jm-004) | 语音转写与标点恢复 | 20 | `jm.transcription`、`jm.models`、`jm.parts`、`jm.tasks` |
| [JM-005](jm.md#jm-005) | 语速校准与均衡分段 | 8 | `jm.tasks`、`jm.narration` |
| [JM-006](jm.md#jm-006) | 连续口播与镜头提示词 | 17 | `jm.tasks`、`jm.uploads` |
| [JM-007](jm.md#jm-007) | 场景带看与路线规划 | 28 | `jm.tour`、`jm.tourActions`、`jm.presets`、`jm.tasks`、`jm.narration` |
| [JM-008](jm.md#jm-008) | 人物、服装与产品参考 | 32 | `jm.references`、`shared.upload`、`jm.presets`、`jm.tasks` |
| [JM-009](jm.md#jm-009) | API 费用估算与预算上限 | 17 | `jm.tasks`、`jm.narration`、`jm.submissions` |
| [JM-010](jm.md#jm-010) | 生成前检查与分段提交 | 20 | `jm.tasks`、`jm.generation`、`jm.submissions`、`jm.narration`、`jm.review` |
| [JM-011](jm.md#jm-011) | 中断恢复与停止 | 11 | `jm.generation`、`jm.submissions`、`jm.review`、`jm.downloads` |
| [JM-012](jm.md#jm-012) | 单段重做 | 8 | `jm.generation`、`jm.submissions`、`jm.tasks` |
| [JM-013](jm.md#jm-013) | 语音与片段复核 | 25 | `jm.review`、`jm.models`、`jm.parts`、`jm.downloads`、`jm.tasks` |
| [JM-014](jm.md#jm-014) | 视频合成与保存 | 13 | `jm.finals`、`jm.downloads`、`jm.narration` |
| [JM-015](jm.md#jm-015) | 模板复用与剪辑草稿 | 21 | `jm.rounds`、`jm.downloads`、`jm.references`、`jm.narration`、`jm.tasks` |
| [JM-016](jm.md#jm-016) | 任务回收站 | 7 | `jm.recycle` |

## [shared](shared.md)

| 编号 | 功能 | 操作数 | 命名空间 |
|---|---|---|---|
| [SH-001](shared.md#sh-001) | 创作项目 | 16 | `shared.workspace`、`shared.projectIntent`、`shared.accessGuard`、`shared.projectCover` |
| [SH-002](shared.md#sh-002) | 素材中心 | 70 | `shared.fileIntake`、`shared.referenceEntry`、`shared.referenceBatch`、`shared.referenceAnalysis`、`shared.preview`、`shared.gallery`、`shared.library`、`shared.assetCatalog`、`shared.personalAssets`、`shared.personalPreviews`、`shared.bundles`、`shared.upload`、`shared.integration` |
| [SH-003](shared.md#sh-003) | 任务中心 | 7 | `shared.integration`、`shared.gallery` |
| [SH-004](shared.md#sh-004) | 模型接入 | 22 | `shared.models` |
| [SH-005](shared.md#sh-005) | 创作工作流 | 13 | `shared.workflow` |
| [SH-006](shared.md#sh-006) | 模板与版本 | 46 | `shared.draft`、`shared.workflow`、`shared.gallery`、`shared.prompts`、`shared.bundles`、`shared.bundleAdmin` |
| [SH-007](shared.md#sh-007) | 作品交付 | 23 | `shared.delivery`、`shared.draft`、`shared.projectCover` |
| [PL-001](shared.md#pl-001) | 组织、工作空间与角色 | 33 | `shared.auth`、`shared.identity`、`shared.workspace`、`shared.admin` |
| [PL-002](shared.md#pl-002) | 统一用量与配额 | 21 | `shared.admin`、`shared.budgetReview`、`shared.workspace`、`shared.integration` |
| [PL-003](shared.md#pl-003) | 计算资源调度 | 1 | — |
| [PL-004](shared.md#pl-004) | 扩展注册与版本兼容 | 2 | `shared.admin` |
| [PL-005](shared.md#pl-005) | 审计与可观测性 | 3 | `shared.admin`、`shared.diagnostics` |
| [PL-006](shared.md#pl-006) | 历史工程导入 | 3 | `shared.historyImport` |
