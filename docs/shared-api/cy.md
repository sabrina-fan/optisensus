# cy 操作与签名

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

[源入口](../../apps/web/lib/business-api/cy.ts) · [登记清单](../../apps/web/lib/business-api/coverage/cy.json) · [客户端参数与返回](#signatures)

## CY-001

工程剪辑

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开当前工程及历史摘要](#op423) | 实际可用（离线读取） | [`cy.editor.fetchEditorState`](cy.md#fn105) |
| [读取指定工程修订](#op424) | 待验证 | [`cy.editor.fetchEditorRevision`](cy.md#fn104) |
| [初始化原片和时间线](#op425) | 待验证 | [`cy.editor.initializeEditor`](cy.md#fn106) |
| [保存时间线、字幕与素材替换修订](#op426) | 待验证 | [`cy.editor.saveEditorDraft`](cy.md#fn108) |
| [从旧修订另存副本并保留原草稿](#op427) | 待验证 | [`cy.editor.saveEditorDraft`](cy.md#fn108) |
| [提交口播停顿分析](#op428) | 待验证 | [`cy.editor.createEditorPauseTrimAnalysis`](cy.md#fn101) |
| [回读停顿候选与分析状态](#op429) | 待验证 | [`cy.editor.fetchEditorPauseTrimAnalysis`](cy.md#fn103) |
| [申请工程素材预览授权](#op430) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [预览首秒替换图片](#op431) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [预览首秒替换视频](#op432) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [枚举可替换素材](#op433) | 待验证 | [`shared.preview.fetchPreviewAssets`](shared.md#fn742) |
| [生成或复用工程预览](#op434) | 待验证 | [`shared.preview.ensurePreviewProxy`](shared.md#fn741) |
| [播放工程原片预览代理](#op435) | 待验证 | [`shared.preview.ensurePreviewProxy`](shared.md#fn741) |
| [为可见素材缩略图申请版本读取授权](#op436) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [读取工程素材和动画输入图片缩略图](#op437) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [读取素材视频缩略图并复用同版原片播放授权](#op438) | 待验证 | [`shared.preview.ensurePreviewProxy`](shared.md#fn741) |
| [按工程修订创建成片、字幕和工程包导出](#op439) | 待验证 | [`cy.editorDelivery.createEditorExport`](cy.md#fn109) |
| [按所选成片规格导出并核验画幅与字幕](#op440) | 待验证 | [`cy.editorDelivery.createEditorExport`](cy.md#fn109) |
| [回读导出历史和分项状态](#op441) | 待验证 | [`cy.editorDelivery.fetchEditorExports`](cy.md#fn112) |
| [确认和撤销停顿剪点](#op442) | 边界 | local |
| [按确认的停顿剪点缩短口播](#op443) | 边界 | server |
| [下载去除路径信息的工程修订JSON](#op757) | 边界 | local |

## CY-002

本地素材与自动选镜

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [读取素材、分类和选镜记录](#op444) | 待验证 | [`shared.library.listLibraryItems`](shared.md#fn713) |
| [比对重选文件夹清单](#op445) | 待验证 | [`shared.library.compareLibraryFiles`](shared.md#fn710) |
| [上传新增或变更素材](#op446) | 待验证 | [`shared.library.uploadLibraryFile`](shared.md#fn716) |
| [删除素材条目](#op447) | 待验证 | [`shared.library.deleteLibraryItem`](shared.md#fn711) |
| [按书籍用途分类预占镜头](#op448) | 待验证 | [`shared.library.prepareLibrarySelection`](shared.md#fn714) |
| [确认选镜占用](#op449) | 待验证 | [`shared.library.transitionLibraryJob`](shared.md#fn715) |
| [取消选镜并释放占用](#op450) | 待验证 | [`shared.library.transitionLibraryJob`](shared.md#fn715) |
| [匹配素材库中视频的当前版本](#op451) | 待验证 | [`cy.frameStudio.listStudioAssets`](cy.md#fn134) |
| [按范围读取素材缩略图视频前缀](#op452) | 待验证 | [`cy.libraryVideo.readVideoPrefix`](cy.md#fn161) |
| [选择文件或文件夹并计算本地指纹](#op453) | 边界 | local |
| [从差异清单筛选待上传文件并检查书籍与分类](#op454) | 边界 | local |
| [按优先级排除已占用镜头并回退](#op455) | 边界 | server |

## CY-003

代码动画

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [为可见素材缩略图申请版本读取授权](#op436) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [读取工程素材和动画输入图片缩略图](#op437) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [申请配稿原片试听授权](#op456) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [试听配稿原片及已确认剪点](#op457) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [加载动画素材](#op458) | 待验证 | [`shared.preview.fetchPreviewAssets`](shared.md#fn742) |
| [列出可用动画配方](#op459) | 待验证 | [`cy.animation.fetchAnimationRecipes`](cy.md#fn8) |
| [按类别查询动画模板](#op460) | 待验证 | [`cy.animation.fetchAnimationTemplates`](cy.md#fn11) |
| [读取动画快照列表](#op461) | 待验证 | [`cy.animation.fetchAnimationSnapshots`](cy.md#fn10) |
| [保存后刷新快照列表](#op462) | 待验证 | [`cy.animation.fetchAnimationSnapshots`](cy.md#fn10) |
| [冻结模板版本、素材与配方参数](#op463) | 待验证 | [`cy.animation.createAnimationSnapshot`](cy.md#fn5) |
| [打开指定快照](#op464) | 待验证 | [`cy.animation.fetchAnimationSnapshotDetail`](cy.md#fn9) |
| [渲染动画预览](#op465) | 待验证 | [`cy.animation.renderAnimationSnapshot`](cy.md#fn12) |
| [提交动画正式渲染](#op466) | 待验证 | [`cy.animation.renderAnimationSnapshot`](cy.md#fn12) |
| [播放动画预览和正式渲染视频](#op467) | 待验证 | [`cy.animation.fetchAnimationSnapshotDetail`](cy.md#fn9) |
| [核对动画产物](#op468) | 待验证 | [`cy.animation.verifyAnimationRenderResult`](cy.md#fn13) |
| [比较预览与正式渲染一致性](#op469) | 待验证 | [`cy.animation.fetchAnimationConsistency`](cy.md#fn7) |
| [从随包资源创建卡片动画模板](#op470) | 待验证 | [`cy.animation.createCardTemplate`](cy.md#fn6) |
| [读取口播工程版本](#op471) | 待验证 | [`cy.animationSpoken.spokenProject`](cy.md#fn16) |
| [核对同版原片的转写底稿](#op472) | 待验证 | [`cy.animationSpoken.spokenProject`](cy.md#fn16) |
| [准备口播分句与停顿复核](#op473) | 待验证 | [`cy.animationSpoken.prepareSpoken`](cy.md#fn15) |
| [确认口播并另存工程修订](#op474) | 待验证 | [`cy.animationSpoken.confirmSpoken`](cy.md#fn14) |
| [确认剪点前复核原片与底稿版本](#op475) | 待验证 | [`cy.animationSpoken.confirmSpoken`](cy.md#fn14) |
| [打开随包资源列表](#op476) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [查看随包资源详情](#op477) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [加载随包媒体预览](#op478) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [读取并核验动画卡片封面](#op479) | 待验证 | [`cy.cyAssets.readMedia`](cy.md#fn61) |
| [发起动画卡片上传](#op480) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [完成动画卡片上传并登记素材版本](#op481) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [按普通授权写入分片](#op482) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [提交分片摘要以申请直传](#op483) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [向签发地址直传分片字节](#op484) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传回执和分片摘要](#op485) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [根据随包样式绘制动画卡片](#op486) | 边界 | local |
| [创建通用图片、声音或视频素材上传会话](#op487) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [按类别和用途登记已上传素材](#op488) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |

## CY-004

口播原片与文案配对

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [按普通授权写入分片](#op482) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [提交分片摘要以申请直传](#op483) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [向签发地址直传分片字节](#op484) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传回执和分片摘要](#op485) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [创建通用图片、声音或视频素材上传会话](#op487) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [按类别和用途登记已上传素材](#op488) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [加载配稿看板与歧义候选](#op489) | 待验证 | [`cy.scriptPairing.fetchScriptPairingBoard`](cy.md#fn199) |
| [登记已上传原片](#op490) | 待验证 | [`cy.scriptPairing.addScriptPairingVideo`](cy.md#fn197) |
| [添加文案并按文件名配对](#op491) | 待验证 | [`cy.scriptPairing.addScriptPairingScript`](cy.md#fn196) |
| [改名后重新配对](#op492) | 待验证 | [`cy.scriptPairing.renameScriptPairingScript`](cy.md#fn202) |
| [移除文案并解除关联](#op493) | 待验证 | [`cy.scriptPairing.removeScriptPairingScript`](cy.md#fn201) |
| [选择自动、指定或不使用文案](#op494) | 待验证 | [`cy.scriptPairing.chooseScriptPairing`](cy.md#fn198) |
| [保存原片手稿](#op495) | 待验证 | [`cy.scriptPairing.saveScriptPairingManuscript`](cy.md#fn204) |
| [发起缺稿转写或获取原声时间](#op496) | 待验证 | [`cy.scriptPairing.transcribeScriptPairingVideo`](cy.md#fn207) |
| [刷新转写底稿](#op497) | 待验证 | [`cy.scriptPairing.refreshScriptPairingDraft`](cy.md#fn200) |
| [保存底稿校订](#op498) | 待验证 | [`cy.scriptPairing.saveScriptPairingCorrections`](cy.md#fn203) |
| [获取语音转写能力](#op499) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [发起配稿原片上传](#op500) | 待验证 | [`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) |
| [完成配稿原片上传并登记素材版本](#op501) | 待验证 | [`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) |
| [读取本地文案并筛选TXT与MD](#op502) | 边界 | local |
| [只重试本批失败的配稿文件](#op503) | 边界 | local |

## CY-005

参考片研究与风格提案

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开随包资源列表](#op476) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [查看随包资源详情](#op477) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [加载随包媒体预览](#op478) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [按普通授权写入分片](#op482) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [提交分片摘要以申请直传](#op483) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [向签发地址直传分片字节](#op484) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传回执和分片摘要](#op485) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [创建通用图片、声音或视频素材上传会话](#op487) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [按类别和用途登记已上传素材](#op488) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [申请双片研究监视器播放授权](#op504) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [播放双片研究所选参考视频](#op505) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [获取参考视频候选](#op506) | 待验证 | [`shared.preview.fetchPreviewAssets`](shared.md#fn742) |
| [复核图鉴参考片素材版本](#op507) | 待验证 | [`shared.preview.fetchPreviewAssets`](shared.md#fn742) |
| [获取风格提案能力](#op508) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [获取视觉研究模型选项](#op509) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [打开研究概览与提案](#op510) | 待验证 | [`cy.referenceProposal.fetchReferenceOverview`](cy.md#fn190) |
| [研究操作后重读提案](#op511) | 待验证 | [`cy.referenceProposal.fetchReferenceOverview`](cy.md#fn190) |
| [回读区间关键帧](#op512) | 待验证 | [`cy.referenceProposal.fetchReferenceAnalysis`](cy.md#fn189) |
| [分析指定素材版本和区间](#op513) | 待验证 | [`cy.referenceProposal.analyzeReference`](cy.md#fn185) |
| [预览参考片分析关键帧](#op514) | 待验证 | [`cy.referenceProposal.analyzeReference`](cy.md#fn185) |
| [根据参考分析生成风格提案](#op515) | 待验证 | [`cy.referenceProposal.createReferenceProposal`](cy.md#fn187) |
| [无参考片生成排版候选](#op516) | 待验证 | [`cy.referenceProposal.createReferenceLayoutProposal`](cy.md#fn186) |
| [修订提案参数](#op517) | 待验证 | [`cy.referenceProposal.editReferenceProposal`](cy.md#fn188) |
| [启用提案供审批引用](#op518) | 待验证 | [`cy.referenceProposal.activateReferenceProposal`](cy.md#fn184) |
| [回读视觉研究记录](#op519) | 待验证 | [`cy.referenceProposal.visionRequest`](cy.md#fn194) |
| [查看研究所用帧](#op520) | 待验证 | [`cy.referenceProposal.visionRequest`](cy.md#fn194) |
| [展示双片研究五张参考画面](#op521) | 待验证 | [`cy.referenceProposal.visionRequest`](cy.md#fn194) |
| [提交带单号的视觉研究](#op522) | 待验证 | [`cy.referenceProposal.visionRequest`](cy.md#fn194) |
| [核对视觉研究提交账号](#op523) | 待验证 | [`cy.cyAttempt.currentCyActor`](cy.md#fn63) |
| [核对图鉴参考素材账号](#op524) | 待验证 | [`cy.cyAttempt.currentCyActor`](cy.md#fn63) |
| [核对参考片随包资源是否可用](#op525) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [读取并核验图鉴参考片](#op526) | 待验证 | [`cy.cyAssets.readMedia`](cy.md#fn61) |
| [发起参考片上传](#op527) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [完成参考片上传并登记素材版本](#op528) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [按账号与请求内容复用视觉研究单号](#op529) | 边界 | local |

## CY-006

截图与样片审批

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [获取审批快照素材授权](#op530) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [预解码审批快照原图](#op531) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [预览创建审批时选定的快照素材](#op532) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [加载审批工程来源](#op533) | 待验证 | [`cy.editor.fetchEditorState`](cy.md#fn105) |
| [读取审批可用的快照](#op534) | 待验证 | [`cy.animation.fetchAnimationSnapshots`](cy.md#fn10) |
| [查询审批来源和选项](#op535) | 待验证 | [`cy.editApproval.fetchEditApprovalOptions`](cy.md#fn74) |
| [列出审批任务](#op536) | 待验证 | [`cy.editApproval.fetchEditApprovalFlows`](cy.md#fn73) |
| [打开审批版本和暂停检查点](#op537) | 待验证 | [`cy.editApproval.fetchEditApprovalDetail`](cy.md#fn72) |
| [创建绑定素材版本的审批流程](#op538) | 待验证 | [`cy.editApproval.createEditApprovalFlow`](cy.md#fn69) |
| [预览三套排版使用的快照原图](#op539) | 待验证 | [`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) |
| [预览审批候选中的参考片关键帧](#op540) | 待验证 | [`cy.editApproval.createEditApprovalFlow`](cy.md#fn69) |
| [播放审批样片和成片](#op541) | 待验证 | [`cy.editApproval.fetchEditApprovalDetail`](cy.md#fn72) |
| [确认截图、帧和排版](#op542) | 待验证 | [`cy.editApproval.approveEditScreenshots`](cy.md#fn68) |
| [确认样片](#op543) | 待验证 | [`cy.editApproval.approveEditSample`](cy.md#fn67) |
| [退回当前确认阶段](#op544) | 待验证 | [`cy.editApproval.rejectEditStage`](cy.md#fn77) |
| [更换候选方案](#op545) | 待验证 | [`cy.editApproval.rechooseEditCandidates`](cy.md#fn76) |
| [撤销指定版本的确认](#op546) | 待验证 | [`cy.editApproval.revokeEditApproval`](cy.md#fn81) |
| [更换来源版本并重置审批](#op547) | 待验证 | [`cy.editApproval.reviseEditFlow`](cy.md#fn80) |
| [按版本确认移除审批任务](#op548) | 待验证 | [`cy.editApproval.removeEditTask`](cy.md#fn78) |
| [枚举可审批原片](#op549) | 待验证 | [`cy.editApprovalOriginal.fetchEditApprovalOriginals`](cy.md#fn83) |
| [核对原片详情和历史版本](#op550) | 待验证 | [`cy.editApprovalOriginal.fetchEditApprovalOriginals`](cy.md#fn83) |
| [获取提案绑定的参考素材](#op551) | 待验证 | [`cy.editApprovalOriginal.fetchProposalReferenceAsset`](cy.md#fn84) |
| [签发原片选段预览授权](#op552) | 待验证 | [`cy.editApprovalOriginal.fetchEditApprovalOriginalPreview`](cy.md#fn82) |
| [播放审批原片选段](#op553) | 待验证 | [`cy.editApprovalOriginal.fetchEditApprovalOriginalPreview`](cy.md#fn82) |
| [生成审批排版预览](#op554) | 待验证 | [`cy.editRevision.prepareLayout`](cy.md#fn93) |
| [预解码审批排版图](#op555) | 待验证 | [`cy.editRevision.prepareLayout`](cy.md#fn93) |
| [展示审批排版图](#op556) | 待验证 | [`cy.editRevision.prepareLayout`](cy.md#fn93) |
| [指定排版展示帧](#op557) | 待验证 | [`cy.editRevision.chooseDisplayFrame`](cy.md#fn88) |
| [校验原片选段起止及长度](#op558) | 边界 | local |
| [清除手选帧并恢复自动排版](#op559) | 待验证 | [`cy.editRevision.chooseDisplayFrame`](cy.md#fn88) |
| [确认关闭动画审批任务并保留进度](#op623) | 待验证 | [`cy.projectHistory.closeProjectHistoryTask`](cy.md#fn170) |
| [从最近任务重开动画审批任务](#op624) | 待验证 | [`cy.projectHistory.reopenProjectHistoryTask`](cy.md#fn181) |
| [确认删除已关闭的动画审批任务](#op625) | 待验证 | [`cy.projectHistory.deleteProjectHistoryTask`](cy.md#fn172) |

## CY-007

取帧批注与多轮改片

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [按普通授权写入分片](#op482) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [提交分片摘要以申请直传](#op483) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [向签发地址直传分片字节](#op484) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传回执和分片摘要](#op485) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [获取改片申请人](#op560) | 待验证 | [`cy.cyAttempt.currentCyActor`](cy.md#fn63) |
| [打开批注、补丁与版本工作区](#op561) | 待验证 | [`cy.editRevision.fetchRevisionWorkspace`](cy.md#fn91) |
| [播放改片批注目标视频](#op562) | 待验证 | [`cy.editRevision.fetchRevisionWorkspace`](cy.md#fn91) |
| [保存绑定版本和时间码的批注](#op563) | 待验证 | [`cy.editRevision.createRevisionAnnotation`](cy.md#fn89) |
| [移除已保存的批注附件](#op564) | 待验证 | [`cy.editRevision.removeRevisionAttachment`](cy.md#fn95) |
| [按批注生成结构化配方补丁](#op565) | 待验证 | [`cy.editRevision.generateRevisionPatch`](cy.md#fn92) |
| [应用补丁并生成新版本](#op566) | 待验证 | [`cy.editRevision.applyRevisionPatch`](cy.md#fn87) |
| [驳回补丁并保留理由](#op567) | 待验证 | [`cy.editRevision.rejectRevisionPatch`](cy.md#fn94) |
| [撤销改片修订](#op568) | 待验证 | [`cy.editRevision.undoRevision`](cy.md#fn97) |
| [生成并轮询改片排版预览](#op569) | 待验证 | [`cy.editRevision.prepareLayout`](cy.md#fn93) |
| [预解码改片排版图](#op570) | 待验证 | [`cy.editRevision.prepareLayout`](cy.md#fn93) |
| [展示改片当前排版图](#op571) | 待验证 | [`cy.editRevision.prepareLayout`](cy.md#fn93) |
| [提交补丁前复核账号](#op572) | 待验证 | [`cy.editRevisionRetry.submitRevisionDraft`](cy.md#fn99) |
| [丢回执后回读已有补丁](#op573) | 待验证 | [`cy.editRevisionRetry.submitRevisionDraft`](cy.md#fn99) |
| [复用申请单号提交补丁](#op574) | 待验证 | [`cy.editRevisionRetry.submitRevisionDraft`](cy.md#fn99) |
| [提交当前帧与附件任务](#op575) | 待验证 | [`cy.frameJobs.createFrameJobRequest`](cy.md#fn118) |
| [重新打开取帧任务历史](#op576) | 待验证 | [`cy.frameJobs.listFrameJobsRequest`](cy.md#fn122) |
| [按任务号恢复取帧状态](#op577) | 待验证 | [`cy.frameJobs.getFrameJobRequest`](cy.md#fn120) |
| [事件流结束后核对终态](#op578) | 待验证 | [`cy.frameJobs.getFrameJobRequest`](cy.md#fn120) |
| [恢复时核对未决任务](#op579) | 待验证 | [`cy.frameJobs.reconcileFrameJobRequest`](cy.md#fn124) |
| [提交后核对是否已受理](#op580) | 待验证 | [`cy.frameJobs.reconcileFrameJobRequest`](cy.md#fn124) |
| [流中断后核对取帧状态](#op581) | 待验证 | [`cy.frameJobs.reconcileFrameJobRequest`](cy.md#fn124) |
| [按序号补读取帧事件](#op582) | 待验证 | [`cy.frameJobs.listFrameEventsRequest`](cy.md#fn121) |
| [从上次事件续接取帧进度流](#op583) | 待验证 | [`cy.frameJobs.consumeFrameStream`](cy.md#fn117) |
| [列出可取帧素材及版本](#op584) | 待验证 | [`cy.frameStudio.listStudioAssets`](cy.md#fn134) |
| [创建可续传视频上传会话](#op585) | 待验证 | [`cy.frameStudio.createStudioUpload`](cy.md#fn128) |
| [重开后检查已上传分片](#op586) | 待验证 | [`cy.frameStudio.getStudioUpload`](cy.md#fn132) |
| [上传前核对分片缺口](#op587) | 待验证 | [`cy.frameStudio.getStudioUpload`](cy.md#fn132) |
| [恢复直传并更新授权](#op588) | 待验证 | [`cy.frameStudio.getStudioUpload`](cy.md#fn132) |
| [上传普通通道分片](#op589) | 待验证 | [`cy.frameStudio.uploadStudioPart`](cy.md#fn150) |
| [代理为普通分片续签并转发字节](#op590) | 边界 | server |
| [普通取帧分片超限时取消请求流](#op591) | 边界 | server |
| [完成分片并登记片源](#op592) | 待验证 | [`cy.frameStudio.completeStudioUpload`](cy.md#fn126) |
| [选择已有片源时核对可用性](#op593) | 待验证 | [`cy.frameStudio.evaluateSourceReadiness`](cy.md#fn129) |
| [定位取帧点时检查片源](#op594) | 待验证 | [`cy.frameStudio.evaluateSourceReadiness`](cy.md#fn129) |
| [上传结束后核对片源](#op595) | 待验证 | [`cy.frameStudio.evaluateSourceReadiness`](cy.md#fn129) |
| [播放指定版本的取帧视频](#op596) | 待验证 | [`cy.frameStudio.studioSourceVideoUrl`](cy.md#fn149) |
| [提交精确时间戳取帧](#op597) | 待验证 | [`cy.frameStudio.createStudioJob`](cy.md#fn127) |
| [核对取帧受理和回执](#op598) | 待验证 | [`cy.frameStudio.reconcileStudioJob`](cy.md#fn144) |
| [回看单条取帧详情](#op599) | 待验证 | [`cy.frameStudio.getStudioJob`](cy.md#fn131) |
| [回读取帧历史列表](#op600) | 待验证 | [`cy.frameStudio.listStudioJobs`](cy.md#fn136) |
| [轮询活动取帧任务](#op601) | 待验证 | [`cy.frameStudio.listStudioJobs`](cy.md#fn136) |
| [续签运行中任务授权](#op602) | 待验证 | [`cy.frameStudio.renewStudioJobAuthorization`](cy.md#fn145) |
| [申请取消取帧](#op603) | 待验证 | [`cy.frameStudio.cancelStudioJob`](cy.md#fn125) |
| [用新意图重试失败的取帧任务](#op604) | 待验证 | [`cy.frameStudio.retryStudioJob`](cy.md#fn146) |
| [回读历史任务事件](#op605) | 待验证 | [`cy.frameStudio.listStudioEvents`](cy.md#fn135) |
| [轮询当前任务事件](#op606) | 待验证 | [`cy.frameStudio.listStudioEvents`](cy.md#fn135) |
| [签发取帧预览链接](#op607) | 待验证 | [`cy.frameStudio.issueStudioPreviewLink`](cy.md#fn133) |
| [刷新已过期预览链接](#op608) | 待验证 | [`cy.frameStudio.issueStudioPreviewLink`](cy.md#fn133) |
| [撤销预览授权](#op609) | 待验证 | [`cy.frameStudio.revokeStudioPreviewLink`](cy.md#fn147) |
| [读取并核验预览图片](#op610) | 待验证 | [`cy.frameStudio.fetchStudioPreview`](cy.md#fn130) |
| [发起当前帧截图上传](#op611) | 待验证 | [`cy.editRevision.uploadProjectImage`](cy.md#fn98) |
| [完成当前帧截图上传并登记素材版本](#op612) | 待验证 | [`cy.editRevision.uploadProjectImage`](cy.md#fn98) |
| [发起批注附件上传](#op613) | 待验证 | [`cy.editRevision.uploadProjectImage`](cy.md#fn98) |
| [完成批注附件上传并登记素材版本](#op614) | 待验证 | [`cy.editRevision.uploadProjectImage`](cy.md#fn98) |
| [发起补丁替换图片上传](#op615) | 待验证 | [`cy.editRevision.uploadProjectImage`](cy.md#fn98) |
| [完成补丁替换图片上传并登记素材版本](#op616) | 待验证 | [`cy.editRevision.uploadProjectImage`](cy.md#fn98) |
| [校验取帧附件并调整附图顺序](#op617) | 边界 | local |
| [在播放器提取当前帧并记录时间码](#op618) | 边界 | local |
| [按批注版本复用未决补丁单号](#op619) | 边界 | local |

## CY-008

暂停续作与历史版本

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [列出审批任务](#op536) | 待验证 | [`cy.editApproval.fetchEditApprovalFlows`](cy.md#fn73) |
| [打开审批版本和暂停检查点](#op537) | 待验证 | [`cy.editApproval.fetchEditApprovalDetail`](cy.md#fn72) |
| [按版本确认移除审批任务](#op548) | 待验证 | [`cy.editApproval.removeEditTask`](cy.md#fn78) |
| [保存检查点和恢复目标](#op620) | 待验证 | [`cy.editApproval.pauseEditApproval`](cy.md#fn75) |
| [从指定检查点续作](#op621) | 待验证 | [`cy.editApproval.resumeEditApproval`](cy.md#fn79) |
| [加载项目最近的动画审批和图书制作任务](#op622) | 待验证 | [`cy.projectHistory.fetchProjectHistoryTasks`](cy.md#fn176) |
| [确认关闭动画审批任务并保留进度](#op623) | 待验证 | [`cy.projectHistory.closeProjectHistoryTask`](cy.md#fn170) |
| [从最近任务重开动画审批任务](#op624) | 待验证 | [`cy.projectHistory.reopenProjectHistoryTask`](cy.md#fn181) |
| [确认删除已关闭的动画审批任务](#op625) | 待验证 | [`cy.projectHistory.deleteProjectHistoryTask`](cy.md#fn172) |
| [确认关闭图书制作任务并保留进度](#op626) | 待验证 | [`cy.projectHistory.closeProjectHistoryTask`](cy.md#fn170) |
| [从最近任务重开图书制作任务](#op627) | 待验证 | [`cy.projectHistory.reopenProjectHistoryTask`](cy.md#fn181) |
| [确认删除已关闭的图书制作任务](#op628) | 待验证 | [`cy.projectHistory.deleteProjectHistoryTask`](cy.md#fn172) |
| [按历史成片版本分段展开字幕全文](#op629) | 待验证 | [`cy.projectHistory.fetchProjectHistoryFullText`](cy.md#fn174) |
| [按条件分页查找历史版本](#op630) | 待验证 | [`cy.projectHistory.fetchProjectHistoryList`](cy.md#fn175) |
| [核对版本详情与引用](#op631) | 待验证 | [`cy.projectHistory.fetchProjectHistoryDetail`](cy.md#fn173) |
| [签发历史片预览访问链接](#op632) | 待验证 | [`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) |
| [签发历史片下载链接](#op633) | 待验证 | [`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) |
| [移入已删除](#op634) | 待验证 | [`cy.projectHistory.recycleProjectHistory`](cy.md#fn179) |
| [恢复历史成片](#op635) | 待验证 | [`cy.projectHistory.restoreProjectHistory`](cy.md#fn182) |
| [添加历史片引用](#op636) | 待验证 | [`cy.projectHistory.addProjectHistoryReference`](cy.md#fn169) |
| [释放指定引用](#op637) | 待验证 | [`cy.projectHistory.releaseProjectHistoryReference`](cy.md#fn180) |
| [按版本移除创作任务](#op638) | 待验证 | [`cy.bookCreation.removeStudioRun`](cy.md#fn38) |
| [播放历史授权视频](#op639) | 待验证 | [`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) |
| [新窗口打开历史预览链接](#op640) | 待验证 | [`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) |
| [读取历史下载链接的 MP4 内容](#op641) | 待验证 | [`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) |

## CY-009

风格图鉴与模板

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开随包资源列表](#op476) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [查看随包资源详情](#op477) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [加载随包媒体预览](#op478) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [加载图鉴条目供页面筛选](#op642) | 待验证 | [`cy.gallery.listGalleryEntries`](cy.md#fn154) |
| [列出可选或已停用模板](#op643) | 待验证 | [`cy.gallery.listGalleryTemplates`](cy.md#fn156) |
| [新建风格模板](#op644) | 待验证 | [`cy.gallery.createGalleryTemplate`](cy.md#fn153) |
| [更新指定模板版本](#op645) | 待验证 | [`cy.gallery.updateGalleryTemplate`](cy.md#fn160) |
| [停用指定版本](#op646) | 待验证 | [`cy.gallery.retireGalleryTemplate`](cy.md#fn159) |
| [加载项目历史样片](#op647) | 待验证 | [`cy.gallery.listHistoryClips`](cy.md#fn157) |
| [删除历史样片](#op648) | 待验证 | [`cy.gallery.changeHistoryClip`](cy.md#fn151) |
| [恢复历史样片](#op649) | 待验证 | [`cy.gallery.changeHistoryClip`](cy.md#fn151) |
| [列出风格任务](#op650) | 待验证 | [`cy.gallery.listGalleryTasks`](cy.md#fn155) |
| [固定逐条选择的模板和参考样片版本](#op651) | 待验证 | [`cy.gallery.createGalleryTask`](cy.md#fn152) |
| [回看任务的绑定快照](#op652) | 待验证 | [`cy.gallery.readGalleryTask`](cy.md#fn158) |
| [从随包风格保存图鉴模板](#op653) | 待验证 | [`cy.cyAssets.saveStyle`](cy.md#fn62) |
| [加载图鉴封面](#op654) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [逐项选择样片或历史成片](#op655) | 边界 | local |

## CY-010

书架与 PDF 导入

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开工作空间书架](#op656) | 待验证 | [`cy.bookStudio.listStudioBooks`](cy.md#fn50) |
| [上传独立PDF并导入书页](#op657) | 待验证 | [`cy.bookStudio.importStudioPdf`](cy.md#fn49) |
| [按版本更新书名、封面、关键词和每日设置](#op658) | 待验证 | [`cy.bookStudio.configureStudioBook`](cy.md#fn45) |
| [打开书籍、页码与草稿](#op659) | 待验证 | [`cy.bookStudio.openStudioBook`](cy.md#fn53) |
| [在样式选择器试听本书成片](#op660) | 待验证 | [`cy.bookStudio.openStudioBook`](cy.md#fn53) |
| [读取原始书页并验证响应类型](#op661) | 待验证 | [`cy.bookPages.loadSourcePageImage`](cy.md#fn42) |
| [按原方向将PDF书页转图](#op662) | 边界 | server |

## CY-011

图书剪辑与一键出片

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开随包资源列表](#op476) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [查看随包资源详情](#op477) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [加载随包媒体预览](#op478) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [按普通授权写入分片](#op482) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [提交分片摘要以申请直传](#op483) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [向签发地址直传分片字节](#op484) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传回执和分片摘要](#op485) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [创建通用图片、声音或视频素材上传会话](#op487) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [按类别和用途登记已上传素材](#op488) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [核对图书选稿模型配置](#op663) | 待验证 | [`shared.models.fetchModelSelections`](shared.md#fn720) |
| [选稿前核对当前账号](#op664) | 待验证 | [`cy.cyAttempt.studioIdeaActor`](cy.md#fn65) |
| [查询选题参考视频](#op665) | 待验证 | [`cy.frameStudio.listStudioAssets`](cy.md#fn134) |
| [查询图书草稿可用参考视频](#op666) | 待验证 | [`cy.frameStudio.listStudioAssets`](cy.md#fn134) |
| [读取图书可选图鉴条目](#op667) | 待验证 | [`cy.gallery.listGalleryEntries`](cy.md#fn154) |
| [查询图书风格模板](#op668) | 待验证 | [`cy.gallery.listGalleryTemplates`](cy.md#fn156) |
| [获取图书参考历史成片](#op669) | 待验证 | [`cy.gallery.listHistoryClips`](cy.md#fn157) |
| [选择项目风格任务](#op670) | 待验证 | [`cy.gallery.listGalleryTasks`](cy.md#fn155) |
| [核对任务绑定的图书素材](#op671) | 待验证 | [`cy.gallery.readGalleryTask`](cy.md#fn158) |
| [同稿更换历史片与任务行并清空视觉参考](#op672) | 待验证 | [`cy.bookStudio.updateStudioDraft`](cy.md#fn56) |
| [保存图书所选随包模板](#op673) | 待验证 | [`cy.cyAssets.saveStyle`](cy.md#fn62) |
| [手动登记并去重选题参考](#op674) | 待验证 | [`cy.bookStudio.registerStudioReference`](cy.md#fn54) |
| [按本书书页生成本地基础稿](#op675) | 待验证 | [`cy.bookStudio.generateStudioIdeas`](cy.md#fn47) |
| [按调研轮次与模型配置生成选题](#op676) | 待验证 | [`cy.bookStudio.generateStudioIdeas`](cy.md#fn47) |
| [将所选稿件转为草稿](#op677) | 待验证 | [`cy.bookStudio.selectStudioIdea`](cy.md#fn55) |
| [保存文案、页码与风格修订](#op678) | 待验证 | [`cy.bookStudio.updateStudioDraft`](cy.md#fn56) |
| [绑定或清除视觉参考](#op679) | 待验证 | [`cy.bookStudio.updateStudioDraft`](cy.md#fn56) |
| [向当前修订绑定完整配音](#op680) | 待验证 | [`cy.bookStudio.uploadStudioAudio`](cy.md#fn57) |
| [锁定稿件与配音](#op681) | 待验证 | [`cy.bookStudio.lockStudioDraft`](cy.md#fn51) |
| [生成排版候选](#op682) | 待验证 | [`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) |
| [显示图书排版缩略图](#op683) | 待验证 | [`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) |
| [在窄屏稿件区预览选中排版](#op684) | 待验证 | [`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) |
| [放大所选图书排版](#op685) | 待验证 | [`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) |
| [按修订确认排版](#op686) | 待验证 | [`cy.bookStudio.approveStudioDraft`](cy.md#fn43) |
| [生成已审批的图书成片](#op687) | 待验证 | [`cy.bookStudio.finalizeStudioDraft`](cy.md#fn46) |
| [播放已审批的图书成片](#op688) | 待验证 | [`cy.bookStudio.finalizeStudioDraft`](cy.md#fn46) |
| [新窗口打开图书成片](#op689) | 待验证 | [`cy.bookStudio.finalizeStudioDraft`](cy.md#fn46) |
| [一键生成图书成片](#op690) | 待验证 | [`cy.bookStudio.oneClickStudioDraft`](cy.md#fn52) |
| [枚举图书样式封面](#op691) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [核对封面资源版本](#op692) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [读取并核验样式封面](#op693) | 待验证 | [`cy.cyAssets.readMedia`](cy.md#fn61) |
| [读取并核验图书参考媒体](#op694) | 待验证 | [`cy.cyAssets.readMedia`](cy.md#fn61) |
| [发起图书随包媒体上传](#op695) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [完成图书随包媒体上传并登记素材版本](#op696) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [发起图书参考视频上传](#op697) | 待验证 | [`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) |
| [完成图书参考视频上传并登记素材版本](#op698) | 待验证 | [`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) |
| [导入本地选题参考并预填待核对字段](#op699) | 边界 | local |
| [按账号、书籍和研究轮次复用选稿单号](#op700) | 边界 | local |
| [自动选镜并按完整配音对齐书页和字幕](#op701) | 边界 | server |

## CY-012

图书创作模式

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [确认关闭图书制作任务并保留进度](#op626) | 待验证 | [`cy.projectHistory.closeProjectHistoryTask`](cy.md#fn170) |
| [从最近任务重开图书制作任务](#op627) | 待验证 | [`cy.projectHistory.reopenProjectHistoryTask`](cy.md#fn181) |
| [确认删除已关闭的图书制作任务](#op628) | 待验证 | [`cy.projectHistory.deleteProjectHistoryTask`](cy.md#fn172) |
| [按版本移除创作任务](#op638) | 待验证 | [`cy.bookCreation.removeStudioRun`](cy.md#fn38) |
| [在样式选择器试听本书成片](#op660) | 待验证 | [`cy.bookStudio.openStudioBook`](cy.md#fn53) |
| [查询模式、风格、同书历史和运行记录](#op704) | 待验证 | [`cy.bookCreation.getStudioCreationCatalog`](cy.md#fn30) |
| [预检创作模式与费用](#op705) | 待验证 | [`cy.bookCreation.planStudioCreation`](cy.md#fn35) |
| [提交所选创作模式](#op707) | 待验证 | [`cy.bookCreation.createStudioCreation`](cy.md#fn29) |
| [确认创作方案并继续出片](#op709) | 待验证 | [`cy.bookCreation.confirmStudioCreation`](cy.md#fn28) |
| [按模式和顺序批量创作](#op710) | 待验证 | [`cy.bookBatch.batchStudioCreation`](cy.md#fn18) |
| [选择创作模式并校验风格顺序](#op712) | 边界 | local |
| [在沙箱中渲染自由创作片段](#op713) | 边界 | server |

## CY-013

原稿校对与截图插入

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [加载原稿校对所用工程](#op714) | 待验证 | [`cy.editor.fetchEditorState`](cy.md#fn105) |
| [加载校对可插入的截图](#op715) | 待验证 | [`shared.preview.fetchPreviewAssets`](shared.md#fn742) |
| [加载原稿与截图校对状态](#op716) | 待验证 | [`cy.manuscript.fetchManuscriptState`](cy.md#fn164) |
| [打开原稿历史修订](#op717) | 待验证 | [`cy.manuscript.fetchManuscriptRevision`](cy.md#fn163) |
| [自动匹配原稿、字幕与插图位置](#op718) | 待验证 | [`cy.manuscript.requestManuscriptAnalysis`](cy.md#fn167) |
| [保存原稿初版](#op719) | 待验证 | [`cy.manuscript.initializeManuscript`](cy.md#fn165) |
| [保存人工校对和截图起点](#op720) | 待验证 | [`cy.manuscript.saveManuscriptRevision`](cy.md#fn168) |
| [解析DOCX正文和显式分页](#op721) | 边界 | local |
| [导入文本或粘贴原稿](#op722) | 边界 | local |

## CY-014

动作音效与配乐

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开随包资源列表](#op476) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [查看随包资源详情](#op477) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [加载随包媒体预览](#op478) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [按普通授权写入分片](#op482) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [提交分片摘要以申请直传](#op483) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [向签发地址直传分片字节](#op484) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传回执和分片摘要](#op485) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [创建通用图片、声音或视频素材上传会话](#op487) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [按类别和用途登记已上传素材](#op488) | 待验证 | [`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) |
| [读取 CC0 动作音效目录状态和刷新权限](#op702) | 待验证 | [`cy.bookCreation.getStudioCreationCatalog`](cy.md#fn30) |
| [手动刷新图书创作的 CC0 动作音效目录](#op703) | 待验证 | [`cy.bookCreation.refreshStudioSoundCatalog`](cy.md#fn37) |
| [预检图书首片音效与检索开关](#op706) | 待验证 | [`cy.bookCreation.planStudioCreation`](cy.md#fn35) |
| [按首片音效选项生成图书成片](#op708) | 待验证 | [`cy.bookCreation.createStudioCreation`](cy.md#fn29) |
| [按同稿各队列项的音效快照批量出片](#op711) | 待验证 | [`cy.bookBatch.batchStudioCreation`](cy.md#fn18) |
| [初始化工程音效和配乐](#op723) | 待验证 | [`cy.sound.fetchSoundState`](cy.md#fn213) |
| [操作后重新读取音效版本](#op724) | 待验证 | [`cy.sound.fetchSoundState`](cy.md#fn213) |
| [保存配乐模式、单镜开关与授权信息](#op725) | 待验证 | [`cy.sound.saveSoundRevision`](cy.md#fn214) |
| [同一工程改为轻柔并关闭首镜后另存音效修订](#op726) | 待验证 | [`cy.sound.saveSoundRevision`](cy.md#fn214) |
| [按修订导出混音](#op727) | 待验证 | [`cy.sound.exportSoundRevision`](cy.md#fn212) |
| [重开后仅导出最新音效修订一次](#op728) | 待验证 | [`cy.sound.exportSoundRevision`](cy.md#fn212) |
| [播放音效修订导出的混音视频](#op729) | 待验证 | [`cy.sound.exportSoundRevision`](cy.md#fn212) |
| [核验混音产物](#op730) | 待验证 | [`cy.sound.verifySoundExport`](cy.md#fn217) |
| [对比两个混音版本](#op731) | 待验证 | [`cy.sound.compareSoundExports`](cy.md#fn211) |
| [列出可用声音素材](#op732) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取音效资源与许可](#op733) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [读取并核验外部音效](#op734) | 待验证 | [`cy.cyAssets.readMedia`](cy.md#fn61) |
| [发起外部音效上传](#op735) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [完成外部音效上传并登记素材版本](#op736) | 待验证 | [`cy.cyAssets.projectMedia`](cy.md#fn60) |
| [编排动作音效并自动混音](#op737) | 边界 | server |

## CY-015

图书批量出片

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [查询模式、风格、同书历史和运行记录](#op704) | 待验证 | [`cy.bookCreation.getStudioCreationCatalog`](cy.md#fn30) |
| [按模式和顺序批量创作](#op710) | 待验证 | [`cy.bookBatch.batchStudioCreation`](cy.md#fn18) |
| [按同稿各队列项的音效快照批量出片](#op711) | 待验证 | [`cy.bookBatch.batchStudioCreation`](cy.md#fn18) |
| [按图书列出制作批次](#op738) | 待验证 | [`cy.bookBatch.listStudioCreationBatches`](cy.md#fn22) |
| [仅取消本批待制作项](#op739) | 待验证 | [`cy.bookBatch.cancelStudioCreationBatchPending`](cy.md#fn19) |
| [停止已开工的图书出片并保留素材](#op740) | 待验证 | [`cy.bookBatch.stopStudioCreationRun`](cy.md#fn25) |
| [查询逐条结果和工程交接](#op741) | 待验证 | [`cy.bookBatch.getStudioCreationBatch`](cy.md#fn20) |
| [仅补交失败条目](#op742) | 待验证 | [`cy.bookBatch.retryStudioCreationBatch`](cy.md#fn24) |
| [查看批量创作状态](#op743) | 待验证 | [`cy.bookBatch.getStudioCreationBatchStatus`](cy.md#fn21) |
| [独立配对批量文案与截图](#op744) | 待验证 | [`cy.bookBatch.pairStudioBatch`](cy.md#fn23) |
| [分别保留手工选择的文案与截图配对](#op745) | 边界 | local |
| [批量完成后自动转入工程](#op746) | 边界 | server |

## CY-016

成片、字幕与工程交接

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [从旧修订另存副本并保留原草稿](#op427) | 待验证 | [`cy.editor.saveEditorDraft`](cy.md#fn108) |
| [按工程修订创建成片、字幕和工程包导出](#op439) | 待验证 | [`cy.editorDelivery.createEditorExport`](cy.md#fn109) |
| [按所选成片规格导出并核验画幅与字幕](#op440) | 待验证 | [`cy.editorDelivery.createEditorExport`](cy.md#fn109) |
| [回读导出历史和分项状态](#op441) | 待验证 | [`cy.editorDelivery.fetchEditorExports`](cy.md#fn112) |
| [按任务版本另存可编辑工程](#op747) | 待验证 | [`cy.editorDelivery.createEditorHandoff`](cy.md#fn110) |
| [回读交接来源和去重记录](#op748) | 待验证 | [`cy.editorDelivery.fetchEditorHandoffs`](cy.md#fn113) |
| [重试单个失败的导出项](#op749) | 待验证 | [`cy.editorDelivery.retryEditorExportItem`](cy.md#fn114) |
| [下载指定导出项并读取文件名](#op750) | 待验证 | [`cy.editorDelivery.downloadEditorExportItem`](cy.md#fn111) |
| [预览失效后回读同版成片](#op751) | 待验证 | [`cy.bookDownload.readExport`](cy.md#fn41) |
| [下载前核对书籍、草稿、修订与产物版本](#op752) | 待验证 | [`cy.bookDownload.downloadExport`](cy.md#fn40) |
| [下载并校验图书MP4](#op753) | 待验证 | [`cy.bookDownload.downloadExport`](cy.md#fn40) |
| [下载并校验图书SRT](#op754) | 待验证 | [`cy.bookDownload.downloadExport`](cy.md#fn40) |
| [下载并校验图书工程ZIP](#op755) | 待验证 | [`cy.bookDownload.downloadExport`](cy.md#fn40) |
| [保存文件前核对账号归属](#op756) | 待验证 | [`cy.bookDownload.downloadExport`](cy.md#fn40) |
| [下载去除路径信息的工程修订JSON](#op757) | 边界 | local |
| [下载过程中取消时停止图书回读和文件获取](#op758) | 边界 | local |
| [打包工程ZIP](#op759) | 边界 | server |

## 操作明细

### op423

**打开当前工程及历史摘要** · CY-001 · 实际可用（离线读取） · api

[`cy.editor.fetchEditorState`](cy.md#fn105) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.getEditor](routes.md#r101) · 成功 DTO 已绑定 · 示例读回通过

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-workspace.ts) · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 423 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L424)

### op424

**读取指定工程修订** · CY-001 · 待验证 · api

[`cy.editor.fetchEditorRevision`](cy.md#fn104) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/revisions/{revision}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.getRevision](routes.md#r107) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-workspace.ts) · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 424 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L425)

### op425

**初始化原片和时间线** · CY-001 · 待验证 · api

[`cy.editor.initializeEditor`](cy.md#fn106) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/init` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.initEditor](routes.md#r392) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-workspace.ts) · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 425 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L426)

### op426

**保存时间线、字幕与素材替换修订** · CY-001 · 待验证 · api

[`cy.editor.saveEditorDraft`](cy.md#fn108) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.saveRevision](routes.md#r394) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-workspace.ts) · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 426 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L427)

### op427

**从旧修订另存副本并保留原草稿** · CY-001 / CY-016 · 待验证 · api

[`cy.editor.saveEditorDraft`](cy.md#fn108) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.saveRevision](routes.md#r394) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-workspace.ts) · [用例](../../apps/web/test/editor-copy.spec.mts) · [旧表 427 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L428)

沿用修订写入接口。并发更新返回 409 时保留副本，原草稿仍可取回。

### op428

**提交口播停顿分析** · CY-001 · 待验证 · api

[`cy.editor.createEditorPauseTrimAnalysis`](cy.md#fn101) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/pause-trim/analyses` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.createPauseTrimAnalysis](routes.md#r393) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-pause-trim.ts) · [用例](../../apps/web/test/cy-001-b-editor-browser.test.mts) · [旧表 428 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L429)

### op429

**回读停顿候选与分析状态** · CY-001 · 待验证 · api

[`cy.editor.fetchEditorPauseTrimAnalysis`](cy.md#fn103) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/pause-trim/analyses/{analysisId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.getPauseTrimAnalysis](routes.md#r106) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-pause-trim.ts) · [用例](../../apps/web/test/cy-001-b-editor-browser.test.mts) · [旧表 429 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L430)

### op430

**申请工程素材预览授权** · CY-001 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-grants.ts) · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 430 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L431)

### op431

**预览首秒替换图片** · CY-001 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorPreviewStage.tsx) L44 · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 431 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L432)

[原生消费 · 静态 L44](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorPreviewStage.tsx#L44)

requestEditorAssetReadUrl 按素材版本 POST 签发 preview 授权。浏览器原生 GET urlOf 返回的图片地址，用例核对时间段、素材编号及解码尺寸。

### op432

**预览首秒替换视频** · CY-001 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorPreviewStage.tsx) L51 · [用例](../../apps/web/test/business-fields-cy-source-media.spec.mts) · [旧表 432 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L433)

[原生消费 · 静态 L51](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorPreviewStage.tsx#L51)

requestEditorAssetReadUrl 按素材版本 POST 签发 preview 授权。浏览器原生 GET urlOf 返回的视频地址，改选后播放新素材，核对文件摘要与撤权拒读。

### op433

**枚举可替换素材** · CY-001 · 待验证 · api

[`shared.preview.fetchPreviewAssets`](shared.md#fn742) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-workspace.ts) · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 433 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L434)

### op434

**生成或复用工程预览** · CY-001 · 待验证 · api

[`shared.preview.ensurePreviewProxy`](shared.md#fn741) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.ensurePreviewProxy](routes.md#r365) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-preview.ts) · [用例](../../apps/web/test/ui-ux-cy-editor.spec.mts) · [旧表 434 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L435)

### op435

**播放工程原片预览代理** · CY-001 · 待验证 · api

[`shared.preview.ensurePreviewProxy`](shared.md#fn741) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorPreviewStage.tsx) L114 · [用例](../../apps/web/test/cy-001-editor-browser.test.mts) · [旧表 435 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L436)

[原生消费 · 静态 L114](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorPreviewStage.tsx#L114)

ensurePreviewProxy 按源版本 POST 获取代理和播放授权。代理就绪后浏览器原生 GET preview.playbackUrl，核对时长和播放进度。

### op436

**为可见素材缩略图申请版本读取授权** · CY-001 / CY-003 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/cy-start/AssetPicture.tsx) · [用例](../../apps/web/test/business-fields-cy-source-media.spec.mts) · [旧表 436 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L437) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L115)

未传 playback 时素材进入视口才按 assetId、versionId 申请 preview。编辑器初始化原片、时间线图片和非源视频各签发一次，实测响应 grant.url 与各自 src 一致。动画输入图片复用该入口。

### op437

**读取工程素材和动画输入图片缩略图** · CY-001 / CY-003 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/cy-start/AssetPicture.tsx) L49 · [用例](../../apps/web/test/business-fields-cy-source-media.spec.mts) · [旧表 437 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L438)

[原生消费 · 静态 L49](../../apps/web/app/workbench/cy-start/AssetPicture.tsx#L49)

EditorTimeline 和 AnimationWorkspace 的图片均不传 playback。requestEditorAssetReadUrl 的 POST 签发完成后，img 通过浏览器原生 GET 读取短时 url。工程图片核对解码、摘要和撤权后 403，ui-005-delivery.spec.mts 另断言动画输入图片 naturalWidth 大于零。

### op438

**读取素材视频缩略图并复用同版原片播放授权** · CY-001 · 待验证 · api

[`shared.preview.ensurePreviewProxy`](shared.md#fn741) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/cy-start/AssetPicture.tsx) L56 · [用例](../../apps/web/test/business-fields-cy-source-media.spec.mts) · [旧表 438 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L439)

[原生消费 · 静态 L56](../../apps/web/app/workbench/cy-start/AssetPicture.tsx#L56)

同一 video 通过浏览器原生 GET 读取 playback ?? url。EditorSetupPanel 原片和 EditorTimeline 非源视频未传 playback，使用 cy.editor.requestEditorAssetReadUrl 单独 POST 签发的 url。时间线同版原片优先使用 shared.preview.ensurePreviewProxy 的 POST 返回值 preview.playback.url，等待期间空串不回退、不重复签发。实测与主播放器同址，分别核对原片、非源视频和代理文件摘要及撤权拒读。

### op439

**按工程修订创建成片、字幕和工程包导出** · CY-001 / CY-016 · 待验证 · api

[`cy.editorDelivery.createEditorExport`](cy.md#fn109) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/exports` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.createExport](routes.md#r389) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/cy-016-delivery-browser.test.mts) · [旧表 439 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L440)

### op440

**按所选成片规格导出并核验画幅与字幕** · CY-001 / CY-016 · 待验证 · api

[`cy.editorDelivery.createEditorExport`](cy.md#fn109) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/exports` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.createExport](routes.md#r389) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/ui-005-editor-export.spec.mts) · [旧表 440 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L441)

同一工程分别选 720p 和 1080p，下载后探测实际宽高并检查 SRT。

### op441

**回读导出历史和分项状态** · CY-001 / CY-016 · 待验证 · api

[`cy.editorDelivery.fetchEditorExports`](cy.md#fn112) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/exports` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.listExports](routes.md#r102) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/ui-005-editor-export.spec.mts) · [旧表 441 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L442)

刷新后两条规格记录均须保留。交接后的多修订导出另见 cy-016-delivery-browser.test.mts。

### op442

**确认和撤销停顿剪点** · CY-001 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-pause-trim.ts) · [用例](../../apps/web/test/cy-001-b-editor-browser.test.mts) · [旧表 442 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L443)

在草稿中选择，保存时随工程修订提交。

### op443

**按确认的停顿剪点缩短口播** · CY-001 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-pause-trim.ts) · [用例](../../apps/web/test/cy-001-b-editor-browser.test.mts) · [旧表 443 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L444)

工程修订和导出时由服务端处理。

### op444

**读取素材、分类和选镜记录** · CY-002 · 待验证 · api

[`shared.library.listLibraryItems`](shared.md#fn713) · `GET /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/items` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.listItems](routes.md#r154) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useLibraryData.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 444 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L445)

### op445

**比对重选文件夹清单** · CY-002 · 待验证 · api

[`shared.library.compareLibraryFiles`](shared.md#fn710) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/compare` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.compareSelection](routes.md#r503) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 445 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L446)

### op446

**上传新增或变更素材** · CY-002 · 待验证 · api

[`shared.library.uploadLibraryFile`](shared.md#fn716) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/items` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.uploadItem](routes.md#r502) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 446 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L447)

### op447

**删除素材条目** · CY-002 · 待验证 · api

[`shared.library.deleteLibraryItem`](shared.md#fn711) · `DELETE /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/items/{itemId}` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.deleteItem](routes.md#r5) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useLibraryData.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 447 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L448)

### op448

**按书籍用途分类预占镜头** · CY-002 · 待验证 · api

[`shared.library.prepareLibrarySelection`](shared.md#fn714) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/prepare` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.prepareSelection](routes.md#r506) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 448 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L449)

### op449

**确认选镜占用** · CY-002 · 待验证 · api

[`shared.library.transitionLibraryJob`](shared.md#fn715) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/jobs/{jobId}/commit` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.commitJob](routes.md#r505) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useSelectionController.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 449 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L450)

### op450

**取消选镜并释放占用** · CY-002 · 待验证 · api

[`shared.library.transitionLibraryJob`](shared.md#fn715) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/jobs/{jobId}/cancel` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.cancelJob](routes.md#r504) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useSelectionController.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 450 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L451)

### op451

**匹配素材库中视频的当前版本** · CY-002 · 待验证 · api

[`cy.frameStudio.listStudioAssets`](cy.md#fn134) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/LibraryFrame.tsx) · [用例](../../apps/web/test/ui-005-cy-library-browser.test.mts) · [旧表 451 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L452)

### op452

**按范围读取素材缩略图视频前缀** · CY-002 · 待验证 · api

[`cy.libraryVideo.readVideoPrefix`](cy.md#fn161) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/sources/{versionId}/video` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.readSourceVideo](routes.md#r123) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/LibraryFrame.tsx) · [用例](../../apps/web/test/ui-005-cy-library-browser.test.mts) · [旧表 452 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L453)

### op453

**选择文件或文件夹并计算本地指纹** · CY-002 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 453 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L454)

通过 shared.library.buildLocalManifest 在浏览器读取。

### op454

**从差异清单筛选待上传文件并检查书籍与分类** · CY-002 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 454 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L455)

### op455

**按优先级排除已占用镜头并回退** · CY-002 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 455 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L456)

由选镜预占接口处理，取消后释放。

### op456

**申请配稿原片试听授权** · CY-003 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/SpokenPreview.tsx) · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 456 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L457)

### op457

**试听配稿原片及已确认剪点** · CY-003 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/SpokenPreview.tsx) L68 · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 457 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L458)

[原生消费 · 静态 L68](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/SpokenPreview.tsx#L68)

requestEditorAssetReadUrl 按原片版本 POST 签发 preview 授权。浏览器原生 GET 返回的 url，核对原片播放时间及剪点跳转。

### op458

**加载动画素材** · CY-003 · 待验证 · api

[`shared.preview.fetchPreviewAssets`](shared.md#fn742) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-store.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 458 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L459)

### op459

**列出可用动画配方** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationRecipes`](cy.md#fn8) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/recipes` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.recipes](routes.md#r84) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-store.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 459 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L460)

### op460

**按类别查询动画模板** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationTemplates`](cy.md#fn11) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/templates?kind={kind}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TemplateController.listTemplates](routes.md#r204) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-store.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 460 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L461)

### op461

**读取动画快照列表** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationSnapshots`](cy.md#fn10) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.listSnapshots](routes.md#r86) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-store.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 461 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L462)

### op462

**保存后刷新快照列表** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationSnapshots`](cy.md#fn10) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.listSnapshots](routes.md#r86) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-actions.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 462 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L463)

### op463

**冻结模板版本、素材与配方参数** · CY-003 · 待验证 · api

[`cy.animation.createAnimationSnapshot`](cy.md#fn5) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.createSnapshot](routes.md#r358) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-actions.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 463 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L464)

### op464

**打开指定快照** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationSnapshotDetail`](cy.md#fn9) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots/{snapshotId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.getSnapshot](routes.md#r87) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-store.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 464 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L465)

### op465

**渲染动画预览** · CY-003 · 待验证 · api

[`cy.animation.renderAnimationSnapshot`](cy.md#fn12) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots/{snapshotId}/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.renderPreview](routes.md#r359) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-actions.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 465 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L466)

### op466

**提交动画正式渲染** · CY-003 · 待验证 · api

[`cy.animation.renderAnimationSnapshot`](cy.md#fn12) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots/{snapshotId}/render` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.renderFinal](routes.md#r360) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-actions.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 466 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L467)

### op467

**播放动画预览和正式渲染视频** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationSnapshotDetail`](cy.md#fn9) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationRenderPanel.tsx) L75 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 467 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L468)

[原生消费 · 静态 L75](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationRenderPanel.tsx#L75)

renderAnimationSnapshot 分别提交预览和正式渲染，fetchAnimationSnapshotDetail 回读 preview 和 final 记录。服务端按各自输出版本 POST /v1/storage/assets/{versionId}/read-grants 签发 preview 授权。浏览器原生 GET render.playback.url 播放两类视频，缺授权时提示刷新，撤权后旧地址拒读。

### op468

**核对动画产物** · CY-003 · 待验证 · api

[`cy.animation.verifyAnimationRenderResult`](cy.md#fn13) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/renders/{renderId}/verify` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.verifyRender](routes.md#r357) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-actions.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 468 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L469)

### op469

**比较预览与正式渲染一致性** · CY-003 · 待验证 · api

[`cy.animation.fetchAnimationConsistency`](cy.md#fn7) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots/{snapshotId}/consistency` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.consistency](routes.md#r88) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/use-animation-consistency.ts) · [用例](../../apps/web/test/cy-003-animation-browser.test.mts) · [旧表 469 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L470)

### op470

**从随包资源创建卡片动画模板** · CY-003 · 待验证 · api

[`cy.animation.createCardTemplate`](cy.md#fn6) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TemplateController.createTemplate](routes.md#r587) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/animation-model.test.mts) · [旧表 470 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L471)

[关联断言 · 静态 L193](../../apps/web/test/animation-model.test.mts#L193)

### op471

**读取口播工程版本** · CY-003 · 待验证 · api

[`cy.animationSpoken.spokenProject`](cy.md#fn16) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.getEditor](routes.md#r101) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationSpoken.tsx) · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 471 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L472)

### op472

**核对同版原片的转写底稿** · CY-003 · 待验证 · api

[`cy.animationSpoken.spokenProject`](cy.md#fn16) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.board](routes.md#r179) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationSpoken.tsx) · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 472 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L473)

### op473

**准备口播分句与停顿复核** · CY-003 · 待验证 · api

[`cy.animationSpoken.prepareSpoken`](cy.md#fn15) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/spoken/prepare` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.prepareSpoken](routes.md#r361) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationSpoken.tsx) · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 473 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L474)

### op474

**确认口播并另存工程修订** · CY-003 · 待验证 · api

[`cy.animationSpoken.confirmSpoken`](cy.md#fn14) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.saveRevision](routes.md#r394) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationSpoken.tsx) · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 474 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L475)

### op475

**确认剪点前复核原片与底稿版本** · CY-003 · 待验证 · api

[`cy.animationSpoken.confirmSpoken`](cy.md#fn14) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/spoken/prepare` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.prepareSpoken](routes.md#r361) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/AnimationSpoken.tsx) · [用例](../../apps/web/test/cy-003-animation-spoken-browser.test.mts) · [旧表 475 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L476)

### op476

**打开随包资源列表** · CY-003 / CY-005 / CY-009 / CY-011 / CY-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/gallery/CyBundlePicker.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 476 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L477)

### op477

**查看随包资源详情** · CY-003 / CY-005 / CY-009 / CY-011 / CY-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/gallery/CyBundlePicker.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 477 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L478)

### op478

**加载随包媒体预览** · CY-003 / CY-005 / CY-009 / CY-011 / CY-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/workbench/gallery/CyBundlePicker.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 478 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L479)

bundleClient(workspaceId, 'cy') 返回客户端，mediaURL 仅构造地址，由浏览器媒体元素读取。

### op479

**读取并核验动画卡片封面** · CY-003 · 待验证 · api

[`cy.cyAssets.readMedia`](cy.md#fn61) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 479 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L480)

### op480

**发起动画卡片上传** · CY-003 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 480 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L481)

### op481

**完成动画卡片上传并登记素材版本** · CY-003 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 481 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L482)

### op482

**按普通授权写入分片** · CY-003 / CY-004 / CY-005 / CY-007 / CY-011 / CY-014 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}&partNumber={partNumber}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/w7-upload-stream.test.mts) · [旧表 482 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L483)

配稿、随包资源和批注共用 sendUploadPart。授权地址已有查询串时追加 &partNumber，否则追加 ?partNumber。普通取帧分片由同源代理转发。

### op483

**提交分片摘要以申请直传** · CY-003 / CY-004 / CY-005 / CY-007 / CY-011 / CY-014 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 483 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L484)

配稿、随包资源、批注共用分片客户端。取帧直传也经过该客户端，普通取帧走独立分片接口。

### op484

**向签发地址直传分片字节** · CY-003 / CY-004 / CY-005 / CY-007 / CY-011 / CY-014 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 484 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L485)

使用 prepare 回执中的签名目标 PUT 原始字节，不向该地址拼接 partNumber。取帧直传也经过此客户端。

### op485

**核验直传回执和分片摘要** · CY-003 / CY-004 / CY-005 / CY-007 / CY-011 / CY-014 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 485 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L486)

配稿、随包资源、批注共用分片客户端。取帧直传也经过该客户端，普通取帧走独立分片接口。

### op486

**根据随包样式绘制动画卡片** · CY-003 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 486 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L487)

### op487

**创建通用图片、声音或视频素材上传会话** · CY-003 / CY-004 / CY-005 / CY-011 / CY-014 · 待验证 · api

[`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 487 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L488)

正式入口经 projectMedia 或 uploadCyVideoFile 调用，分片传输复用 shared.upload。

### op488

**按类别和用途登记已上传素材** · CY-003 / CY-004 / CY-005 / CY-011 / CY-014 · 待验证 · api

[`cy.scriptPairingUpload.uploadCyFile`](cy.md#fn209) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/animation/BundleAnimation.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 488 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L489)

正式入口经 projectMedia 或 uploadCyVideoFile 调用，分片传输复用 shared.upload。

### op489

**加载配稿看板与歧义候选** · CY-004 · 待验证 · api

[`cy.scriptPairing.fetchScriptPairingBoard`](cy.md#fn199) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.board](routes.md#r179) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 489 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L490)

### op490

**登记已上传原片** · CY-004 · 待验证 · api

[`cy.scriptPairing.addScriptPairingVideo`](cy.md#fn197) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/videos` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.addVideo](routes.md#r549) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 490 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L491)

### op491

**添加文案并按文件名配对** · CY-004 · 待验证 · api

[`cy.scriptPairing.addScriptPairingScript`](cy.md#fn196) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/scripts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.addScript](routes.md#r546) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 491 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L492)

### op492

**改名后重新配对** · CY-004 · 待验证 · api

[`cy.scriptPairing.renameScriptPairingScript`](cy.md#fn202) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/scripts/{scriptId}/rename` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.renameScript](routes.md#r548) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 492 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L493)

### op493

**移除文案并解除关联** · CY-004 · 待验证 · api

[`cy.scriptPairing.removeScriptPairingScript`](cy.md#fn201) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/scripts/{scriptId}/remove` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.removeScript](routes.md#r547) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/script-pairing-model.test.mts) · [旧表 493 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L494)

[关联断言 · 静态 L22](../../apps/web/test/script-pairing-model.test.mts#L22)

### op494

**选择自动、指定或不使用文案** · CY-004 · 待验证 · api

[`cy.scriptPairing.chooseScriptPairing`](cy.md#fn198) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/videos/{videoId}/choice` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.setChoice](routes.md#r550) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 494 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L495)

### op495

**保存原片手稿** · CY-004 · 待验证 · api

[`cy.scriptPairing.saveScriptPairingManuscript`](cy.md#fn204) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/videos/{videoId}/manuscript` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.saveManuscript](routes.md#r553) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 495 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L496)

### op496

**发起缺稿转写或获取原声时间** · CY-004 · 待验证 · api

[`cy.scriptPairing.transcribeScriptPairingVideo`](cy.md#fn207) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/videos/{videoId}/transcriptions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.transcribe](routes.md#r554) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 496 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L497)

### op497

**刷新转写底稿** · CY-004 · 待验证 · api

[`cy.scriptPairing.refreshScriptPairingDraft`](cy.md#fn200) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/videos/{videoId}/draft/refresh` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.refreshDraft](routes.md#r552) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 497 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L498)

### op498

**保存底稿校订** · CY-004 · 待验证 · api

[`cy.scriptPairing.saveScriptPairingCorrections`](cy.md#fn203) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/script-pairings/videos/{videoId}/draft/corrections` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptPairingController.saveCorrections](routes.md#r551) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 498 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L499)

### op499

**获取语音转写能力** · CY-004 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/models/capabilities?purpose=speech.transcribe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-model.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 499 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L500)

### op500

**发起配稿原片上传** · CY-004 · 待验证 · api

[`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 500 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L501)

### op501

**完成配稿原片上传并登记素材版本** · CY-004 · 待验证 · api

[`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 501 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L502)

### op502

**读取本地文案并筛选TXT与MD** · CY-004 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 502 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L503)

### op503

**只重试本批失败的配稿文件** · CY-004 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-uploads.ts) · [用例](../../apps/web/test/cy-004-script-pairing-browser.test.mts) · [旧表 503 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L504)

### op504

**申请双片研究监视器播放授权** · CY-005 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceMonitor.tsx) · [用例](../../apps/web/test/business-fields-cy-source-media.spec.mts) · [旧表 504 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L505) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L116)

双片研究按所选原片或参考视频版本申请 preview。cy-005-reference-browser.test.mts 的区间分析选择器不控制此播放器。

### op505

**播放双片研究所选参考视频** · CY-005 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceMonitor.tsx) L45 · [用例](../../apps/web/test/business-fields-cy-source-media.spec.mts) · [旧表 505 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L506)

[原生消费 · 静态 L45](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceMonitor.tsx#L45)

requestEditorAssetReadUrl 按监视器当前素材版本 POST 签发 preview 授权。浏览器原生 GET url，实测双片研究的参考视频选择器、解码、摘要和撤权拒读。

### op506

**获取参考视频候选** · CY-005 · 待验证 · api

[`shared.preview.fetchPreviewAssets`](shared.md#fn742) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-documents.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 506 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L507)

### op507

**复核图鉴参考片素材版本** · CY-005 · 待验证 · api

[`shared.preview.fetchPreviewAssets`](shared.md#fn742) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/gallery-reference.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 507 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L508)

### op508

**获取风格提案能力** · CY-005 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/models/capabilities?purpose=style.propose` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-documents.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 508 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L509)

### op509

**获取视觉研究模型选项** · CY-005 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/models/capabilities?purpose=text.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-vision.ts) · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 509 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L510)

### op510

**打开研究概览与提案** · CY-005 · 待验证 · api

[`cy.referenceProposal.fetchReferenceOverview`](cy.md#fn190) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.overview](routes.md#r164) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-documents.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 510 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L511)

### op511

**研究操作后重读提案** · CY-005 · 待验证 · api

[`cy.referenceProposal.fetchReferenceOverview`](cy.md#fn190) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.overview](routes.md#r164) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 511 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L512)

### op512

**回读区间关键帧** · CY-005 · 待验证 · api

[`cy.referenceProposal.fetchReferenceAnalysis`](cy.md#fn189) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/analyses/{analysisId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.getAnalysis](routes.md#r165) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-documents.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 512 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L513)

### op513

**分析指定素材版本和区间** · CY-005 · 待验证 · api

[`cy.referenceProposal.analyzeReference`](cy.md#fn185) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/analyses` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.analyze](routes.md#r526) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 513 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L514)

### op514

**预览参考片分析关键帧** · CY-005 · 待验证 · api

[`cy.referenceProposal.analyzeReference`](cy.md#fn185) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceFramesPanel.tsx) L27 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 514 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L515)

[原生消费 · 静态 L27](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceFramesPanel.tsx#L27)

analyzeReference 或 fetchReferenceAnalysis 返回帧授权。服务端按帧版本 POST /v1/storage/assets/{versionId}/read-grants，purpose 为 preview。浏览器通过 img 原生 GET frame.playback.url，缺授权时显示占位。

### op515

**根据参考分析生成风格提案** · CY-005 · 待验证 · api

[`cy.referenceProposal.createReferenceProposal`](cy.md#fn187) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/analyses/{analysisId}/proposals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.createProposal](routes.md#r527) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 515 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L516)

### op516

**无参考片生成排版候选** · CY-005 · 待验证 · api

[`cy.referenceProposal.createReferenceLayoutProposal`](cy.md#fn186) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/layout-proposals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.createLayoutProposal](routes.md#r528) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 516 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L517)

### op517

**修订提案参数** · CY-005 · 待验证 · api

[`cy.referenceProposal.editReferenceProposal`](cy.md#fn188) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/proposals/{proposalId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.editProposal](routes.md#r217) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 517 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L518)

### op518

**启用提案供审批引用** · CY-005 · 待验证 · api

[`cy.referenceProposal.activateReferenceProposal`](cy.md#fn184) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/proposals/{proposalId}/activate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.activateProposal](routes.md#r529) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts) · [用例](../../apps/web/test/cy-005-reference-browser.test.mts) · [旧表 518 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L519)

### op519

**回读视觉研究记录** · CY-005 · 待验证 · api

[`cy.referenceProposal.visionRequest`](cy.md#fn194) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/vision` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.visionHistory](routes.md#r167) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-vision.ts) · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 519 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L520)

### op520

**查看研究所用帧** · CY-005 · 待验证 · api

[`cy.referenceProposal.visionRequest`](cy.md#fn194) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/vision/{id}/frames` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.visionFrames](routes.md#r168) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceVision.tsx) · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 520 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L521)

### op521

**展示双片研究五张参考画面** · CY-005 · 待验证 · api

[`cy.referenceProposal.visionRequest`](cy.md#fn194) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceVision.tsx) L41 · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 521 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L522)

[原生消费 · 静态 L41](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/ReferenceVision.tsx#L41)

visionRequest 请求研究记录的 frames，服务端鉴权并通过 framePlaybacks 为各帧签发授权。浏览器原生 GET 各帧 url，首次研究与重做均断言五图解码。

### op522

**提交带单号的视觉研究** · CY-005 · 待验证 · api

[`cy.referenceProposal.visionRequest`](cy.md#fn194) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals/vision` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.vision](routes.md#r530) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-vision.ts) · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 522 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L523)

### op523

**核对视觉研究提交账号** · CY-005 · 待验证 · api

[`cy.cyAttempt.currentCyActor`](cy.md#fn63) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-vision.ts) · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 523 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L524)

### op524

**核对图鉴参考素材账号** · CY-005 · 待验证 · api

[`cy.cyAttempt.currentCyActor`](cy.md#fn63) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/gallery-reference.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 524 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L525)

### op525

**核对参考片随包资源是否可用** · CY-005 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/gallery-reference.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 525 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L526)

### op526

**读取并核验图鉴参考片** · CY-005 · 待验证 · api

[`cy.cyAssets.readMedia`](cy.md#fn61) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/gallery-reference.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 526 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L527)

### op527

**发起参考片上传** · CY-005 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/gallery-reference.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 527 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L528)

### op528

**完成参考片上传并登记素材版本** · CY-005 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/gallery-reference.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 528 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L529)

### op529

**按账号与请求内容复用视觉研究单号** · CY-005 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-vision.ts) · [用例](../../apps/web/test/qa-cyref-browser.test.mts) · [旧表 529 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L530)

### op530

**获取审批快照素材授权** · CY-006 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/SnapshotInputs.tsx) · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 530 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L531)

创建面板与排版候选分别请求 preview 授权。按实际使用的图片地址匹配签发响应，创建流程另见 cy-006-edit-approval-browser.test.mts。

### op531

**预解码审批快照原图** · CY-006 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/SnapshotInputs.tsx) L61 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 531 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L532)

[原生消费 · 静态 L61](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/SnapshotInputs.tsx#L61)

requestEditorAssetReadUrl 按快照素材版本 POST 签发 preview 授权。浏览器原生 GET image.src，解码完成后才向创建和候选面板提供地址。用例按实际显示地址匹配授权响应。

### op532

**预览创建审批时选定的快照素材** · CY-006 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditCreatePanel.tsx) L138 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 532 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L533)

[原生消费 · 静态 L138](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditCreatePanel.tsx#L138)

SourceImage 经 usePreview 调用 requestEditorAssetReadUrl，按快照的素材版本取得短时地址。浏览器通过 img 原生 GET image.url，解码失败提示检查授权。撤销该链接后，排版候选可用独立授权读取同一原图。

### op533

**加载审批工程来源** · CY-006 · 待验证 · api

[`cy.editor.fetchEditorState`](cy.md#fn105) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.getEditor](routes.md#r101) · 成功 DTO 已绑定 · 示例读回通过

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/ApprovalSource.tsx) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 533 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L534)

### op534

**读取审批可用的快照** · CY-006 · 待验证 · api

[`cy.animation.fetchAnimationSnapshots`](cy.md#fn10) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/animations/snapshots` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AnimationController.listSnapshots](routes.md#r86) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/SnapshotInputs.tsx) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 534 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L535)

### op535

**查询审批来源和选项** · CY-006 · 待验证 · api

[`cy.editApproval.fetchEditApprovalOptions`](cy.md#fn74) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/options` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.options](routes.md#r115) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-documents.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 535 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L536)

### op536

**列出审批任务** · CY-006 / CY-008 · 待验证 · api

[`cy.editApproval.fetchEditApprovalFlows`](cy.md#fn73) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.list](routes.md#r112) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-documents.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 536 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L537)

### op537

**打开审批版本和暂停检查点** · CY-006 / CY-008 · 待验证 · api

[`cy.editApproval.fetchEditApprovalDetail`](cy.md#fn72) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.detail](routes.md#r113) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-documents.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 537 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L538)

### op538

**创建绑定素材版本的审批流程** · CY-006 · 待验证 · api

[`cy.editApproval.createEditApprovalFlow`](cy.md#fn69) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.create](routes.md#r398) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 538 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L539)

### op539

**预览三套排版使用的快照原图** · CY-006 · 待验证 · api

[`cy.editor.requestEditorAssetReadUrl`](cy.md#fn107) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditLayoutCandidates.tsx) L68 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 539 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L540)

[原生消费 · 静态 L68](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditLayoutCandidates.tsx#L68)

SnapshotInputs 的 usePreview 核对快照编号和摘要，调用 requestEditorAssetReadUrl 同源 POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants，purpose 为 preview。Image 先解码，浏览器原生 GET 短时 preview.url，三案 img 共用该地址，可命中缓存。

### op540

**预览审批候选中的参考片关键帧** · CY-006 · 待验证 · api

[`cy.editApproval.createEditApprovalFlow`](cy.md#fn69) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditReferenceFrames.tsx) L25 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 540 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L541)

[原生消费 · 静态 L25](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditReferenceFrames.tsx#L25)

createEditApprovalFlow 或 fetchEditApprovalDetail 返回审批帧授权。服务端按帧版本 POST /v1/storage/assets/{versionId}/read-grants，purpose 为 preview。浏览器通过 img 原生 GET frame.playback.url，分析链接撤销后审批仍可独立读取同版帧。

### op541

**播放审批样片和成片** · CY-006 · 待验证 · api

[`cy.editApproval.fetchEditApprovalDetail`](cy.md#fn72) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditArtifactsPanel.tsx) L32 · [用例](../../apps/web/test/business-fields-cy-media.spec.mts) · [旧表 541 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L542)

[原生消费 · 静态 L32](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/EditArtifactsPanel.tsx#L32)

approveEditScreenshots 生成 sample 样片，approveEditSample 生成 final 成片，fetchEditApprovalDetail 可回读两者。服务端按各自输出版本 POST /v1/storage/assets/{versionId}/read-grants 签发 preview 授权。浏览器原生 GET artifact.playback.url 播放对应视频，加载失败时提示不可播放。

### op542

**确认截图、帧和排版** · CY-006 · 待验证 · api

[`cy.editApproval.approveEditScreenshots`](cy.md#fn68) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/approvals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.approvals](routes.md#r401) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 542 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L543)

### op543

**确认样片** · CY-006 · 待验证 · api

[`cy.editApproval.approveEditSample`](cy.md#fn67) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/approvals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.approvals](routes.md#r401) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 543 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L544)

### op544

**退回当前确认阶段** · CY-006 · 待验证 · api

[`cy.editApproval.rejectEditStage`](cy.md#fn77) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/approvals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.approvals](routes.md#r401) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 544 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L545)

### op545

**更换候选方案** · CY-006 · 待验证 · api

[`cy.editApproval.rechooseEditCandidates`](cy.md#fn76) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/rechoose` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.rechoose](routes.md#r407) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 545 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L546)

### op546

**撤销指定版本的确认** · CY-006 · 待验证 · api

[`cy.editApproval.revokeEditApproval`](cy.md#fn81) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/revoke` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.revoke](routes.md#r412) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 546 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L547)

### op547

**更换来源版本并重置审批** · CY-006 · 待验证 · api

[`cy.editApproval.reviseEditFlow`](cy.md#fn80) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/revise` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.revise](routes.md#r410) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-006-edit-approval-browser.test.mts) · [旧表 547 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L548)

### op548

**按版本确认移除审批任务** · CY-006 / CY-008 · 待验证 · api

[`cy.editApproval.removeEditTask`](cy.md#fn78) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/remove` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.remove](routes.md#r408) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-documents.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 548 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L549)

### op549

**枚举可审批原片** · CY-006 · 待验证 · api

[`cy.editApprovalOriginal.fetchEditApprovalOriginals`](cy.md#fn83) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/original-source-state.ts) · [用例](../../apps/web/test/cy-006-original-browser.test.mts) · [旧表 549 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L550)

### op550

**核对原片详情和历史版本** · CY-006 · 待验证 · api

[`cy.editApprovalOriginal.fetchEditApprovalOriginals`](cy.md#fn83) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.getAsset](routes.md#r90) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/original-source-state.ts) · [用例](../../apps/web/test/cy-006-original-browser.test.mts) · [旧表 550 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L551)

### op551

**获取提案绑定的参考素材** · CY-006 · 待验证 · api

[`cy.editApprovalOriginal.fetchProposalReferenceAsset`](cy.md#fn84) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/reference-proposals` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ReferenceController.overview](routes.md#r164) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/original-source-state.ts) · [用例](../../apps/web/test/cy-005-parity-browser.test.mts) · [旧表 551 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L552)

### op552

**签发原片选段预览授权** · CY-006 · 待验证 · api

[`cy.editApprovalOriginal.fetchEditApprovalOriginalPreview`](cy.md#fn82) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/original-source-state.ts) · [用例](../../apps/web/test/cy-006-original-browser.test.mts) · [旧表 552 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L553)

### op553

**播放审批原片选段** · CY-006 · 待验证 · api

[`cy.editApprovalOriginal.fetchEditApprovalOriginalPreview`](cy.md#fn82) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/OriginalSourcePanel.tsx) L72 · [用例](../../apps/web/test/cy-006-original-browser.test.mts) · [旧表 553 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L554)

[原生消费 · 静态 L72](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/OriginalSourcePanel.tsx#L72)

fetchEditApprovalOriginalPreview 按原片版本 POST 签发 preview 授权。浏览器原生 GET resource.previewUrl，核对就绪、选段播放位置和到点暂停。

### op554

**生成审批排版预览** · CY-006 · 待验证 · api

[`cy.editRevision.prepareLayout`](cy.md#fn93) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/layout-preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.layoutPreview](routes.md#r402) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 554 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L555)

首次请求取得 renderId，第二次带同一 renderId 读取预览。

### op555

**预解码审批排版图** · CY-006 · 待验证 · api

[`cy.editRevision.prepareLayout`](cy.md#fn93) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx) L111 · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 555 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L556)

[原生消费 · 静态 L111](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx#L111)

prepareLayout 携带 renderId 的第二次 POST 返回预览授权。浏览器原生 GET image.previewUrl，bitmap 解码成功才展示，覆盖三案和手选帧重开。

### op556

**展示审批排版图** · CY-006 · 待验证 · api

[`cy.editRevision.prepareLayout`](cy.md#fn93) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx) L48 · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 556 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L557)

[原生消费 · 静态 L48](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx#L48)

prepareLayout 返回排版帧版本与授权。浏览器原生 GET result.previewUrl，可复用预解码缓存。三案摘要各异，手选后重新生成的摘要改变。

### op557

**指定排版展示帧** · CY-006 · 待验证 · api

[`cy.editRevision.chooseDisplayFrame`](cy.md#fn88) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/layout-preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.layoutPreview](routes.md#r402) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 557 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L558)

### op558

**校验原片选段起止及长度** · CY-006 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/OriginalSourcePanel.tsx) · [用例](../../apps/web/test/cy-006-original-browser.test.mts) · [旧表 558 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L559)

### op559

**清除手选帧并恢复自动排版** · CY-006 · 待验证 · api

[`cy.editRevision.chooseDisplayFrame`](cy.md#fn88) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/layout-preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.layoutPreview](routes.md#r402) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/LayoutDisplay.tsx) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 559 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L560)

### op560

**获取改片申请人** · CY-007 · 待验证 · api

[`cy.cyAttempt.currentCyActor`](cy.md#fn63) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 560 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L561)

### op561

**打开批注、补丁与版本工作区** · CY-007 · 待验证 · api

[`cy.editRevision.fetchRevisionWorkspace`](cy.md#fn91) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.workspace](routes.md#r114) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 561 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L562)

### op562

**播放改片批注目标视频** · CY-007 · 待验证 · api

[`cy.editRevision.fetchRevisionWorkspace`](cy.md#fn91) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionAnnotationsSections.tsx) L275 · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 562 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L563)

[原生消费 · 静态 L275](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionAnnotationsSections.tsx#L275)

fetchRevisionWorkspace 携带各输出版本的播放授权。优先 finalPlaybackUrl，缺失回退 samplePlaybackUrl。浏览器原生 GET videoUrl，用例检查就绪并截取当前帧作为批注。

### op563

**保存绑定版本和时间码的批注** · CY-007 · 待验证 · api

[`cy.editRevision.createRevisionAnnotation`](cy.md#fn89) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/annotations` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.createAnnotation](routes.md#r399) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 563 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L564)

### op564

**移除已保存的批注附件** · CY-007 · 待验证 · api

[`cy.editRevision.removeRevisionAttachment`](cy.md#fn95) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/annotations/{annotationId}/attachments/{attachmentId}/remove` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.removeAttachment](routes.md#r400) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 564 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L565)

### op565

**按批注生成结构化配方补丁** · CY-007 · 待验证 · api

[`cy.editRevision.generateRevisionPatch`](cy.md#fn92) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/patches/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.generatePatch](routes.md#r405) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 565 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L566)

正式页经 submitRevisionDraft 复核申请人与单号后调用。

### op566

**应用补丁并生成新版本** · CY-007 · 待验证 · api

[`cy.editRevision.applyRevisionPatch`](cy.md#fn87) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/patches/{patchId}/apply` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.applyPatch](routes.md#r403) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 566 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L567)

### op567

**驳回补丁并保留理由** · CY-007 · 待验证 · api

[`cy.editRevision.rejectRevisionPatch`](cy.md#fn94) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/patches/{patchId}/reject` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.rejectPatch](routes.md#r404) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 567 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L568)

### op568

**撤销改片修订** · CY-007 · 待验证 · api

[`cy.editRevision.undoRevision`](cy.md#fn97) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/revisions/undo` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.undoRevision](routes.md#r411) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 568 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L569)

### op569

**生成并轮询改片排版预览** · CY-007 · 待验证 · api

[`cy.editRevision.prepareLayout`](cy.md#fn93) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/layout-preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.layoutPreview](routes.md#r402) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionLayoutPreview.tsx) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 569 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L570)

首次请求取得 renderId，第二次带同一 renderId 读取预览。

### op570

**预解码改片排版图** · CY-007 · 待验证 · api

[`cy.editRevision.prepareLayout`](cy.md#fn93) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionLayoutPreview.tsx) L45 · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 570 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L571)

[原生消费 · 静态 L45](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionLayoutPreview.tsx#L45)

prepareLayout 携带 renderId 的第二次 POST 返回预览授权。浏览器原生 GET value.previewUrl，解码失败不展示结果。用例分别生成并显示 B、C 方案。

### op571

**展示改片当前排版图** · CY-007 · 待验证 · api

[`cy.editRevision.prepareLayout`](cy.md#fn93) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionLayoutPreview.tsx) L123 · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 571 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L572)

[原生消费 · 静态 L123](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionLayoutPreview.tsx#L123)

prepareLayout 返回当前方案的图片授权。浏览器原生 GET current.previewUrl，可复用预解码缓存。用例检查两案可见、切换撤回发送选择及最终提交方案 C。

### op572

**提交补丁前复核账号** · CY-007 · 待验证 · api

[`cy.editRevisionRetry.submitRevisionDraft`](cy.md#fn99) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 572 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L573)

### op573

**丢回执后回读已有补丁** · CY-007 · 待验证 · api

[`cy.editRevisionRetry.submitRevisionDraft`](cy.md#fn99) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.workspace](routes.md#r114) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 573 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L574)

### op574

**复用申请单号提交补丁** · CY-007 · 待验证 · api

[`cy.editRevisionRetry.submitRevisionDraft`](cy.md#fn99) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/patches/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditRevisionController.generatePatch](routes.md#r405) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 574 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L575)

### op575

**提交当前帧与附件任务** · CY-007 · 待验证 · api

[`cy.frameJobs.createFrameJobRequest`](cy.md#fn118) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.createFrameJob](routes.md#r417) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-submit.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 575 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L576)

### op576

**重新打开取帧任务历史** · CY-007 · 待验证 · api

[`cy.frameJobs.listFrameJobsRequest`](cy.md#fn122) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.listFrameJobs](routes.md#r118) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-recovery.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 576 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L577)

### op577

**按任务号恢复取帧状态** · CY-007 · 待验证 · api

[`cy.frameJobs.getFrameJobRequest`](cy.md#fn120) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.getFrameJob](routes.md#r119) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-recovery.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 577 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L578)

### op578

**事件流结束后核对终态** · CY-007 · 待验证 · api

[`cy.frameJobs.getFrameJobRequest`](cy.md#fn120) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.getFrameJob](routes.md#r119) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-stream.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 578 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L579)

### op579

**恢复时核对未决任务** · CY-007 · 待验证 · api

[`cy.frameJobs.reconcileFrameJobRequest`](cy.md#fn124) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/reconcile` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.reconcileFrameJob](routes.md#r423) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-recovery.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 579 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L580)

### op580

**提交后核对是否已受理** · CY-007 · 待验证 · api

[`cy.frameJobs.reconcileFrameJobRequest`](cy.md#fn124) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/reconcile` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.reconcileFrameJob](routes.md#r423) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-submit.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 580 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L581)

### op581

**流中断后核对取帧状态** · CY-007 · 待验证 · api

[`cy.frameJobs.reconcileFrameJobRequest`](cy.md#fn124) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/reconcile` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.reconcileFrameJob](routes.md#r423) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-stream.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 581 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L582)

### op582

**按序号补读取帧事件** · CY-007 · 待验证 · api

[`cy.frameJobs.listFrameEventsRequest`](cy.md#fn121) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/events` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.listFrameJobEvents](routes.md#r120) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-stream.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 582 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L583)

断线恢复时通过 after 查询参数或 Last-Event-ID 指定起点。

### op583

**从上次事件续接取帧进度流** · CY-007 · 待验证 · api

[`cy.frameJobs.consumeFrameStream`](cy.md#fn117) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/events/stream` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.streamFrameJobEvents](routes.md#r121) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-jobs-runtime-stream.ts) · [用例](../../apps/web/test/frame-jobs.spec.mts) · [旧表 583 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L584)

断线恢复时通过 after 查询参数或 Last-Event-ID 指定起点。

### op584

**列出可取帧素材及版本** · CY-007 · 待验证 · api

[`cy.frameStudio.listStudioAssets`](cy.md#fn134) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-source-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 584 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L585)

### op585

**创建可续传视频上传会话** · CY-007 · 待验证 · api

[`cy.frameStudio.createStudioUpload`](cy.md#fn128) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 585 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L586)

### op586

**重开后检查已上传分片** · CY-007 · 待验证 · api

[`cy.frameStudio.getStudioUpload`](cy.md#fn132) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads/{uploadId}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.getUpload](routes.md#r91) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-restore.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 586 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L587)

### op587

**上传前核对分片缺口** · CY-007 · 待验证 · api

[`cy.frameStudio.getStudioUpload`](cy.md#fn132) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads/{uploadId}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.getUpload](routes.md#r91) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 587 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L588)

### op588

**恢复直传并更新授权** · CY-007 · 待验证 · api

[`cy.frameStudio.getStudioUpload`](cy.md#fn132) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads/{uploadId}/grant` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.renewUploadGrant](routes.md#r373) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 588 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L589)

重选同一文件且 record.direct 为真才 POST /grant，拒绝降级和分片摘要不符，只补缺片。普通恢复走 GET。

### op589

**上传普通通道分片** · CY-007 · 待验证 · api

[`cy.frameStudio.uploadStudioPart`](cy.md#fn150) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads/{uploadId}/parts/{partNumber}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts) · [用例](../../apps/web/test/frame-studio-model.test.mts) · [旧表 589 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L590)

普通分片以 POST 交给同源代理，客户端核对回执中的上传号和分片号。直传改用 shared.upload。

### op590

**代理为普通分片续签并转发字节** · CY-007 · 边界 · server

[入口](../../apps/web/lib/frame-jobs-proxy.ts) · [用例](../../apps/web/test/frame-jobs-route.test.mts) · [旧表 590 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L591)

grantAttemptFor 在服务端调用 POST /v1/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/grant。服务端逐片取得新授权，再向签发的 URL 追加 partNumber 并 PUT，浏览器不接触该授权。

### op591

**普通取帧分片超限时取消请求流** · CY-007 · 边界 · server

[入口](../../apps/web/lib/frame-jobs-proxy.ts) · [用例](../../apps/web/test/w7-upload-proxy-hardening.test.mts) · [旧表 591 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L592)

uploadStudioPart 提交至 POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads/{uploadId}/parts/{partNumber}。代理返回 413 并取消读取请求体，不会调用取帧任务取消接口。

### op592

**完成分片并登记片源** · CY-007 · 待验证 · api

[`cy.frameStudio.completeStudioUpload`](cy.md#fn126) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 592 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L593)

### op593

**选择已有片源时核对可用性** · CY-007 · 待验证 · api

[`cy.frameStudio.evaluateSourceReadiness`](cy.md#fn129) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/source-readiness` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.sourceReadiness](routes.md#r425) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-source-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 593 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L594)

### op594

**定位取帧点时检查片源** · CY-007 · 待验证 · api

[`cy.frameStudio.evaluateSourceReadiness`](cy.md#fn129) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/source-readiness` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.sourceReadiness](routes.md#r425) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-locate-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 594 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L595)

### op595

**上传结束后核对片源** · CY-007 · 待验证 · api

[`cy.frameStudio.evaluateSourceReadiness`](cy.md#fn129) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/source-readiness` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.sourceReadiness](routes.md#r425) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 595 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L596)

### op596

**播放指定版本的取帧视频** · CY-007 · 待验证 · api

[`cy.frameStudio.studioSourceVideoUrl`](cy.md#fn149) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/sources/{versionId}/video` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.readSourceVideo](routes.md#r123) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/FrameStudioPlayerPanel.tsx) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 596 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L597)

### op597

**提交精确时间戳取帧** · CY-007 · 待验证 · api

[`cy.frameStudio.createStudioJob`](cy.md#fn127) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.createFrameJob](routes.md#r417) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 597 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L598)

### op598

**核对取帧受理和回执** · CY-007 · 待验证 · api

[`cy.frameStudio.reconcileStudioJob`](cy.md#fn144) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/reconcile` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.reconcileFrameJob](routes.md#r423) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-polling.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 598 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L599)

### op599

**回看单条取帧详情** · CY-007 · 待验证 · api

[`cy.frameStudio.getStudioJob`](cy.md#fn131) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.getFrameJob](routes.md#r119) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-history.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 599 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L600)

### op600

**回读取帧历史列表** · CY-007 · 待验证 · api

[`cy.frameStudio.listStudioJobs`](cy.md#fn136) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.listFrameJobs](routes.md#r118) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-history.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 600 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L601)

### op601

**轮询活动取帧任务** · CY-007 · 待验证 · api

[`cy.frameStudio.listStudioJobs`](cy.md#fn136) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.listFrameJobs](routes.md#r118) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-polling.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 601 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L602)

### op602

**续签运行中任务授权** · CY-007 · 待验证 · api

[`cy.frameStudio.renewStudioJobAuthorization`](cy.md#fn145) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/authorization` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.renewFrameJob](routes.md#r418) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-lifecycle-actions.ts) · [用例](../../apps/web/test/frame-05.spec.mts) · [旧表 602 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L603)

### op603

**申请取消取帧** · CY-007 · 待验证 · api

[`cy.frameStudio.cancelStudioJob`](cy.md#fn125) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/cancel` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.cancelFrameJob](routes.md#r419) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-lifecycle-actions.ts) · [用例](../../apps/web/test/frame-05.spec.mts) · [旧表 603 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L604)

取消对象是取帧任务 jobId，不是上传会话或单个分片。

### op604

**用新意图重试失败的取帧任务** · CY-007 · 待验证 · api

[`cy.frameStudio.retryStudioJob`](cy.md#fn146) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/retry` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.retryFrameJob](routes.md#r424) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-lifecycle-actions.ts) · [用例](../../apps/web/test/frame-05.spec.mts) · [旧表 604 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L605)

### op605

**回读历史任务事件** · CY-007 · 待验证 · api

[`cy.frameStudio.listStudioEvents`](cy.md#fn135) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/events` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.listFrameJobEvents](routes.md#r120) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-history.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 605 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L606)

### op606

**轮询当前任务事件** · CY-007 · 待验证 · api

[`cy.frameStudio.listStudioEvents`](cy.md#fn135) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/events` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameJobController.listFrameJobEvents](routes.md#r120) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-polling.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 606 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L607)

### op607

**签发取帧预览链接** · CY-007 · 待验证 · api

[`cy.frameStudio.issueStudioPreviewLink`](cy.md#fn133) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/preview-links` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.issuePreviewLink](routes.md#r420) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-preview-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 607 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L608)

### op608

**刷新已过期预览链接** · CY-007 · 待验证 · api

[`cy.frameStudio.issueStudioPreviewLink`](cy.md#fn133) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/preview-links/refresh` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.refreshPreviewLink](routes.md#r421) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-preview-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 608 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L609)

### op609

**撤销预览授权** · CY-007 · 待验证 · api

[`cy.frameStudio.revokeStudioPreviewLink`](cy.md#fn147) · `POST /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/preview-revoke` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.revokePreviewLink](routes.md#r422) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-preview-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 609 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L610)

### op610

**读取并核验预览图片** · CY-007 · 待验证 · api

[`cy.frameStudio.fetchStudioPreview`](cy.md#fn130) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/{jobId}/preview/{token}` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[FrameStudioController.readPreview](routes.md#r122) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-preview-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 610 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L611)

首次签发、刷新和复查均由 studioPreviewUrl 构造同源路径。

### op611

**发起当前帧截图上传** · CY-007 · 待验证 · api

[`cy.editRevision.uploadProjectImage`](cy.md#fn98) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/revision-annotation-draft.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 611 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L612)

### op612

**完成当前帧截图上传并登记素材版本** · CY-007 · 待验证 · api

[`cy.editRevision.uploadProjectImage`](cy.md#fn98) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/revision-annotation-draft.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 612 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L613)

### op613

**发起批注附件上传** · CY-007 · 待验证 · api

[`cy.editRevision.uploadProjectImage`](cy.md#fn98) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/revision-annotation-draft.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 613 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L614)

### op614

**完成批注附件上传并登记素材版本** · CY-007 · 待验证 · api

[`cy.editRevision.uploadProjectImage`](cy.md#fn98) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/revision-annotation-draft.ts) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 614 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L615)

### op615

**发起补丁替换图片上传** · CY-007 · 待验证 · api

[`cy.editRevision.uploadProjectImage`](cy.md#fn98) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionPatchPanel.tsx) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 615 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L616)

### op616

**完成补丁替换图片上传并登记素材版本** · CY-007 · 待验证 · api

[`cy.editRevision.uploadProjectImage`](cy.md#fn98) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/RevisionPatchPanel.tsx) · [用例](../../apps/web/test/cy-007-edit-revision-browser.test.mts) · [旧表 616 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L617)

### op617

**校验取帧附件并调整附图顺序** · CY-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-attachment-actions.ts) · [用例](../../apps/web/test/frame-studio.spec.mts) · [旧表 617 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L618)

### op618

**在播放器提取当前帧并记录时间码** · CY-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/revision-annotation-draft.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 618 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L619)

### op619

**按批注版本复用未决补丁单号** · CY-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts) · [用例](../../apps/web/test/cy-007-parity-browser.test.mts) · [旧表 619 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L620)

### op620

**保存检查点和恢复目标** · CY-008 · 待验证 · api

[`cy.editApproval.pauseEditApproval`](cy.md#fn75) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/pause` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.pause](routes.md#r406) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 620 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L621)

### op621

**从指定检查点续作** · CY-008 · 待验证 · api

[`cy.editApproval.resumeEditApproval`](cy.md#fn79) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/edits/{editId}/resume` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditApprovalController.resume](routes.md#r409) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/edit-approvals/use-edit-approval-actions.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 621 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L622)

### op622

**加载项目最近的动画审批和图书制作任务** · CY-008 · 待验证 · api

[`cy.projectHistory.fetchProjectHistoryTasks`](cy.md#fn176) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.recent](routes.md#r128) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 622 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L623)

可见页面按项目读取至多 20 条，关闭状态、阶段、版本与更新时间用于定位续作。

### op623

**确认关闭动画审批任务并保留进度** · CY-006 / CY-008 · 待验证 · api

[`cy.projectHistory.closeProjectHistoryTask`](cy.md#fn170) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks/edit/{id}/close` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.changeTask](routes.md#r432) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 623 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L624)

EditFlowList 的关闭按钮经 CloseTask 确认，提交 confirmed、version 和 updatedAt。成功后进入项目历史。

### op624

**从最近任务重开动画审批任务** · CY-006 / CY-008 · 待验证 · api

[`cy.projectHistory.reopenProjectHistoryTask`](cy.md#fn181) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks/edit/{id}/reopen` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.changeTask](routes.md#r432) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 624 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L625)

仅对已关闭且可写的任务开放。携带原版本与更新时间，成功后回到原审批检查点。

### op625

**确认删除已关闭的动画审批任务** · CY-006 / CY-008 · 待验证 · api

[`cy.projectHistory.deleteProjectHistoryTask`](cy.md#fn172) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks/edit/{id}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.changeTask](routes.md#r432) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 625 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L626)

取消确认不写入。确认后按版本及更新时间删除任务并刷新列表，保留素材与成片。

### op626

**确认关闭图书制作任务并保留进度** · CY-008 / CY-012 · 待验证 · api

[`cy.projectHistory.closeProjectHistoryTask`](cy.md#fn170) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks/book/{id}/close` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.changeTask](routes.md#r432) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 626 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L627)

StudioCreationRuns 的关闭按钮经 CloseTask 确认，提交 confirmed、version 和 updatedAt。成功后进入项目历史。

### op627

**从最近任务重开图书制作任务** · CY-008 / CY-012 · 待验证 · api

[`cy.projectHistory.reopenProjectHistoryTask`](cy.md#fn181) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks/book/{id}/reopen` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.changeTask](routes.md#r432) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 627 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L628)

仅对已关闭且可写的任务开放。携带原版本与更新时间，成功后按 bookId 和制作记录 ID 回到原书。

### op628

**确认删除已关闭的图书制作任务** · CY-008 / CY-012 · 待验证 · api

[`cy.projectHistory.deleteProjectHistoryTask`](cy.md#fn172) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/tasks/book/{id}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.changeTask](routes.md#r432) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/RecentTasks.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 628 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L629)

取消确认不写入。确认后按版本及更新时间删除任务并刷新列表，保留素材与成片。

### op629

**按历史成片版本分段展开字幕全文** · CY-008 · 待验证 · api

[`cy.projectHistory.fetchProjectHistoryFullText`](cy.md#fn174) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/fulltext/{versionNo}?part={part}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.fullText](routes.md#r126) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryText.tsx) · [用例](../../apps/web/test/cy-history-reopen-fulltext.spec.mts) · [旧表 629 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L630)

按需从第 0 段读取并核对版本、段号、总段数、字符数和 SHA-256。切换时取消原请求，缺失或校验失败不显示残文。

### op630

**按条件分页查找历史版本** · CY-008 · 待验证 · api

[`cy.projectHistory.fetchProjectHistoryList`](cy.md#fn175) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.list](routes.md#r124) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/use-history-workspace.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 630 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L631)

筛选条件和分页由查询参数传递。

### op631

**核对版本详情与引用** · CY-008 · 待验证 · api

[`cy.projectHistory.fetchProjectHistoryDetail`](cy.md#fn173) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.detail](routes.md#r125) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/use-history-workspace.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 631 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L632)

### op632

**签发历史片预览访问链接** · CY-008 · 待验证 · api

[`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/access` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.createAccess](routes.md#r426) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/history-mutations.ts) · [用例](../../apps/web/test/ui-ux-cy-history.spec.mts) · [旧表 632 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L633)

purpose 为 preview。恢复后另发一次 access 请求，核对签发地址和播放器 src 一致。

### op633

**签发历史片下载链接** · CY-008 · 待验证 · api

[`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/access` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.createAccess](routes.md#r426) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/history-mutations.ts) · [用例](../../apps/web/test/ui-ux-cy-history.spec.mts) · [旧表 633 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L634)

purpose 为 download。恢复后签发一次下载链接，文件内容通过返回的 access.url 读取。

### op634

**移入已删除** · CY-008 · 待验证 · api

[`cy.projectHistory.recycleProjectHistory`](cy.md#fn179) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/recycle` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.recycle](routes.md#r427) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/history-mutations.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 634 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L635)

### op635

**恢复历史成片** · CY-008 · 待验证 · api

[`cy.projectHistory.restoreProjectHistory`](cy.md#fn182) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/restore` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.restore](routes.md#r430) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/history-mutations.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 635 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L636)

### op636

**添加历史片引用** · CY-008 · 待验证 · api

[`cy.projectHistory.addProjectHistoryReference`](cy.md#fn169) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.createReference](routes.md#r428) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/history-mutations.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 636 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L637)

### op637

**释放指定引用** · CY-008 · 待验证 · api

[`cy.projectHistory.releaseProjectHistoryReference`](cy.md#fn180) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/references/{referenceId}/release` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectHistoryController.releaseReference](routes.md#r429) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/history-mutations.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 637 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L638)

### op638

**按版本移除创作任务** · CY-008 / CY-012 · 待验证 · api

[`cy.bookCreation.removeStudioRun`](cy.md#fn38) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/runs/{runId}/remove` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationRemove](routes.md#r267) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 638 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L639)

### op639

**播放历史授权视频** · CY-008 · 待验证 · api

[`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryAccessPanel.tsx) L21 · [用例](../../apps/web/test/cy-008-pause-history-browser.test.mts) · [旧表 639 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L640)

[原生消费 · 静态 L21](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryAccessPanel.tsx#L21)

createProjectHistoryAccess 按 historyId POST 签发 preview 授权。视频元素通过浏览器原生 GET 读取第 1 版 access.url，由同源代理 /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/access/{grantId} 转发文件，与新窗口共用授权。用例检查视频就绪且播放时间推进，无独立读取客户端。

### op640

**新窗口打开历史预览链接** · CY-008 · 待验证 · api

[`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryAccessPanel.tsx) L29 · [用例](../../apps/web/test/business-fields-cy-history.spec.mts) · [旧表 640 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L641)

[原生消费 · 静态 L29](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryAccessPanel.tsx#L29)

复用 createProjectHistoryAccess 为第 1 版 POST 签发的 preview 授权。点击链接触发浏览器原生 GET access.url，经同源代理 /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/access/{grantId} 读取 MP4。核对导航响应摘要和新窗口播放进度，打开链接不重复签发。

### op641

**读取历史下载链接的 MP4 内容** · CY-008 · 待验证 · api

[`cy.projectHistory.createProjectHistoryAccess`](cy.md#fn171) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryAccessPanel.tsx) L44 · [用例](../../apps/web/test/business-fields-cy-history.spec.mts) · [旧表 641 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L642)

[原生消费 · 静态 L44](../../apps/web/app/workbench/[workbench]/projects/[projectId]/history/HistoryAccessPanel.tsx#L44)

createProjectHistoryAccess 为同一 historyId 的第 1 版单独 POST 签发 download 授权。点击下载触发浏览器原生 GET access.url，经同源代理 /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/access/{grantId} 读取 MP4。实测下载文件长度和 SHA-256，预览与下载各签发一次。cy-008-pause-history-browser.test.mts 另从 href 发起 GET 核对字节数、摘要响应头及到期时间，未模拟系统另存为。

### op642

**加载图鉴条目供页面筛选** · CY-009 · 待验证 · api

[`cy.gallery.listGalleryEntries`](cy.md#fn154) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listEntries](routes.md#r53) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 642 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L643)

GalleryPanel 经 useGalleryCatalog 不带筛选参数加载，来源与用途筛选在页面内完成。

### op643

**列出可选或已停用模板** · CY-009 · 待验证 · api

[`cy.gallery.listGalleryTemplates`](cy.md#fn156) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates?includeRetired=true` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listTemplates](routes.md#r59) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 643 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L644)

图鉴管理包含停用模板，图书风格选择只查可用模板。

### op644

**新建风格模板** · CY-009 · 待验证 · api

[`cy.gallery.createGalleryTemplate`](cy.md#fn153) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.createTemplate](routes.md#r319) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 644 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L645)

### op645

**更新指定模板版本** · CY-009 · 待验证 · api

[`cy.gallery.updateGalleryTemplate`](cy.md#fn160) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates/{templateId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.updateTemplate](routes.md#r321) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 645 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L646)

### op646

**停用指定版本** · CY-009 · 待验证 · api

[`cy.gallery.retireGalleryTemplate`](cy.md#fn159) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates/{templateId}/retire` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.retireTemplate](routes.md#r320) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 646 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L647)

### op647

**加载项目历史样片** · CY-009 · 待验证 · api

[`cy.gallery.listHistoryClips`](cy.md#fn157) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listClips](routes.md#r56) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 647 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L648)

### op648

**删除历史样片** · CY-009 · 待验证 · api

[`cy.gallery.changeHistoryClip`](cy.md#fn151) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips/{clipId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.deleteClip](routes.md#r316) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 648 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L649)

### op649

**恢复历史样片** · CY-009 · 待验证 · api

[`cy.gallery.changeHistoryClip`](cy.md#fn151) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips/{clipId}/restore` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.restoreClip](routes.md#r317) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 649 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L650)

### op650

**列出风格任务** · CY-009 · 待验证 · api

[`cy.gallery.listGalleryTasks`](cy.md#fn155) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listTasks](routes.md#r57) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 650 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L651)

### op651

**固定逐条选择的模板和参考样片版本** · CY-009 · 待验证 · api

[`cy.gallery.createGalleryTask`](cy.md#fn152) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.createTask](routes.md#r318) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 651 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L652)

### op652

**回看任务的绑定快照** · CY-009 · 待验证 · api

[`cy.gallery.readGalleryTask`](cy.md#fn158) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.readTask](routes.md#r58) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 652 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L653)

### op653

**从随包风格保存图鉴模板** · CY-009 · 待验证 · api

[`cy.cyAssets.saveStyle`](cy.md#fn62) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.createTemplate](routes.md#r319) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/gallery/GalleryPanel.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 653 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L654)

### op654

**加载图鉴封面** · CY-009 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/workbench/gallery/StyleBrowser.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 654 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L655)

### op655

**逐项选择样片或历史成片** · CY-009 · 边界 · local

[入口](../../apps/web/app/workbench/gallery/GalleryTaskForm.tsx) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 655 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L656)

### op656

**打开工作空间书架** · CY-010 · 待验证 · api

[`cy.bookStudio.listStudioBooks`](cy.md#fn50) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.listBooks](routes.md#r30) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useBookStudioShelf.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 656 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L657)

### op657

**上传独立PDF并导入书页** · CY-010 · 待验证 · api

[`cy.bookStudio.importStudioPdf`](cy.md#fn49) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.importBook](routes.md#r261) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useBookStudio.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 657 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L658)

### op658

**按版本更新书名、封面、关键词和每日设置** · CY-010 · 待验证 · api

[`cy.bookStudio.configureStudioBook`](cy.md#fn45) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.configureBook](routes.md#r211) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useBookStudioShelf.ts) · [用例](../../apps/web/test/cy-book-settings.test.mts) · [旧表 658 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L659)

### op659

**打开书籍、页码与草稿** · CY-010 · 待验证 · api

[`cy.bookStudio.openStudioBook`](cy.md#fn53) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.openBook](routes.md#r31) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useBookStudioShelf.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 659 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L660)

### op660

**在样式选择器试听本书成片** · CY-010 / CY-012 · 待验证 · api

[`cy.bookStudio.openStudioBook`](cy.md#fn53) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StyleCover.tsx) L166 · [用例](../../apps/web/test/ui-ux-books-data.spec.mts) · [旧表 660 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L661)

[原生消费 · 静态 L166](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StyleCover.tsx#L166)

openStudioBook 重开书籍，服务端按 filmVersionId 签发 preview 授权。样式及排版匹配后浏览器原生 GET film.playbackUrl，实测播放并核对视频宽度。

### op661

**读取原始书页并验证响应类型** · CY-010 · 待验证 · api

[`cy.bookPages.loadSourcePageImage`](cy.md#fn42) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/pages/{pageNumber}/image` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.getPageImage](routes.md#r37) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioOriginalPageViewer.tsx) · [用例](../../apps/web/test/studio-creation-model.test.mts) · [旧表 661 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L662)

### op662

**按原方向将PDF书页转图** · CY-010 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useBookStudio.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 662 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L663)

服务端导入流程内部处理。

### op663

**核对图书选稿模型配置** · CY-011 · 待验证 · api

[`shared.models.fetchModelSelections`](shared.md#fn720) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/models/selections` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.listSelections](routes.md#r72) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaGeneration.tsx) · [用例](../../apps/web/test/cy-011-research.spec.mts) · [旧表 663 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L664)

### op664

**选稿前核对当前账号** · CY-011 · 待验证 · api

[`cy.cyAttempt.studioIdeaActor`](cy.md#fn65) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaGeneration.tsx) · [用例](../../apps/web/test/studio-creation-model.test.mts) · [旧表 664 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L665)

[关联断言 · 静态 L235](../../apps/web/test/studio-creation-model.test.mts#L235)

### op665

**查询选题参考视频** · CY-011 · 待验证 · api

[`cy.frameStudio.listStudioAssets`](cy.md#fn134) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 665 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L666)

### op666

**查询图书草稿可用参考视频** · CY-011 · 待验证 · api

[`cy.frameStudio.listStudioAssets`](cy.md#fn134) · `GET /api/cy/frame-jobs/{workspaceId}/workbenches/cy/projects/{projectId}/frame-jobs/assets` · [BFF](../../apps/web/app/api/cy/frame-jobs/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 666 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L667)

### op667

**读取图书可选图鉴条目** · CY-011 · 待验证 · api

[`cy.gallery.listGalleryEntries`](cy.md#fn154) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/entries?mode=style` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listEntries](routes.md#r53) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 667 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L668)

### op668

**查询图书风格模板** · CY-011 · 待验证 · api

[`cy.gallery.listGalleryTemplates`](cy.md#fn156) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listTemplates](routes.md#r59) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 668 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L669)

图书入口显式传 false，不附 includeRetired。选择纸书方案 v1 后保存并重开检查。

### op669

**获取图书参考历史成片** · CY-011 · 待验证 · api

[`cy.gallery.listHistoryClips`](cy.md#fn157) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listClips](routes.md#r56) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/business-fields-cy-gallery.spec.mts) · [旧表 669 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L670) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L117)

缺少自有视频时历史片不可选，上传后选中旧片 v2，保存核对 clipId 与 version。

### op670

**选择项目风格任务** · CY-011 · 待验证 · api

[`cy.gallery.listGalleryTasks`](cy.md#fn155) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listTasks](routes.md#r57) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/business-fields-cy-gallery.spec.mts) · [旧表 670 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L671) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L118)

按任务名、模板名和版本选择项目任务，再读取该任务的绑定行。

### op671

**核对任务绑定的图书素材** · CY-011 · 待验证 · api

[`cy.gallery.readGalleryTask`](cy.md#fn158) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.readTask](routes.md#r58) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/business-fields-cy-gallery.spec.mts) · [旧表 671 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L672) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L119)

选择任务行替换历史片，重开核对行名和生效风格。撤权拒绝另见 studio-creation-model.test.mts。

### op672

**同稿更换历史片与任务行并清空视觉参考** · CY-011 · 待验证 · api

[`cy.bookStudio.updateStudioDraft`](cy.md#fn56) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.updateDraft](routes.md#r212) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioReferences.tsx) · [用例](../../apps/web/test/business-fields-cy-gallery.spec.mts) · [旧表 672 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L673) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L120)

按修订核对四次写入。换任务保留自有视频，清空时显式提交 gallery 和 referenceVideo 为 null、styleIds 为空数组。

### op673

**保存图书所选随包模板** · CY-011 · 待验证 · api

[`cy.cyAssets.saveStyle`](cy.md#fn62) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.createTemplate](routes.md#r319) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 673 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L674)

### op674

**手动登记并去重选题参考** · CY-011 · 待验证 · api

[`cy.bookStudio.registerStudioReference`](cy.md#fn54) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.registerReference](routes.md#r280) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 674 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L675)

### op675

**按本书书页生成本地基础稿** · CY-011 · 待验证 · api

[`cy.bookStudio.generateStudioIdeas`](cy.md#fn47) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/ideas` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.generateIdeas](routes.md#r278) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeasPanel.tsx) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 675 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L676)

请求体仅传 mode 为 local，选页由服务端处理。

### op676

**按调研轮次与模型配置生成选题** · CY-011 · 待验证 · api

[`cy.bookStudio.generateStudioIdeas`](cy.md#fn47) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/ideas` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.generateIdeas](routes.md#r278) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaGeneration.tsx) · [用例](../../apps/web/test/cy-011-research.spec.mts) · [旧表 676 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L677)

### op677

**将所选稿件转为草稿** · CY-011 · 待验证 · api

[`cy.bookStudio.selectStudioIdea`](cy.md#fn55) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/ideas/{ideaId}/select` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.selectIdea](routes.md#r279) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeasPanel.tsx) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 677 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L678)

### op678

**保存文案、页码与风格修订** · CY-011 · 待验证 · api

[`cy.bookStudio.updateStudioDraft`](cy.md#fn56) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.updateDraft](routes.md#r212) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 678 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L679)

### op679

**绑定或清除视觉参考** · CY-011 · 待验证 · api

[`cy.bookStudio.updateStudioDraft`](cy.md#fn56) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.updateDraft](routes.md#r212) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 679 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L680)

### op680

**向当前修订绑定完整配音** · CY-011 · 待验证 · api

[`cy.bookStudio.uploadStudioAudio`](cy.md#fn57) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/audio?revision={revision}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.uploadAudio](routes.md#r271) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 680 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L681)

### op681

**锁定稿件与配音** · CY-011 · 待验证 · api

[`cy.bookStudio.lockStudioDraft`](cy.md#fn51) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/lock` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.lockDraft](routes.md#r276) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 681 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L682)

### op682

**生成排版候选** · CY-011 · 待验证 · api

[`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/layouts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.generateLayouts](routes.md#r275) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 682 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L683)

### op683

**显示图书排版缩略图** · CY-011 · 待验证 · api

[`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioLayoutPanel.tsx) L89 · [用例](../../apps/web/test/business-fields-cy-book-media.spec.mts) · [旧表 683 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L684)

[原生消费 · 静态 L89](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioLayoutPanel.tsx#L89)

generateStudioLayouts 返回按 previewVersionId 签发的 preview 授权。浏览器原生 GET layout.previewUrl，校验所选缩略图地址并解码。

### op684

**在窄屏稿件区预览选中排版** · CY-011 · 待验证 · api

[`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioScriptPanel.tsx) L119 · [用例](../../apps/web/test/business-fields-cy-book-media.spec.mts) · [旧表 684 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L685)

[原生消费 · 静态 L119](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioScriptPanel.tsx#L119)

generateStudioLayouts 返回各方案授权，浏览器原生 GET previewLayout.previewUrl，选中第二案后核对地址及解码。

### op685

**放大所选图书排版** · CY-011 · 待验证 · api

[`cy.bookStudio.generateStudioLayouts`](cy.md#fn48) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioLayoutPreviewDialog.tsx) L99 · [用例](../../apps/web/test/business-fields-cy-book-media.spec.mts) · [旧表 685 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L686)

[原生消费 · 静态 L99](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioLayoutPreviewDialog.tsx#L99)

generateStudioLayouts 携带的 preview 授权由大图复用。浏览器原生 GET layout.previewUrl，可命中缓存。核对所选图摘要和撤权后的 403。

### op686

**按修订确认排版** · CY-011 · 待验证 · api

[`cy.bookStudio.approveStudioDraft`](cy.md#fn43) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/approve` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.approveDraft](routes.md#r270) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 686 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L687)

### op687

**生成已审批的图书成片** · CY-011 · 待验证 · api

[`cy.bookStudio.finalizeStudioDraft`](cy.md#fn46) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/final` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.finalizeDraft](routes.md#r274) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 687 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L688)

### op688

**播放已审批的图书成片** · CY-011 · 待验证 · api

[`cy.bookStudio.finalizeStudioDraft`](cy.md#fn46) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) L70 · [用例](../../apps/web/test/business-fields-cy-book-media.spec.mts) · [旧表 688 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L689)

[原生消费 · 静态 L70](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx#L70)

finalizeStudioDraft 返回按 filmVersionId 签发的 preview 授权。浏览器原生 GET entry.playbackUrl，实测修订 2 的第二案、尺寸、时长和播放进度。失效后另由 readExport 回读。

### op689

**新窗口打开图书成片** · CY-011 · 待验证 · api

[`cy.bookStudio.finalizeStudioDraft`](cy.md#fn46) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) L153 · [用例](../../apps/web/test/business-fields-cy-book-media.spec.mts) · [旧表 689 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L690)

[原生消费 · 静态 L153](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx#L153)

复用 finalizeStudioDraft 返回的播放授权，点击打开成片触发浏览器原生 GET entry.playbackUrl。核对新窗口播放、文件摘要和撤权拒读。字幕与工程链接拦截默认跳转，另由 downloadExport 校验下载。

### op690

**一键生成图书成片** · CY-011 · 待验证 · api

[`cy.bookStudio.oneClickStudioDraft`](cy.md#fn52) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/one-click` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.oneClickDraft](routes.md#r277) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/cy-011-book-studio-browser.test.mts) · [旧表 690 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L691)

### op691

**枚举图书样式封面** · CY-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StyleCover.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 691 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L692)

### op692

**核对封面资源版本** · CY-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StyleCover.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 692 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L693)

### op693

**读取并核验样式封面** · CY-011 · 待验证 · api

[`cy.cyAssets.readMedia`](cy.md#fn61) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StyleCover.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 693 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L694)

### op694

**读取并核验图书参考媒体** · CY-011 · 待验证 · api

[`cy.cyAssets.readMedia`](cy.md#fn61) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 694 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L695)

### op695

**发起图书随包媒体上传** · CY-011 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 695 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L696)

### op696

**完成图书随包媒体上传并登记素材版本** · CY-011 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioGallery.tsx) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 696 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L697)

### op697

**发起图书参考视频上传** · CY-011 · 待验证 · api

[`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 697 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L698)

### op698

**完成图书参考视频上传并登记素材版本** · CY-011 · 待验证 · api

[`cy.scriptPairingUpload.uploadCyVideoFile`](cy.md#fn210) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 698 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L699)

### op699

**导入本地选题参考并预填待核对字段** · CY-011 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaReferences.tsx) · [用例](../../apps/web/test/cy-011-book-reference-browser.test.mts) · [旧表 699 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L700)

### op700

**按账号、书籍和研究轮次复用选稿单号** · CY-011 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioIdeaGeneration.tsx) · [用例](../../apps/web/test/cy-011-research.spec.mts) · [旧表 700 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L701)

### op701

**自动选镜并按完整配音对齐书页和字幕** · CY-011 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/book-studio-actions.ts) · [用例](../../apps/web/test/qa-cy-book.test.mts) · [旧表 701 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L702)

由图书出片请求触发。

### op702

**读取 CC0 动作音效目录状态和刷新权限** · CY-014 · 待验证 · api

[`cy.bookCreation.getStudioCreationCatalog`](cy.md#fn30) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationCatalog](routes.md#r33) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreation.ts) · [用例](../../apps/web/test/cy-cc0-catalog-browser.test.mts) · [旧表 702 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L703)

共用创作目录响应的 creation.soundCatalog，区分未配置、离线、同步和可用状态，读取不触发手动刷新。

### op703

**手动刷新图书创作的 CC0 动作音效目录** · CY-014 · 待验证 · api

[`cy.bookCreation.refreshStudioSoundCatalog`](cy.md#fn37) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/sound-catalog/refresh` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationSoundCatalogRefresh](routes.md#r269) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreation.ts) · [用例](../../apps/web/test/cy-cc0-catalog-browser.test.mts) · [旧表 703 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L704)

逐次按账号和图书验权。仅在可刷新且本页无在途刷新时提交，不传文稿或素材内容。回执读取 soundCatalog，离线时保留可用目录。

### op704

**查询模式、风格、同书历史和运行记录** · CY-012 / CY-015 · 待验证 · api

[`cy.bookCreation.getStudioCreationCatalog`](cy.md#fn30) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationCatalog](routes.md#r33) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreation.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 704 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L705)

### op705

**预检创作模式与费用** · CY-012 · 待验证 · api

[`cy.bookCreation.planStudioCreation`](cy.md#fn35) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/creation/plan` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationPlan](routes.md#r273) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 705 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L706)

### op706

**预检图书首片音效与检索开关** · CY-014 · 待验证 · api

[`cy.bookCreation.planStudioCreation`](cy.md#fn35) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/creation/plan` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationPlan](routes.md#r273) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-014-book-sound.test.mts) · [旧表 706 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L707)

关闭档强制 soundOnline 为 false，换档清除旧计划，轻柔档可显式开启检索。

### op707

**提交所选创作模式** · CY-012 · 待验证 · api

[`cy.bookCreation.createStudioCreation`](cy.md#fn29) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/creation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationCreate](routes.md#r272) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 707 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L708)

### op708

**按首片音效选项生成图书成片** · CY-014 · 待验证 · api

[`cy.bookCreation.createStudioCreation`](cy.md#fn29) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/drafts/{draftId}/creation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationCreate](routes.md#r272) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-014-book-sound.test.mts) · [旧表 708 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L709)

沿用创作请求携带 soundProfile 和 soundOnline，离线检索失败后回退本地，重开核对成片声音记录。

### op709

**确认创作方案并继续出片** · CY-012 · 待验证 · api

[`cy.bookCreation.confirmStudioCreation`](cy.md#fn28) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/runs/{runId}/confirm` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationConfirm](routes.md#r266) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 709 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L710)

### op710

**按模式和顺序批量创作** · CY-012 / CY-015 · 待验证 · api

[`cy.bookBatch.batchStudioCreation`](cy.md#fn18) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batch` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatch](routes.md#r262) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 710 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L711)

### op711

**按同稿各队列项的音效快照批量出片** · CY-014 / CY-015 · 待验证 · api

[`cy.bookBatch.batchStudioCreation`](cy.md#fn18) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batch` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatch](routes.md#r262) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/business-fields-cy-sound.spec.mts) · [旧表 711 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L712)

切回默认方案后预检省略音效字段，批量仍分别提交轻柔和关闭档。重开核对两条成片并解码下载的 MP4 比较音轨。

### op712

**选择创作模式并校验风格顺序** · CY-012 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/studio-creation-model.test.mts) · [旧表 712 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L713)

### op713

**在沙箱中渲染自由创作片段** · CY-012 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-012-book-studio-creation-browser.test.mts) · [旧表 713 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L714)

服务端执行白名单与沙箱限制。

### op714

**加载原稿校对所用工程** · CY-013 · 待验证 · api

[`cy.editor.fetchEditorState`](cy.md#fn105) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorController.getEditor](routes.md#r101) · 成功 DTO 已绑定 · 示例读回通过

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-documents.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 714 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L715)

### op715

**加载校对可插入的截图** · CY-013 · 待验证 · api

[`shared.preview.fetchPreviewAssets`](shared.md#fn742) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-documents.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 715 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L716)

### op716

**加载原稿与截图校对状态** · CY-013 · 待验证 · api

[`cy.manuscript.fetchManuscriptState`](cy.md#fn164) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/manuscripts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ManuscriptController.getManuscript](routes.md#r155) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-documents.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 716 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L717)

### op717

**打开原稿历史修订** · CY-013 · 待验证 · api

[`cy.manuscript.fetchManuscriptRevision`](cy.md#fn163) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/manuscripts/revisions/{revision}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ManuscriptController.getRevision](routes.md#r156) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-documents.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 717 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L718)

### op718

**自动匹配原稿、字幕与插图位置** · CY-013 · 待验证 · api

[`cy.manuscript.requestManuscriptAnalysis`](cy.md#fn167) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/manuscripts/analyze` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ManuscriptController.analyze](routes.md#r507) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-workspace.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 718 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L719)

### op719

**保存原稿初版** · CY-013 · 待验证 · api

[`cy.manuscript.initializeManuscript`](cy.md#fn165) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/manuscripts/init` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ManuscriptController.initManuscript](routes.md#r508) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-workspace.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 719 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L720)

### op720

**保存人工校对和截图起点** · CY-013 · 待验证 · api

[`cy.manuscript.saveManuscriptRevision`](cy.md#fn168) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/manuscripts/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ManuscriptController.saveRevision](routes.md#r509) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-workspace.ts) · [用例](../../apps/web/test/cy-013-manuscript-browser.test.mts) · [旧表 720 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L721)

### op721

**解析DOCX正文和显式分页** · CY-013 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-workspace.ts) · [用例](../../apps/web/test/cy-013-page-break.test.mts) · [旧表 721 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L722)

### op722

**导入文本或粘贴原稿** · CY-013 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-workspace.ts) · [用例](../../apps/web/test/cy-013-manuscript-parity-browser.test.mts) · [旧表 722 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L723)

### op723

**初始化工程音效和配乐** · CY-014 · 待验证 · api

[`cy.sound.fetchSoundState`](cy.md#fn213) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.state](routes.md#r108) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-state.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 723 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L724)

### op724

**操作后重新读取音效版本** · CY-014 · 待验证 · api

[`cy.sound.fetchSoundState`](cy.md#fn213) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.state](routes.md#r108) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 724 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L725)

### op725

**保存配乐模式、单镜开关与授权信息** · CY-014 · 待验证 · api

[`cy.sound.saveSoundRevision`](cy.md#fn214) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.save](routes.md#r396) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 725 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L726)

### op726

**同一工程改为轻柔并关闭首镜后另存音效修订** · CY-014 · 待验证 · api

[`cy.sound.saveSoundRevision`](cy.md#fn214) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound/revisions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.save](routes.md#r396) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/business-fields-cy-sound.spec.mts) · [旧表 726 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L727)

检查两次保存各自的 expectedRevision、editorRevision、profile 和 mutedShots，重开核对第二镜主动作及增益。

### op727

**按修订导出混音** · CY-014 · 待验证 · api

[`cy.sound.exportSoundRevision`](cy.md#fn212) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound/revisions/{revision}/exports` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.exportRevision](routes.md#r397) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 727 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L728)

### op728

**重开后仅导出最新音效修订一次** · CY-014 · 待验证 · api

[`cy.sound.exportSoundRevision`](cy.md#fn212) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound/revisions/{revision}/exports` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.exportRevision](routes.md#r397) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/business-fields-cy-sound.spec.mts) · [旧表 728 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L729)

按修订 2 导出，核对请求次数、音效数、旁白保留、校验结果和产物摘要。

### op729

**播放音效修订导出的混音视频** · CY-014 · 待验证 · api

[`cy.sound.exportSoundRevision`](cy.md#fn212) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorSoundExports.tsx) L137 · [用例](../../apps/web/test/business-fields-cy-sound.spec.mts) · [旧表 729 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L730)

[原生消费 · 静态 L137](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorSoundExports.tsx#L137)

exportSoundRevision 返回混音记录，重新打开时 fetchSoundState 回读。服务端按输出版本 POST /v1/storage/assets/{versionId}/read-grants 签发 preview 授权。浏览器通过 video 原生 GET exported.playback.url，旧地址撤销后返回 403。

### op730

**核验混音产物** · CY-014 · 待验证 · api

[`cy.sound.verifySoundExport`](cy.md#fn217) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound/exports/{exportId}/verify` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.verifyExport](routes.md#r395) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 730 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L731)

### op731

**对比两个混音版本** · CY-014 · 待验证 · api

[`cy.sound.compareSoundExports`](cy.md#fn211) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/sound/compare?left={left}&right={right}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SoundController.compare](routes.md#r109) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 731 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L732)

### op732

**列出可用声音素材** · CY-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/sound-picker.ts) · [用例](../../apps/web/test/ui-ux-cy-sound-pick.spec.mts) · [旧表 732 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L733)

### op733

**读取音效资源与许可** · CY-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/sound-picker.ts) · [用例](../../apps/web/test/ui-ux-cy-sound-pick.spec.mts) · [旧表 733 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L734)

### op734

**读取并核验外部音效** · CY-014 · 待验证 · api

[`cy.cyAssets.readMedia`](cy.md#fn61) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/sound-picker.ts) · [用例](../../apps/web/test/cy-data.spec.mts) · [旧表 734 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L735)

### op735

**发起外部音效上传** · CY-014 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/sound-picker.ts) · [用例](../../apps/web/test/ui-ux-cy-sound-pick.spec.mts) · [旧表 735 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L736)

### op736

**完成外部音效上传并登记素材版本** · CY-014 · 待验证 · api

[`cy.cyAssets.projectMedia`](cy.md#fn60) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/sound-picker.ts) · [用例](../../apps/web/test/ui-ux-cy-sound-pick.spec.mts) · [旧表 736 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L737)

### op737

**编排动作音效并自动混音** · CY-014 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-sound-commands.ts) · [用例](../../apps/web/test/cy-014-sound-browser.test.mts) · [旧表 737 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L738)

按音效修订导出触发。

### op738

**按图书列出制作批次** · CY-015 · 待验证 · api

[`cy.bookBatch.listStudioCreationBatches`](cy.md#fn22) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatchList](routes.md#r35) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationBatchState.ts) · [用例](../../apps/web/test/cy-batch-queue-browser.test.mts) · [旧表 738 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L739)

### op739

**仅取消本批待制作项** · CY-015 · 待验证 · api

[`cy.bookBatch.cancelStudioCreationBatchPending`](cy.md#fn19) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batches/{batchId}/cancel-pending` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatchCancel](routes.md#r264) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationBatchState.ts) · [用例](../../apps/web/test/cy-batch-queue-browser.test.mts) · [旧表 739 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L740)

### op740

**停止已开工的图书出片并保留素材** · CY-015 · 待验证 · api

[`cy.bookBatch.stopStudioCreationRun`](cy.md#fn25) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/runs/{runId}/stop` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationStop](routes.md#r268) · 成功 DTO 已绑定 · 合成探针 fetch

— · [用例](../../apps/web/test/cy-book-stop-client.test.mts) · 无精确旧行

[关联断言 · 静态 L5](../../apps/web/test/cy-book-stop-client.test.mts#L5)

共享客户端和后端已接入。正式页面由前端负责人接入，不计作页面通过。

### op741

**查询逐条结果和工程交接** · CY-015 · 待验证 · api

[`cy.bookBatch.getStudioCreationBatch`](cy.md#fn20) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batches/{batchId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatchGet](routes.md#r36) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationBatchState.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 740 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L741)

### op742

**仅补交失败条目** · CY-015 · 待验证 · api

[`cy.bookBatch.retryStudioCreationBatch`](cy.md#fn24) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batches/{batchId}/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatchRetry](routes.md#r265) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 741 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L742)

### op743

**查看批量创作状态** · CY-015 · 待验证 · api

[`cy.bookBatch.getStudioCreationBatchStatus`](cy.md#fn21) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batch/status` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatchStatus](routes.md#r34) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationBatchState.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 742 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L743)

### op744

**独立配对批量文案与截图** · CY-015 · 待验证 · api

[`cy.bookBatch.pairStudioBatch`](cy.md#fn23) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/batch/pair` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.creationBatchPair](routes.md#r263) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationPairing.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 743 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L744)

### op745

**分别保留手工选择的文案与截图配对** · CY-015 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationPairing.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 744 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L745)

### op746

**批量完成后自动转入工程** · CY-015 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationActions.ts) · [用例](../../apps/web/test/cy-015-book-studio-batch-browser.test.mts) · [旧表 745 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L746)

批量出片参数控制，不另发交接请求。

### op747

**按任务版本另存可编辑工程** · CY-016 · 待验证 · api

[`cy.editorDelivery.createEditorHandoff`](cy.md#fn110) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/handoffs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.createHandoff](routes.md#r391) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/cy-016-delivery-browser.test.mts) · [旧表 746 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L747)

### op748

**回读交接来源和去重记录** · CY-016 · 待验证 · api

[`cy.editorDelivery.fetchEditorHandoffs`](cy.md#fn113) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/handoffs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.listHandoffs](routes.md#r105) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/cy-016-delivery-browser.test.mts) · [旧表 747 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L748)

### op749

**重试单个失败的导出项** · CY-016 · 待验证 · api

[`cy.editorDelivery.retryEditorExportItem`](cy.md#fn114) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/exports/{exportId}/items/{itemId}/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.retryExportItem](routes.md#r390) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/ui-ux-cy-sound-pick.spec.mts) · [旧表 748 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L749)

### op750

**下载指定导出项并读取文件名** · CY-016 · 待验证 · api

[`cy.editorDelivery.downloadEditorExportItem`](cy.md#fn111) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/editor/exports/{exportId}/items/{itemId}/download` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[EditorDeliveryController.downloadExportItem](routes.md#r104) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/cy-016-delivery-browser.test.mts) · [旧表 749 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L750)

### op751

**预览失效后回读同版成片** · CY-016 · 待验证 · api

[`cy.bookDownload.readExport`](cy.md#fn41) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.openBook](routes.md#r31) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/cy-book-card-state.test.mts) · [旧表 750 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L751)

播放器授权失效后重取同一版本，拒绝时不展示旧视频，重试成功后保留未保存文案和原成片摘要。

### op752

**下载前核对书籍、草稿、修订与产物版本** · CY-016 · 待验证 · api

[`cy.bookDownload.downloadExport`](cy.md#fn40) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BookController.openBook](routes.md#r31) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/cy-016-attachments.spec.mts) · [旧表 751 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L752)

### op753

**下载并校验图书MP4** · CY-016 · 待验证 · api

[`cy.bookDownload.downloadExport`](cy.md#fn40) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/cy-016-film-download.spec.mts) · [旧表 752 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L753)

### op754

**下载并校验图书SRT** · CY-016 · 待验证 · api

[`cy.bookDownload.downloadExport`](cy.md#fn40) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/cy-016-attachments.spec.mts) · [旧表 753 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L754)

### op755

**下载并校验图书工程ZIP** · CY-016 · 待验证 · api

[`cy.bookDownload.downloadExport`](cy.md#fn40) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/cy-016-attachments.spec.mts) · [旧表 754 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L755)

### op756

**保存文件前核对账号归属** · CY-016 · 待验证 · api

[`cy.bookDownload.downloadExport`](cy.md#fn40) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/cy-016-attachments.spec.mts) · [旧表 755 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L756)

### op757

**下载去除路径信息的工程修订JSON** · CY-001 / CY-016 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/EditorExportPanel.tsx) · [用例](../../apps/web/test/editor-copy.spec.mts) · [旧表 756 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L757)

本地下载三版 JSON 并核对各版字幕、替换记录和敏感字段，不走工程包下载。

### op758

**下载过程中取消时停止图书回读和文件获取** · CY-016 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/books/StudioFilmPlayback.tsx) · [用例](../../apps/web/test/studio-creation-model.test.mts) · [旧表 757 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L758)

### op759

**打包工程ZIP** · CY-016 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/editor/use-editor-delivery.ts) · [用例](../../apps/web/test/cy-016-delivery-browser.test.mts) · [旧表 758 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L759)

由工程导出任务生成。

## Signatures

### fn1

[`cy.animation.AnimationApiError`](../../apps/web/lib/animation-client.ts)

```ts
typeof AnimationApiError
```

### fn2

[`cy.animation.animationBasePath`](../../apps/web/lib/animation-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn3

[`cy.animation.animationErrorText`](../../apps/web/lib/animation-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn4

[`cy.animation.animationTemplatesBasePath`](../../apps/web/lib/animation-client.ts)

```ts
(workspaceId: string) => string
```

### fn5

[`cy.animation.createAnimationSnapshot`](../../apps/web/lib/animation-client.ts)

```ts
(base: string, body: CreateSnapshotRequest) => Promise<AnimationSnapshotView>
```

### fn6

[`cy.animation.createCardTemplate`](../../apps/web/lib/animation-client.ts)

```ts
(ws: string, r: Pick<BundleResource, "key" | "version">, title: string) => Promise<{ templateId: string; version: number; }>
```

### fn7

[`cy.animation.fetchAnimationConsistency`](../../apps/web/lib/animation-client.ts)

```ts
(base: string, snapshotId: string) => Promise<AnimationConsistency>
```

### fn8

[`cy.animation.fetchAnimationRecipes`](../../apps/web/lib/animation-client.ts)

```ts
(base: string) => Promise<AnimationRecipeView[]>
```

### fn9

[`cy.animation.fetchAnimationSnapshotDetail`](../../apps/web/lib/animation-client.ts)

```ts
(base: string, snapshotId: string) => Promise<AnimationSnapshotDetail>
```

### fn10

[`cy.animation.fetchAnimationSnapshots`](../../apps/web/lib/animation-client.ts)

```ts
(base: string) => Promise<AnimationSnapshotView[]>
```

### fn11

[`cy.animation.fetchAnimationTemplates`](../../apps/web/lib/animation-client.ts)

```ts
(templatesBase: string, kind?: string) => Promise<AnimationTemplateSummary[]>
```

### fn12

[`cy.animation.renderAnimationSnapshot`](../../apps/web/lib/animation-client.ts)

```ts
(base: string, snapshotId: string, mode: "final" | "preview") => Promise<AnimationRenderView>
```

### fn13

[`cy.animation.verifyAnimationRenderResult`](../../apps/web/lib/animation-client.ts)

```ts
(base: string, renderId: string) => Promise<AnimationVerification>
```

### fn14

[`cy.animationSpoken.confirmSpoken`](../../apps/web/lib/animation-spoken.ts)

```ts
(project: SpokenProject, source: SpokenSource, analysis: EditorPauseTrimAnalysisView, ids: string[]) => Promise<{ video: ScriptPairingVideoView; draftRevision: number; active: EditorRevisionDetail; }>
```

### fn15

[`cy.animationSpoken.prepareSpoken`](../../apps/web/lib/animation-spoken.ts)

```ts
(project: SpokenProject, source: SpokenSource, trim: boolean) => Promise<SpokenReview>
```

### fn16

[`cy.animationSpoken.spokenProject`](../../apps/web/lib/animation-spoken.ts)

```ts
({ workspaceId, projectId }: SpokenProject) => Promise<{ hint: string; sources?: never; } | { hint?: never; sources: SpokenSource[]; }>
```

### fn17

[`cy.bookBatch.batchLimitLabel`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(summary: CreationBatchSummary) => string
```

### fn18

[`cy.bookBatch.batchStudioCreation`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string, body: unknown) => Promise<CreationBatchResult>
```

### fn19

[`cy.bookBatch.cancelStudioCreationBatchPending`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string, batchId: string) => Promise<{ batch: CreationBatch; cancelled: number; }>
```

### fn20

[`cy.bookBatch.getStudioCreationBatch`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string, batchId: string) => Promise<CreationBatch>
```

### fn21

[`cy.bookBatch.getStudioCreationBatchStatus`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string) => Promise<CreationBatchStatus>
```

### fn22

[`cy.bookBatch.listStudioCreationBatches`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string) => Promise<CreationBatch[]>
```

### fn23

[`cy.bookBatch.pairStudioBatch`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string, body: unknown) => Promise<CreationPairingResult>
```

### fn24

[`cy.bookBatch.retryStudioCreationBatch`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string, batchId: string, body: unknown) => Promise<CreationBatchResult>
```

### fn25

[`cy.bookBatch.stopStudioCreationRun`](../../apps/web/lib/book-studio-creation-batch-client.ts)

```ts
(base: string, bookId: string, runId: string) => Promise<{ runId: string; requested: boolean; }>
```

### fn26

[`cy.bookCreation.BookCreationApiError`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
typeof BookCreationApiError
```

### fn27

[`cy.bookCreation.bookPath`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string, suffix?: string) => string
```

### fn28

[`cy.bookCreation.confirmStudioCreation`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string, runId: string, body: unknown) => Promise<{ book: StudioBookDetail; creation: CreationRun; }>
```

### fn29

[`cy.bookCreation.createStudioCreation`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string, draftId: string, body: Record<string, unknown>) => Promise<{ book: StudioBookDetail; creation: CreationRun; }>
```

### fn30

[`cy.bookCreation.getStudioCreationCatalog`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string) => Promise<CreationCatalog>
```

### fn31

[`cy.bookCreation.invalidResponse`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(fallback: string) => BookCreationApiError
```

### fn32

[`cy.bookCreation.jsonInit`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(method: string, body: unknown) => RequestInit
```

### fn33

[`cy.bookCreation.parseBook`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(payload: JsonRecord, fallback: string) => StudioBookDetail
```

### fn34

[`cy.bookCreation.parseRuns`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(value: unknown, fallback: string) => CreationRun[]
```

### fn35

[`cy.bookCreation.planStudioCreation`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string, draftId: string, body: Record<string, unknown>) => Promise<CreationPlan>
```

### fn36

[`cy.bookCreation.recordOf`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(value: unknown) => JsonRecord | undefined
```

### fn37

[`cy.bookCreation.refreshStudioSoundCatalog`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string) => Promise<CreationSoundCatalogStatus>
```

### fn38

[`cy.bookCreation.removeStudioRun`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(base: string, bookId: string, run: CreationRun) => Promise<void>
```

### fn39

[`cy.bookCreation.requestCreation`](../../apps/web/lib/book-studio-creation-client.ts)

```ts
(path: string, init: RequestInit | undefined, fallback: string) => Promise<JsonRecord>
```

### fn40

[`cy.bookDownload.downloadExport`](../../apps/web/lib/book-studio-download.ts)

```ts
(scope: FilmScope, entry: StudioExport, kind: DownloadKind, account: string, signal: AbortSignal) => Promise<void>
```

### fn41

[`cy.bookDownload.readExport`](../../apps/web/lib/book-studio-download.ts)

```ts
({ base, bookId, draftId }: FilmScope, entry: StudioExport, signal?: AbortSignal | undefined) => Promise<StudioExport | undefined>
```

### fn42

[`cy.bookPages.loadSourcePageImage`](../../apps/web/lib/book-page-client.ts)

```ts
(base: string, bookId: string, pageNumber: number, signal: AbortSignal) => Promise<ImageLoadResult>
```

### fn43

[`cy.bookStudio.approveStudioDraft`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string, revision: number, option: number) => Promise<StudioBookDetail>
```

### fn44

[`cy.bookStudio.bookStudioBasePath`](../../apps/web/lib/book-studio-client.ts)

```ts
(workspaceId: string) => string
```

### fn45

[`cy.bookStudio.configureStudioBook`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, book: Pick<StudioBookDetail, "id" | "version">, changes: StudioBookSettings) => Promise<StudioBookDetail>
```

### fn46

[`cy.bookStudio.finalizeStudioDraft`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string) => Promise<StudioBookDetail>
```

### fn47

[`cy.bookStudio.generateStudioIdeas`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, body: { mode: "local"; } | { mode: "ai"; researchRun?: string; profileKey?: string; profileFallback?: true; idempotencyKey?: string; }) => Promise<StudioBookDetail>
```

### fn48

[`cy.bookStudio.generateStudioLayouts`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string) => Promise<StudioBookDetail>
```

### fn49

[`cy.bookStudio.importStudioPdf`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bytes: ArrayBuffer | Blob, fileName: string) => Promise<StudioBookDetail>
```

### fn50

[`cy.bookStudio.listStudioBooks`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string) => Promise<StudioBookSummary[]>
```

### fn51

[`cy.bookStudio.lockStudioDraft`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string) => Promise<StudioBookDetail>
```

### fn52

[`cy.bookStudio.oneClickStudioDraft`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string) => Promise<StudioBookDetail>
```

### fn53

[`cy.bookStudio.openStudioBook`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, signal?: AbortSignal | undefined) => Promise<StudioBookDetail>
```

### fn54

[`cy.bookStudio.registerStudioReference`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, body: StudioReferenceInput) => Promise<StudioBookDetail>
```

### fn55

[`cy.bookStudio.selectStudioIdea`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, ideaId: string) => Promise<StudioBookDetail>
```

### fn56

[`cy.bookStudio.updateStudioDraft`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string, body: Record<string, unknown>) => Promise<StudioBookDetail>
```

### fn57

[`cy.bookStudio.uploadStudioAudio`](../../apps/web/lib/book-studio-client.ts)

```ts
(base: string, bookId: string, draftId: string, input: { revision: number; bytes: ArrayBuffer | Blob; fileName: string; contentType: string; }) => Promise<StudioBookDetail>
```

### fn58

[`cy.cyAssets.galleryBasePath`](../../apps/web/lib/gallery-model.ts)

```ts
(workspaceId: string) => string
```

### fn59

[`cy.cyAssets.galleryProjectBasePath`](../../apps/web/lib/gallery-model.ts)

```ts
(base: string, projectId: string) => string
```

### fn60

[`cy.cyAssets.projectMedia`](../../apps/web/lib/cy-assets.ts)

```ts
(workspaceId: string, projectId: string, item: BundleResource, blob: Blob, category: "audio" | "image" | "video") => Promise<{ assetId: string; versionId: string; fileName: string; }>
```

### fn61

[`cy.cyAssets.readMedia`](../../apps/web/lib/cy-assets.ts)

```ts
(workspaceId: string, item: BundleResource, key: string) => Promise<Blob>
```

### fn62

[`cy.cyAssets.saveStyle`](../../apps/web/lib/cy-assets.ts)

```ts
(workspaceId: string, item: BundleResource) => Promise<GalleryTemplateView>
```

### fn63

[`cy.cyAttempt.currentCyActor`](../../apps/web/lib/cy-attempt.ts)

```ts
() => Promise<string>
```

### fn64

[`cy.cyAttempt.cyAttempt`](../../apps/web/lib/cy-attempt.ts)

```ts
(action: "cy005" | "cy007", identity: readonly unknown[]) => Promise<{ key: string; retry: boolean; clear(): void; }>
```

### fn65

[`cy.cyAttempt.studioIdeaActor`](../../apps/web/lib/cy-attempt.ts)

```ts
() => Promise<string>
```

### fn66

[`cy.editApproval.EditApprovalApiError`](../../apps/web/lib/edit-approval-client.ts)

```ts
typeof EditApprovalApiError
```

### fn67

[`cy.editApproval.approveEditSample`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, version: number) => Promise<EditApprovalDetail>
```

### fn68

[`cy.editApproval.approveEditScreenshots`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, input: ApproveScreenshotsInput) => Promise<EditApprovalDetail>
```

### fn69

[`cy.editApproval.createEditApprovalFlow`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, input: CreateEditFlowInput) => Promise<EditApprovalDetail>
```

### fn70

[`cy.editApproval.editApprovalBasePath`](../../apps/web/lib/edit-approval-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn71

[`cy.editApproval.editApprovalErrorText`](../../apps/web/lib/edit-approval-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn72

[`cy.editApproval.fetchEditApprovalDetail`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string) => Promise<EditApprovalDetail>
```

### fn73

[`cy.editApproval.fetchEditApprovalFlows`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string) => Promise<EditApprovalSummary[]>
```

### fn74

[`cy.editApproval.fetchEditApprovalOptions`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string) => Promise<EditApprovalOptions>
```

### fn75

[`cy.editApproval.pauseEditApproval`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, input: PauseEditApprovalInput) => Promise<EditApprovalDetail>
```

### fn76

[`cy.editApproval.rechooseEditCandidates`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, version: number) => Promise<EditApprovalDetail>
```

### fn77

[`cy.editApproval.rejectEditStage`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, input: RejectEditStageInput) => Promise<EditApprovalDetail>
```

### fn78

[`cy.editApproval.removeEditTask`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, flow: EditApprovalSummary) => Promise<void>
```

### fn79

[`cy.editApproval.resumeEditApproval`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, input: ResumeEditApprovalInput) => Promise<ResumeEditApprovalOutcome & { resume: EditResumeSummary; }>
```

### fn80

[`cy.editApproval.reviseEditFlow`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, input: ReviseEditFlowInput) => Promise<EditApprovalDetail>
```

### fn81

[`cy.editApproval.revokeEditApproval`](../../apps/web/lib/edit-approval-client.ts)

```ts
(base: string, editId: string, input: RevokeEditApprovalInput) => Promise<EditApprovalDetail>
```

### fn82

[`cy.editApprovalOriginal.fetchEditApprovalOriginalPreview`](../../apps/web/lib/edit-approval-original-client.ts)

```ts
(base: string, choice: EditOriginalChoice) => Promise<{ url: string; expiresAt: string; }>
```

### fn83

[`cy.editApprovalOriginal.fetchEditApprovalOriginals`](../../apps/web/lib/edit-approval-original-client.ts)

```ts
(base: string, projectId: string) => Promise<EditOriginalChoice[]>
```

### fn84

[`cy.editApprovalOriginal.fetchProposalReferenceAsset`](../../apps/web/lib/edit-approval-original-client.ts)

```ts
(workspaceId: string, projectId: string, proposalId: string) => Promise<string | null>
```

### fn85

[`cy.editApprovalOriginal.originalRangeError`](../../apps/web/lib/edit-approval-original-client.ts)

```ts
(duration: number, range: EditReferenceInterval | null) => string | null
```

### fn86

[`cy.editRevision.EditRevisionApiError`](../../apps/web/lib/edit-revision-client.ts)

```ts
typeof EditRevisionApiError
```

### fn87

[`cy.editRevision.applyRevisionPatch`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, patchId: string, input: { expectedRevision: number; expectedFlowVersion: number; note?: string; }) => Promise<RevisionWorkspaceData>
```

### fn88

[`cy.editRevision.chooseDisplayFrame`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, expectedFlowVersion: number, slot: string, setFrame: number | null) => Promise<void>
```

### fn89

[`cy.editRevision.createRevisionAnnotation`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, input: CreateAnnotationRequest) => Promise<RevisionWorkspaceData>
```

### fn90

[`cy.editRevision.editRevisionBasePath`](../../apps/web/lib/edit-revision-client.ts)

```ts
(workspaceId: string, projectId: string, editId: string) => string
```

### fn91

[`cy.editRevision.fetchRevisionWorkspace`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string) => Promise<RevisionWorkspaceData>
```

### fn92

[`cy.editRevision.generateRevisionPatch`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, input: GeneratePatchRequest) => Promise<RevisionWorkspaceData>
```

### fn93

[`cy.editRevision.prepareLayout`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, expectedFlowVersion: number, slot: string) => Promise<{ preview: LayoutPreview; previewUrl: string; }>
```

### fn94

[`cy.editRevision.rejectRevisionPatch`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, patchId: string, reason: string) => Promise<RevisionWorkspaceData>
```

### fn95

[`cy.editRevision.removeRevisionAttachment`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, annotationId: string, attachmentId: string) => Promise<RevisionWorkspaceData>
```

### fn96

[`cy.editRevision.revisionErrorText`](../../apps/web/lib/edit-revision-client.ts)

```ts
(error: unknown, fallback: string) => string
```

### fn97

[`cy.editRevision.undoRevision`](../../apps/web/lib/edit-revision-client.ts)

```ts
(base: string, input: { expectedRevision: number; expectedFlowVersion: number; reason: string; }) => Promise<RevisionWorkspaceData>
```

### fn98

[`cy.editRevision.uploadProjectImage`](../../apps/web/lib/edit-revision-client.ts)

```ts
(workspaceId: string, projectId: string, input: { bytes: UploadSource; fileName: string; contentType: string; name: string; }) => Promise<UploadedProjectImage>
```

### fn99

[`cy.editRevisionRetry.submitRevisionDraft`](../../apps/web/lib/edit-revision-retry.ts)

```ts
(actor: string, base: string, request: Draft, workspace: RevisionWorkspaceData) => Promise<RevisionWorkspaceData | { workspace: RevisionWorkspaceData; notice: string; }>
```

### fn100

[`cy.editor.EditorApiError`](../../apps/web/lib/asset-read-url.ts)

```ts
typeof EditorApiError
```

### fn101

[`cy.editor.createEditorPauseTrimAnalysis`](../../apps/web/lib/editor-client.ts)

```ts
(base: string, redoOf?: string | undefined) => Promise<EditorPauseTrimAnalysisView>
```

### fn102

[`cy.editor.editorBasePath`](../../apps/web/lib/editor-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn103

[`cy.editor.fetchEditorPauseTrimAnalysis`](../../apps/web/lib/editor-client.ts)

```ts
(base: string, analysisId: string) => Promise<EditorPauseTrimAnalysisView>
```

### fn104

[`cy.editor.fetchEditorRevision`](../../apps/web/lib/editor-client.ts)

```ts
(base: string, revision: number) => Promise<EditorRevisionDetail>
```

### fn105

[`cy.editor.fetchEditorState`](../../apps/web/lib/editor-client.ts)

```ts
(base: string) => Promise<EditorState>
```

### fn106

[`cy.editor.initializeEditor`](../../apps/web/lib/editor-client.ts)

```ts
(base: string, form: InitEditorForm, source: { id: string; versionId: string; }, projectVersion?: number | undefined) => Promise<EditorState>
```

### fn107

[`cy.editor.requestEditorAssetReadUrl`](../../apps/web/lib/asset-read-url.ts)

```ts
(assetsBase: string, assetId: string, versionId: string) => Promise<string>
```

### fn108

[`cy.editor.saveEditorDraft`](../../apps/web/lib/editor-client.ts)

```ts
(base: string, body: { expectedRevision: number; replacements: { sourceIn?: number; sourceFrames?: number; endMode?: EditorEndMode; nodeId?: string; instance?: string; fromFrame: number; toFrame: number; assetId: string; versionId: string; x?: number; y?: number; }[]; subtitles: { id?: string; fromFrame: number; toFrame: number; text: string; }[]; pauseTrim?: EditorPauseTrimRequest; }, projectVersion?: number | undefined) => Promise<EditorState>
```

### fn109

[`cy.editorDelivery.createEditorExport`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(base: string, revision?: number | undefined, resolution?: ExportResolution | undefined, requestId?: string | undefined) => Promise<DeliveryExport>
```

### fn110

[`cy.editorDelivery.createEditorHandoff`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(base: string, payload: HandoffPayload) => Promise<HandoffResult>
```

### fn111

[`cy.editorDelivery.downloadEditorExportItem`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(base: string, exportId: string, itemId: string, fallbackName?: string) => Promise<DownloadedExport>
```

### fn112

[`cy.editorDelivery.fetchEditorExports`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(base: string) => Promise<DeliveryExport[]>
```

### fn113

[`cy.editorDelivery.fetchEditorHandoffs`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(base: string) => Promise<HandoffView[]>
```

### fn114

[`cy.editorDelivery.retryEditorExportItem`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(base: string, exportId: string, itemId: string) => Promise<{ item: DeliveryExportItem; export: DeliveryExport; }>
```

### fn115

[`cy.editorDelivery.triggerDeliveryDownload`](../../apps/web/lib/editor-delivery-client.ts)

```ts
(blob: Blob, fileName: string) => void
```

### fn116

[`cy.frameJobs.FrameStreamError`](../../apps/web/lib/frame-jobs-client.ts)

```ts
typeof FrameStreamError
```

### fn117

[`cy.frameJobs.consumeFrameStream`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(input: { base: string; jobId: string; after: number; signal: AbortSignal; onOpen?: () => void; onFrame: (frame: SseFrame) => void; }) => Promise<"ended" | "stopped">
```

### fn118

[`cy.frameJobs.createFrameJobRequest`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(base: string, body: unknown) => Promise<FrameClientResult<{ job: FrameJobView; replayed: boolean; }>>
```

### fn119

[`cy.frameJobs.frameJobsBasePath`](../../apps/web/lib/frame-jobs-model.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn120

[`cy.frameJobs.getFrameJobRequest`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(base: string, jobId: string) => Promise<FrameClientResult<{ job: FrameJobView; }>>
```

### fn121

[`cy.frameJobs.listFrameEventsRequest`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(base: string, jobId: string, after?: number) => Promise<FrameClientResult<{ events: FrameJobEvent[]; nextAfter: number; }>>
```

### fn122

[`cy.frameJobs.listFrameJobsRequest`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(base: string) => Promise<FrameClientResult<FrameJobView[]>>
```

### fn123

[`cy.frameJobs.parseEventFrameData`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(frame: SseFrame) => FrameJobEvent | undefined
```

### fn124

[`cy.frameJobs.reconcileFrameJobRequest`](../../apps/web/lib/frame-jobs-client.ts)

```ts
(base: string, jobId: string) => Promise<FrameClientResult<{ job: FrameJobView; }>>
```

### fn125

[`cy.frameStudio.cancelStudioJob`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string) => Promise<StudioResult<{ job: StudioJobView; }>>
```

### fn126

[`cy.frameStudio.completeStudioUpload`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, uploadId: string, body: { sha256: string; name: string; category: "video"; purpose: "source"; assetId?: string; }) => Promise<StudioResult<{ asset: StudioAsset; version: StudioAssetVersion; }>>
```

### fn127

[`cy.frameStudio.createStudioJob`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, body: unknown) => Promise<StudioResult<{ job: StudioJobView; replayed: boolean; }>>
```

### fn128

[`cy.frameStudio.createStudioUpload`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, input: { fileName: string; contentType: string; byteSize: number; }) => Promise<StudioResult<{ upload: StudioUpload; }>>
```

### fn129

[`cy.frameStudio.evaluateSourceReadiness`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, body: unknown) => Promise<StudioResult<StudioReadinessResponse>>
```

### fn130

[`cy.frameStudio.fetchStudioPreview`](../../apps/web/lib/frame-studio-api.ts)

```ts
(url: string, range?: string | undefined) => Promise<StudioPreviewFetch>
```

### fn131

[`cy.frameStudio.getStudioJob`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string) => Promise<StudioResult<{ job: StudioJobView; }>>
```

### fn132

[`cy.frameStudio.getStudioUpload`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, uploadId: string, renewDirect?: boolean) => Promise<StudioResult<{ upload: StudioUpload; }>>
```

### fn133

[`cy.frameStudio.issueStudioPreviewLink`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string, mode: "issue" | "refresh") => Promise<StudioPreviewLinkResult>
```

### fn134

[`cy.frameStudio.listStudioAssets`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string) => Promise<StudioResult<StudioAsset[]>>
```

### fn135

[`cy.frameStudio.listStudioEvents`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string) => Promise<StudioResult<StudioJobEvent[]>>
```

### fn136

[`cy.frameStudio.listStudioJobs`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string) => Promise<StudioResult<StudioJobView[]>>
```

### fn137

[`cy.frameStudio.parseCompletedUpload`](../../apps/web/lib/frame-studio-asset-parsers.ts)

```ts
(payload: unknown) => { asset: StudioAsset; version: StudioAssetVersion; } | undefined
```

### fn138

[`cy.frameStudio.parsePreviewLink`](../../apps/web/lib/frame-studio-preview-parsers.ts)

```ts
(payload: unknown) => StudioPreviewLink | undefined
```

### fn139

[`cy.frameStudio.parseStudioAssets`](../../apps/web/lib/frame-studio-asset-parsers.ts)

```ts
(payload: unknown) => StudioAsset[] | undefined
```

### fn140

[`cy.frameStudio.parseStudioEvents`](../../apps/web/lib/frame-studio-preview-parsers.ts)

```ts
(payload: unknown) => StudioJobEvent[] | undefined
```

### fn141

[`cy.frameStudio.parseStudioJob`](../../apps/web/lib/frame-studio-job-parser.ts)

```ts
(payload: unknown) => { job: StudioJobView; replayed: boolean; } | undefined
```

### fn142

[`cy.frameStudio.parseStudioReadiness`](../../apps/web/lib/frame-studio-readiness-parsers.ts)

```ts
(payload: unknown) => StudioReadinessResponse | undefined
```

### fn143

[`cy.frameStudio.parseStudioUpload`](../../apps/web/lib/frame-studio-asset-parsers.ts)

```ts
(payload: unknown) => StudioUpload | undefined
```

### fn144

[`cy.frameStudio.reconcileStudioJob`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string) => Promise<StudioResult<{ job: StudioJobView; }>>
```

### fn145

[`cy.frameStudio.renewStudioJobAuthorization`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string, authorizationExpiresAt: string) => Promise<StudioResult<{ job: StudioJobView; }>>
```

### fn146

[`cy.frameStudio.retryStudioJob`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string, body: { readonly intentKey: string; readonly authorizationExpiresAt: string; }) => Promise<StudioResult<{ job: StudioJobView; replayed: boolean; }>>
```

### fn147

[`cy.frameStudio.revokeStudioPreviewLink`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string) => Promise<StudioResult<{ revokedAt: string; }>>
```

### fn148

[`cy.frameStudio.studioPreviewUrl`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, jobId: string, token: string) => string
```

### fn149

[`cy.frameStudio.studioSourceVideoUrl`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, versionId: string) => string
```

### fn150

[`cy.frameStudio.uploadStudioPart`](../../apps/web/lib/frame-studio-api.ts)

```ts
(base: string, { uploadId, contentType, direct }: Pick<StudioUpload, "contentType" | "direct" | "uploadId">, partNumber: number, bytes: ArrayBuffer | Blob) => Promise<StudioResult<{ partNumber: number; }>>
```

### fn151

[`cy.gallery.changeHistoryClip`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string, clipId: string, action: "delete" | "restore") => Promise<GalleryResult<GalleryClipView>>
```

### fn152

[`cy.gallery.createGalleryTask`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string, input: GalleryTaskPayload) => Promise<GalleryResult<GalleryTaskView>>
```

### fn153

[`cy.gallery.createGalleryTemplate`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, input: { name: string; entryId: string; } | { bundleId: string; }) => Promise<GalleryResult<GalleryTemplateView>>
```

### fn154

[`cy.gallery.listGalleryEntries`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, query?: EntryQuery) => Promise<GalleryResult<GalleryEntryView[]>>
```

### fn155

[`cy.gallery.listGalleryTasks`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string) => Promise<GalleryResult<GalleryTaskSummaryView[]>>
```

### fn156

[`cy.gallery.listGalleryTemplates`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, includeRetired?: boolean) => Promise<GalleryResult<GalleryTemplateView[]>>
```

### fn157

[`cy.gallery.listHistoryClips`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string) => Promise<GalleryResult<GalleryClipView[]>>
```

### fn158

[`cy.gallery.readGalleryTask`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string, taskId: string) => Promise<GalleryResult<GalleryTaskView>>
```

### fn159

[`cy.gallery.retireGalleryTemplate`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, templateId: string, expectedVersion: number) => Promise<GalleryResult<GalleryTemplateView>>
```

### fn160

[`cy.gallery.updateGalleryTemplate`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, templateId: string, input: { expectedVersion: number; entryId: string; }) => Promise<GalleryResult<GalleryTemplateView>>
```

### fn161

[`cy.libraryVideo.readVideoPrefix`](../../apps/web/lib/library-video.ts)

```ts
({ base, version: v, deny }: Source, signal: AbortSignal) => Promise<Blob | undefined>
```

### fn162

[`cy.manuscript.ManuscriptApiError`](../../apps/web/lib/manuscript-client.ts)

```ts
typeof ManuscriptApiError
```

### fn163

[`cy.manuscript.fetchManuscriptRevision`](../../apps/web/lib/manuscript-client.ts)

```ts
(base: string, revision: number) => Promise<ManuscriptRevisionDetail>
```

### fn164

[`cy.manuscript.fetchManuscriptState`](../../apps/web/lib/manuscript-client.ts)

```ts
(base: string) => Promise<ManuscriptState>
```

### fn165

[`cy.manuscript.initializeManuscript`](../../apps/web/lib/manuscript-client.ts)

```ts
(base: string, body: ManuscriptSubmitBody) => Promise<ManuscriptState>
```

### fn166

[`cy.manuscript.manuscriptBasePath`](../../apps/web/lib/manuscript-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn167

[`cy.manuscript.requestManuscriptAnalysis`](../../apps/web/lib/manuscript-client.ts)

```ts
(base: string, body: ManuscriptAnalyzeBody) => Promise<ManuscriptAnalysis>
```

### fn168

[`cy.manuscript.saveManuscriptRevision`](../../apps/web/lib/manuscript-client.ts)

```ts
(base: string, body: ManuscriptSaveBody) => Promise<ManuscriptState>
```

### fn169

[`cy.projectHistory.addProjectHistoryReference`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string, holderId?: string | undefined) => Promise<ProjectHistoryReferenceOutcome>
```

### fn170

[`cy.projectHistory.closeProjectHistoryTask`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, task: ProjectHistoryTaskKey, signal: AbortSignal) => Promise<string>
```

### fn171

[`cy.projectHistory.createProjectHistoryAccess`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string, input?: ProjectHistoryAccessInput) => Promise<ProjectHistoryAccess>
```

### fn172

[`cy.projectHistory.deleteProjectHistoryTask`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, task: ProjectHistoryTaskKey, signal: AbortSignal) => Promise<string>
```

### fn173

[`cy.projectHistory.fetchProjectHistoryDetail`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string) => Promise<ProjectHistoryDetail>
```

### fn174

[`cy.projectHistory.fetchProjectHistoryFullText`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string, versionNo: number, signal: AbortSignal) => Promise<string>
```

### fn175

[`cy.projectHistory.fetchProjectHistoryList`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, query?: ProjectHistoryListQuery) => Promise<ProjectHistoryList>
```

### fn176

[`cy.projectHistory.fetchProjectHistoryTasks`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, signal: AbortSignal) => Promise<ProjectHistoryTask[]>
```

### fn177

[`cy.projectHistory.historyErrorText`](../../apps/web/lib/project-history-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn178

[`cy.projectHistory.projectHistoryBasePath`](../../apps/web/lib/project-history-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn179

[`cy.projectHistory.recycleProjectHistory`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string, confirmed: boolean) => Promise<ProjectHistoryRecycleOutcome>
```

### fn180

[`cy.projectHistory.releaseProjectHistoryReference`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string, referenceId: string) => Promise<ProjectHistoryReferenceOutcome>
```

### fn181

[`cy.projectHistory.reopenProjectHistoryTask`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, task: ProjectHistoryTaskKey, signal: AbortSignal) => Promise<string>
```

### fn182

[`cy.projectHistory.restoreProjectHistory`](../../apps/web/lib/project-history-client.ts)

```ts
(base: string, historyId: string) => Promise<ProjectHistoryRestoreOutcome>
```

### fn183

[`cy.referenceProposal.ReferenceProposalApiError`](../../apps/web/lib/reference-proposal-client.ts)

```ts
typeof ReferenceProposalApiError
```

### fn184

[`cy.referenceProposal.activateReferenceProposal`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, proposalId: string) => Promise<ReferenceProposal>
```

### fn185

[`cy.referenceProposal.analyzeReference`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, input: { sampling?: "proposal"; assetId: string; versionId: string; startSeconds: number; endSeconds: number; }) => Promise<ReferenceAnalysis>
```

### fn186

[`cy.referenceProposal.createReferenceLayoutProposal`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, input: { layoutKey: string; frame?: number; }) => Promise<ReferenceProposal>
```

### fn187

[`cy.referenceProposal.createReferenceProposal`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, analysisId: string, input: { profileKey: string; }) => Promise<ReferenceProposal>
```

### fn188

[`cy.referenceProposal.editReferenceProposal`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, proposalId: string, input: { expectedRevision: number; changes: Partial<ReferenceProposalContent>; }) => Promise<ReferenceProposal>
```

### fn189

[`cy.referenceProposal.fetchReferenceAnalysis`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, analysisId: string) => Promise<ReferenceAnalysis>
```

### fn190

[`cy.referenceProposal.fetchReferenceOverview`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string) => Promise<ReferenceOverview>
```

### fn191

[`cy.referenceProposal.referenceBasePath`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn192

[`cy.referenceProposal.referenceErrorText`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn193

[`cy.referenceProposal.referenceVideoAssetsPath`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn194

[`cy.referenceProposal.visionRequest`](../../apps/web/lib/reference-proposal-client.ts)

```ts
(base: string, suffix: string, body?: unknown) => Promise<JsonRecord>
```

### fn195

[`cy.scriptPairing.ScriptPairingApiError`](../../apps/web/lib/script-pairing-client.ts)

```ts
typeof ScriptPairingApiError
```

### fn196

[`cy.scriptPairing.addScriptPairingScript`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, input: { fileName: string; content: string; }) => Promise<ScriptPairingBoard>
```

### fn197

[`cy.scriptPairing.addScriptPairingVideo`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, input: { assetId: string; versionId: string; fileName: string; }) => Promise<ScriptPairingBoard>
```

### fn198

[`cy.scriptPairing.chooseScriptPairing`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, videoId: string, choice: { choice: "auto" | "none"; } | { choice: "script"; scriptId: string; }) => Promise<ScriptPairingBoard>
```

### fn199

[`cy.scriptPairing.fetchScriptPairingBoard`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string) => Promise<ScriptPairingBoard>
```

### fn200

[`cy.scriptPairing.refreshScriptPairingDraft`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, videoId: string) => Promise<ScriptPairingBoard>
```

### fn201

[`cy.scriptPairing.removeScriptPairingScript`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, scriptId: string) => Promise<ScriptPairingBoard>
```

### fn202

[`cy.scriptPairing.renameScriptPairingScript`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, scriptId: string, fileName: string) => Promise<ScriptPairingBoard>
```

### fn203

[`cy.scriptPairing.saveScriptPairingCorrections`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, videoId: string, sentences: ScriptDraftCorrectionSentence[]) => Promise<ScriptPairingBoard>
```

### fn204

[`cy.scriptPairing.saveScriptPairingManuscript`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, videoId: string, text: string) => Promise<ScriptPairingBoard>
```

### fn205

[`cy.scriptPairing.scriptPairingBasePath`](../../apps/web/lib/script-pairing-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn206

[`cy.scriptPairing.scriptPairingErrorText`](../../apps/web/lib/script-pairing-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn207

[`cy.scriptPairing.transcribeScriptPairingVideo`](../../apps/web/lib/script-pairing-client.ts)

```ts
(base: string, videoId: string, model: ScriptSpeechModel, pairedScriptId?: string | undefined) => Promise<ScriptPairingBoard>
```

### fn208

[`cy.scriptPairingUpload.scriptPairingAssetsBase`](../../apps/web/lib/script-pairing-upload.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn209

[`cy.scriptPairingUpload.uploadCyFile`](../../apps/web/lib/script-pairing-upload.ts)

```ts
(assetsBase: string, file: File, category: "audio" | "image" | "video") => Promise<UploadedVideoAsset>
```

### fn210

[`cy.scriptPairingUpload.uploadCyVideoFile`](../../apps/web/lib/script-pairing-upload.ts)

```ts
(assetsBase: string, file: File) => Promise<UploadedVideoAsset>
```

### fn211

[`cy.sound.compareSoundExports`](../../apps/web/lib/sound-client.ts)

```ts
(base: string, left: string, right: string) => Promise<SoundComparison>
```

### fn212

[`cy.sound.exportSoundRevision`](../../apps/web/lib/sound-client.ts)

```ts
(base: string, revision: number) => Promise<SoundExportRecord>
```

### fn213

[`cy.sound.fetchSoundState`](../../apps/web/lib/sound-client.ts)

```ts
(base: string) => Promise<SoundState>
```

### fn214

[`cy.sound.saveSoundRevision`](../../apps/web/lib/sound-client.ts)

```ts
(base: string, body: SoundSaveRequestBody) => Promise<SoundState>
```

### fn215

[`cy.sound.soundBasePath`](../../apps/web/lib/sound-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn216

[`cy.sound.soundErrorText`](../../apps/web/lib/sound-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn217

[`cy.sound.verifySoundExport`](../../apps/web/lib/sound-client.ts)

```ts
(base: string, exportId: string) => Promise<SoundVerification>
```
