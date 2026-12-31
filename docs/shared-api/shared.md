# shared 操作与签名

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

[源入口](../../apps/web/lib/business-api/shared.ts) · [登记清单](../../apps/web/lib/business-api/coverage/shared.json) · [客户端参数与返回](#signatures)

## SH-001

创作项目

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [在选稿、上传与下载前核对当前账号](#op999) | 待验证 | [`shared.workspace.readActor`](shared.md#fn799) |
| [按授权工作台创建项目](#op1002) | 待验证 | [`shared.workspace.createProject`](shared.md#fn797) |
| [建项前核对登录账号，换号拒绝重试](#op1003) | 待验证 | [`shared.projectIntent.createProjectIntent.submit`](shared.md#fn751) |
| [建项排他提交，回执丢失后手动同键重放](#op1004) | 待验证 | [`shared.projectIntent.createProjectIntent.submit`](shared.md#fn751) |
| [建项冲突或原项目删除时保留原键并提示核对](#op1005) | 待验证 | [`shared.projectIntent.createProjectIntent.submit`](shared.md#fn751) |
| [取消后同名另建清除原建项意图](#op1006) | 边界 | local |
| [访问守卫复核用户身份](#op1007) | 待验证 | [`shared.accessGuard.installAccessGuard`](shared.md#fn614) |
| [独立宿主读取前后核对账号并在换号时清空页面](#op1008) | 待验证 | [`shared.workspace.readSession`](shared.md#fn800) |
| [访问守卫复核项目范围和角色](#op1009) | 待验证 | [`shared.accessGuard.installAccessGuard`](shared.md#fn614) |
| [读取工作台项目集合快照并传递取消信号](#op1010) | 待验证 | [`shared.workspace.readWorkbenchDetail`](shared.md#fn801) |
| [独立宿主渲染前复核项目权限快照](#op1011) | 待验证 | [`shared.workspace.readWorkbenchDetail`](shared.md#fn801) |
| [宿主重绑或释放时中止旧读取并恢复原请求函数](#op1012) | 边界 | local |
| [读取项目成品封面及失效时间](#op1013) | 待验证 | [`shared.projectCover.requestCover`](shared.md#fn748) |
| [展示已授权项目的成品预览图](#op1014) | 边界 | local |
| [封面地址逐段转义并处理拒绝访问](#op1015) | 待验证 | [`shared.projectCover.requestCover`](shared.md#fn748) |
| [服务端读取授权项目列表与角色](#op1192) | 边界 | server |

## SH-002

素材中心

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [加载项目可预览素材](#op1065) | 待验证 | [`shared.preview.fetchPreviewAssets`](shared.md#fn742) |
| [准备预览代理和播放租约](#op1066) | 待验证 | [`shared.preview.ensurePreviewProxy`](shared.md#fn741) |
| [播放已就绪的短时授权代理视频](#op1067) | 待验证 | [`shared.preview.ensurePreviewProxy`](shared.md#fn741) |
| [只读查看原件时按工作台、素材和版本申请预览授权](#op1068) | 待验证 | [`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) |
| [只读预览原图，撤权重开不复用旧地址](#op1069) | 待验证 | [`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) |
| [只读预览原始音频](#op1070) | 待验证 | [`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) |
| [只读播放授权原片](#op1071) | 待验证 | [`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) |
| [映射预览时间到原始帧](#op1072) | 待验证 | [`shared.preview.mapPreviewTime`](shared.md#fn743) |
| [释放在用预览租约](#op1073) | 待验证 | [`shared.preview.releasePreviewLease`](shared.md#fn745) |
| [清理预览缓存并保留原件](#op1074) | 待验证 | [`shared.preview.cleanupPreviewProxy`](shared.md#fn740) |
| [读取图鉴条目供页面筛选](#op1099) | 待验证 | [`shared.gallery.listGalleryEntries`](shared.md#fn690) |
| [读取项目历史成片](#op1104) | 待验证 | [`shared.gallery.listHistoryClips`](shared.md#fn693) |
| [删除选中历史成片](#op1105) | 待验证 | [`shared.gallery.changeHistoryClip`](shared.md#fn687) |
| [恢复历史成片](#op1106) | 待验证 | [`shared.gallery.changeHistoryClip`](shared.md#fn687) |
| [根据本地文件构建摘要清单](#op1110) | 边界 | local |
| [读取项目素材库条目](#op1111) | 待验证 | [`shared.library.listLibraryItems`](shared.md#fn713) |
| [按本地摘要比对远端目录](#op1112) | 待验证 | [`shared.library.compareLibraryFiles`](shared.md#fn710) |
| [上传所选素材文件](#op1113) | 待验证 | [`shared.library.uploadLibraryFile`](shared.md#fn716) |
| [从项目素材库移除文件](#op1114) | 待验证 | [`shared.library.deleteLibraryItem`](shared.md#fn711) |
| [预留自动选镜素材](#op1115) | 待验证 | [`shared.library.prepareLibrarySelection`](shared.md#fn714) |
| [提交自动选镜预留](#op1116) | 待验证 | [`shared.library.transitionLibraryJob`](shared.md#fn715) |
| [取消自动选镜预留](#op1117) | 待验证 | [`shared.library.transitionLibraryJob`](shared.md#fn715) |
| [保存对标资料](#op1118) | 待验证 | [`shared.referenceEntry.saveReference`](shared.md#fn782) |
| [读取本人对标资料](#op1119) | 待验证 | [`shared.referenceEntry.readReference`](shared.md#fn779) |
| [提交或查回对标分析](#op1120) | 待验证 | [`shared.referenceAnalysis.analyzeReference`](shared.md#fn764) |
| [列出本人素材目录](#op1121) | 待验证 | [`shared.assetCatalog.list`](shared.md#fn627) |
| [查看本人素材版本](#op1122) | 待验证 | [`shared.assetCatalog.detail`](shared.md#fn625) |
| [保存固定版本到个人库](#op1123) | 待验证 | [`shared.assetCatalog.save`](shared.md#fn631) |
| [移除本人条目](#op1124) | 待验证 | [`shared.assetCatalog.remove`](shared.md#fn630) |
| [将指定版本选入目标项目](#op1125) | 待验证 | [`shared.assetCatalog.select`](shared.md#fn632) |
| [创建所选文件上传意图](#op1126) | 待验证 | [`shared.fileIntake.mountFileIntake`](shared.md#fn686) |
| [核对上传状态后重试](#op1127) | 待验证 | [`shared.fileIntake.mountFileIntake`](shared.md#fn686) |
| [签发分片上传授权](#op1128) | 待验证 | [`shared.fileIntake.mountFileIntake`](shared.md#fn686) |
| [确认文件上传完成](#op1129) | 待验证 | [`shared.fileIntake.mountFileIntake`](shared.md#fn686) |
| [公开本人指定版本](#op1130) | 待验证 | [`shared.assetCatalog.publish`](shared.md#fn628) |
| [撤回本人发布](#op1131) | 待验证 | [`shared.assetCatalog.withdraw`](shared.md#fn634) |
| [将公开版本加入个人库](#op1132) | 待验证 | [`shared.assetCatalog.collect`](shared.md#fn622) |
| [申请指定用途的短期读取授权](#op1133) | 待验证 | [`shared.assetCatalog.read`](shared.md#fn629) |
| [打开素材目录短期下载授权](#op1134) | 待验证 | [`shared.assetCatalog.read`](shared.md#fn629) |
| [读取本人素材与引用](#op1135) | 待验证 | [`shared.personalAssets.listPersonalAssets`](shared.md#fn733) |
| [导入个人素材包](#op1136) | 待验证 | [`shared.personalAssets.importPersonalAssets`](shared.md#fn732) |
| [创建个人文字素材](#op1137) | 待验证 | [`shared.personalAssets.createPersonalText`](shared.md#fn728) |
| [编辑个人素材信息](#op1138) | 待验证 | [`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) |
| [删除个人素材条目](#op1139) | 待验证 | [`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) |
| [同步选中条目](#op1140) | 待验证 | [`shared.personalAssets.syncPersonalEntries`](shared.md#fn736) |
| [核对个人素材同步回执](#op1141) | 待验证 | [`shared.personalAssets.reconcilePersonalAssets`](shared.md#fn735) |
| [添加个人素材引用](#op1142) | 待验证 | [`shared.personalAssets.addPersonalReference`](shared.md#fn727) |
| [移除指定素材引用](#op1143) | 待验证 | [`shared.personalAssets.deletePersonalReference`](shared.md#fn730) |
| [申请素材版本预览授权](#op1144) | 待验证 | [`shared.personalAssets.readPersonalGrant`](shared.md#fn734) |
| [导出个人素材包](#op1145) | 待验证 | [`shared.personalAssets.exportPersonalAssets`](shared.md#fn731) |
| [按条目批量加载预览并比对版本](#op1146) | 待验证 | [`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) |
| [个人视频授权预览](#op1147) | 待验证 | [`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) |
| [个人音频授权播放与版本隔离](#op1148) | 待验证 | [`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) |
| [个人图片授权预览](#op1149) | 待验证 | [`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) |
| [读取授权资料目录](#op1160) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取资料条目及版本](#op1161) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [复制资料为个人副本](#op1162) | 待验证 | [`shared.bundles.bundleClient.copy`](shared.md#fn658) |
| [复制预设到个人目录并核对原件仍只读](#op1163) | 待验证 | [`shared.bundles.bundleClient.copy`](shared.md#fn658) |
| [修改并保存个人副本](#op1164) | 待验证 | [`shared.bundles.bundleClient.save`](shared.md#fn662) |
| [按副本修订号改名，保留提示词和零值参数](#op1165) | 待验证 | [`shared.bundles.bundleClient.save`](shared.md#fn662) |
| [按资料键加载媒体](#op1166) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [浏览器按资料键预览图片、音频与视频](#op1167) | 边界 | local |
| [切换资料时更新浏览器媒体下载链接](#op1168) | 边界 | local |
| [代理授权上传分片](#op1174) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [申请直传分片目标](#op1175) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [直传分片并禁止覆盖](#op1176) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [确认分片并核对摘要](#op1177) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [联调读取样片列表](#op1178) | 待验证 | [`shared.integration.loadAssetPanel`](shared.md#fn705) |
| [联调读取首项版本详情](#op1179) | 待验证 | [`shared.integration.loadAssetPanel`](shared.md#fn705) |
| [将个人素材包写入浏览器下载](#op1230) | 边界 | local |

## SH-003

任务中心

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [查询项目风格任务](#op1107) | 待验证 | [`shared.gallery.listGalleryTasks`](shared.md#fn691) |
| [使用选定风格创建任务](#op1108) | 待验证 | [`shared.gallery.createGalleryTask`](shared.md#fn688) |
| [回读风格任务及来源快照](#op1109) | 待验证 | [`shared.gallery.readGalleryTask`](shared.md#fn694) |
| [联调按一次授权创建任务](#op1180) | 待验证 | [`shared.integration.createTask`](shared.md#fn704) |
| [同一任务手动重试复用意图，切换项目后丢弃](#op1181) | 边界 | local |
| [联调重查任务并对账](#op1182) | 待验证 | [`shared.integration.reconcileTask`](shared.md#fn708) |
| [跨工作台订阅任务事件与取消任务](#op1237) | 边界 | gap |

## SH-004

模型接入

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [按语音转写用途筛选授权模型](#op1036) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [读取工作台授权模型目录](#op1037) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [跨台读取模型能力和目录默认值](#op1038) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [提交一次模型调用](#op1039) | 待验证 | [`shared.models.submitModelInvocation`](shared.md#fn726) |
| [单次调用传递新提示词和参数，连点不重复写入偏好](#op1040) | 待验证 | [`shared.models.submitModelInvocation`](shared.md#fn726) |
| [查询模型调用结果与费用](#op1041) | 待验证 | [`shared.models.fetchModelInvocation`](shared.md#fn719) |
| [读取工作台模型默认配置](#op1042) | 待验证 | [`shared.models.fetchModelSelections`](shared.md#fn720) |
| [重开工作台回填已存偏好与零值](#op1043) | 待验证 | [`shared.models.fetchModelSelections`](shared.md#fn720) |
| [保存指定用途的默认模型和参数](#op1044) | 待验证 | [`shared.models.saveModelSelection`](shared.md#fn725) |
| [连点保存工作台参数只写入一次](#op1045) | 待验证 | [`shared.models.saveModelSelection`](shared.md#fn725) |
| [重置用途模型选择](#op1046) | 待验证 | [`shared.models.resetModelSelection`](shared.md#fn723) |
| [重置偏好并重开恢复目录默认值](#op1047) | 待验证 | [`shared.models.resetModelSelection`](shared.md#fn723) |
| [读取系统提示词](#op1048) | 待验证 | [`shared.models.fetchIcSystemPrompts`](shared.md#fn717) |
| [读取可编辑技能提示词](#op1049) | 待验证 | [`shared.models.fetchIcSystemPrompts`](shared.md#fn717) |
| [保存或清空系统提示词](#op1050) | 待验证 | [`shared.models.saveIcSystemPrompts`](shared.md#fn724) |
| [加载画布可选技能](#op1051) | 待验证 | [`shared.models.fetchSkillOptions`](shared.md#fn721) |
| [校验模型设置页身份及空间范围](#op1196) | 边界 | server |
| [校验工作台模型配置访问权](#op1197) | 边界 | server |
| [读取定价模型目录](#op1221) | 边界 | server |
| [读取模型历史估价](#op1222) | 边界 | server |
| [保存视频估价新版本](#op1223) | 边界 | server |
| [停用视频估价](#op1224) | 边界 | server |

## SH-005

创作工作流

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [加载工作流样例](#op1052) | 待验证 | [`shared.workflow.fetchWorkflowSample`](shared.md#fn791) |
| [工作流控制页加载样例定义](#op1053) | 待验证 | [`shared.workflow.fetchWorkflowSample`](shared.md#fn791) |
| [读取工作流运行历史](#op1054) | 待验证 | [`shared.workflow.fetchWorkflowRuns`](shared.md#fn790) |
| [创建工作流定义](#op1055) | 待验证 | [`shared.workflow.createWorkflow`](shared.md#fn787) |
| [启动样例运行](#op1056) | 待验证 | [`shared.workflow.createWorkflowRun`](shared.md#fn788) |
| [运行已发布工作流](#op1057) | 待验证 | [`shared.workflow.createWorkflowRun`](shared.md#fn788) |
| [推进可执行步骤](#op1058) | 待验证 | [`shared.workflow.advanceWorkflowRun`](shared.md#fn786) |
| [从失败步骤恢复运行](#op1059) | 待验证 | [`shared.workflow.resumeWorkflowRun`](shared.md#fn795) |
| [提交审批或退回决定](#op1060) | 待验证 | [`shared.workflow.decideWorkflowStep`](shared.md#fn789) |
| [查询已发布定义](#op1061) | 待验证 | [`shared.workflow.listPublished`](shared.md#fn792) |
| [读取已发布定义版本](#op1062) | 待验证 | [`shared.workflow.readPublished`](shared.md#fn794) |
| [首次发布工作流定义](#op1063) | 待验证 | [`shared.workflow.publishDefinition`](shared.md#fn793) |
| [发布已有定义的新版本](#op1064) | 待验证 | [`shared.workflow.publishDefinition`](shared.md#fn793) |

## SH-006

模板与版本

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [查询已发布定义](#op1061) | 待验证 | [`shared.workflow.listPublished`](shared.md#fn792) |
| [读取已发布定义版本](#op1062) | 待验证 | [`shared.workflow.readPublished`](shared.md#fn794) |
| [首次发布工作流定义](#op1063) | 待验证 | [`shared.workflow.publishDefinition`](shared.md#fn793) |
| [发布已有定义的新版本](#op1064) | 待验证 | [`shared.workflow.publishDefinition`](shared.md#fn793) |
| [列出项目草稿](#op1075) | 待验证 | [`shared.draft.listDrafts`](shared.md#fn678) |
| [选择草稿可引用素材](#op1076) | 待验证 | [`shared.draft.listDraftAssets`](shared.md#fn677) |
| [读取草稿及版本历史](#op1077) | 待验证 | [`shared.draft.readDraft`](shared.md#fn680) |
| [保存新草稿](#op1078) | 待验证 | [`shared.draft.createDraft`](shared.md#fn676) |
| [保存草稿新版本](#op1079) | 待验证 | [`shared.draft.saveDraftVersion`](shared.md#fn685) |
| [恢复连接后补登引用](#op1080) | 待验证 | [`shared.draft.reconcileDraft`](shared.md#fn682) |
| [重新授权过期草稿](#op1081) | 待验证 | [`shared.draft.reauthorizeDraft`](shared.md#fn681) |
| [发布草稿](#op1082) | 待验证 | [`shared.draft.publishDraft`](shared.md#fn679) |
| [提交草稿渲染](#op1083) | 待验证 | [`shared.draft.requestDraftRender`](shared.md#fn684) |
| [申请草稿引用播放授权](#op1084) | 待验证 | [`shared.draft.requestDraftGrant`](shared.md#fn683) |
| [申请草稿引用下载授权](#op1085) | 待验证 | [`shared.draft.requestDraftGrant`](shared.md#fn683) |
| [查询风格模板](#op1100) | 待验证 | [`shared.gallery.listGalleryTemplates`](shared.md#fn692) |
| [创建工作台风格模板](#op1101) | 待验证 | [`shared.gallery.createGalleryTemplate`](shared.md#fn689) |
| [按版本更新风格模板](#op1102) | 待验证 | [`shared.gallery.updateGalleryTemplate`](shared.md#fn696) |
| [停用风格模板](#op1103) | 待验证 | [`shared.gallery.retireGalleryTemplate`](shared.md#fn695) |
| [读取提示词分类](#op1150) | 待验证 | [`shared.prompts.listPromptCategories`](shared.md#fn757) |
| [新增提示词分类](#op1151) | 待验证 | [`shared.prompts.createPromptCategory`](shared.md#fn753) |
| [修改提示词分类](#op1152) | 待验证 | [`shared.prompts.updatePromptCategory`](shared.md#fn761) |
| [检索提示词](#op1153) | 待验证 | [`shared.prompts.listPromptEntries`](shared.md#fn758) |
| [创建提示词](#op1154) | 待验证 | [`shared.prompts.createPromptEntry`](shared.md#fn754) |
| [按版本编辑提示词](#op1155) | 待验证 | [`shared.prompts.updatePromptEntry`](shared.md#fn762) |
| [删除提示词](#op1156) | 待验证 | [`shared.prompts.deletePromptEntry`](shared.md#fn756) |
| [保存带参数的提示词引用](#op1157) | 待验证 | [`shared.prompts.createPromptReference`](shared.md#fn755) |
| [列出提示词引用快照](#op1158) | 待验证 | [`shared.prompts.listPromptReferences`](shared.md#fn759) |
| [读回提示词快照](#op1159) | 待验证 | [`shared.prompts.readPromptReference`](shared.md#fn760) |
| [读取授权资料目录](#op1160) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取资料条目及版本](#op1161) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [复制资料为个人副本](#op1162) | 待验证 | [`shared.bundles.bundleClient.copy`](shared.md#fn658) |
| [复制预设到个人目录并核对原件仍只读](#op1163) | 待验证 | [`shared.bundles.bundleClient.copy`](shared.md#fn658) |
| [修改并保存个人副本](#op1164) | 待验证 | [`shared.bundles.bundleClient.save`](shared.md#fn662) |
| [按副本修订号改名，保留提示词和零值参数](#op1165) | 待验证 | [`shared.bundles.bundleClient.save`](shared.md#fn662) |
| [按资料键加载媒体](#op1166) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [浏览器按资料键预览图片、音频与视频](#op1167) | 边界 | local |
| [切换资料时更新浏览器媒体下载链接](#op1168) | 边界 | local |
| [列出资料发布批次](#op1169) | 待验证 | [`shared.bundleAdmin.listBatches`](shared.md#fn652) |
| [查询生效批次报告](#op1170) | 待验证 | [`shared.bundleAdmin.detail`](shared.md#fn651) |
| [预检资料发布批次](#op1171) | 待验证 | [`shared.bundleAdmin.preview`](shared.md#fn653) |
| [按预检摘要确认发布](#op1172) | 待验证 | [`shared.bundleAdmin.publish`](shared.md#fn654) |
| [撤回生效批次](#op1173) | 待验证 | [`shared.bundleAdmin.withdraw`](shared.md#fn655) |
| [核验资料发布管理员身份](#op1198) | 边界 | server |
| [加载资料发布页授权空间](#op1199) | 边界 | server |
| [打开草稿引用当前的短时播放或下载授权链接](#op1229) | 待验证 | [`shared.draft.requestDraftGrant`](shared.md#fn683) |

## SH-007

作品交付

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [读取项目成品封面及失效时间](#op1013) | 待验证 | [`shared.projectCover.requestCover`](shared.md#fn748) |
| [展示已授权项目的成品预览图](#op1014) | 边界 | local |
| [封面地址逐段转义并处理拒绝访问](#op1015) | 待验证 | [`shared.projectCover.requestCover`](shared.md#fn748) |
| [提交草稿渲染](#op1083) | 待验证 | [`shared.draft.requestDraftRender`](shared.md#fn684) |
| [申请草稿引用播放授权](#op1084) | 待验证 | [`shared.draft.requestDraftGrant`](shared.md#fn683) |
| [申请草稿引用下载授权](#op1085) | 待验证 | [`shared.draft.requestDraftGrant`](shared.md#fn683) |
| [读取项目交付归档列表](#op1086) | 待验证 | [`shared.delivery.listDeliveryArchives`](shared.md#fn671) |
| [读取交付归档详情](#op1087) | 待验证 | [`shared.delivery.getDeliveryArchive`](shared.md#fn669) |
| [提交文件及摘要创建归档](#op1088) | 待验证 | [`shared.delivery.createDeliveryArchive`](shared.md#fn663) |
| [补传失败归档项](#op1089) | 待验证 | [`shared.delivery.retryDeliveryArchive`](shared.md#fn673) |
| [申请归档文件下载授权](#op1090) | 待验证 | [`shared.delivery.issueDeliveryGrant`](shared.md#fn670) |
| [素材版本变更后重新签发授权](#op1091) | 待验证 | [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) |
| [首次下载签发并核对归档、条目和版本](#op1092) | 待验证 | [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) |
| [续签归档文件下载授权](#op1093) | 待验证 | [`shared.delivery.renewDeliveryGrant`](shared.md#fn672) |
| [缓存授权过期后按原授权编号续签，失败禁止回退](#op1094) | 待验证 | [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) |
| [按有效的传输授权地址下载归档文件](#op1095) | 待验证 | [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) |
| [下载归档清单](#op1096) | 待验证 | [`shared.delivery.fetchDeliveryManifest`](shared.md#fn668) |
| [按归档编号读取清单并保存实际版本内容](#op1097) | 待验证 | [`shared.delivery.createDeliveryDownloads.downloadManifest`](shared.md#fn667) |
| [读取归档清单并与归档摘要比对](#op1098) | 待验证 | [`shared.delivery.createDeliveryDownloads.downloadManifest`](shared.md#fn667) |
| [按已签发授权触发浏览器文件下载](#op1226) | 边界 | local |
| [清除缓存后再次下载同版素材重新签发授权](#op1227) | 边界 | local |
| [比对清单摘要后保存本地清单](#op1228) | 边界 | local |
| [打开草稿引用当前的短时播放或下载授权链接](#op1229) | 待验证 | [`shared.draft.requestDraftGrant`](shared.md#fn683) |

## PL-001

组织、工作空间与角色

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [切页回前台复核工作台账号](#op1000) | 待验证 | [`shared.workspace.readSession`](shared.md#fn800) |
| [读取工作空间与工作台开通范围](#op1001) | 待验证 | [`shared.workspace.listWorkspaces`](shared.md#fn798) |
| [邮箱密码登录](#op1016) | 待验证 | [`shared.auth.signIn`](shared.md#fn638) |
| [申请管理员审核密码重置](#op1017) | 待验证 | [`shared.auth.forgotPassword`](shared.md#fn636) |
| [提交一次性重置令牌与新密码](#op1018) | 待验证 | [`shared.auth.resetPassword`](shared.md#fn637) |
| [校验旧密码并修改密码](#op1019) | 待验证 | [`shared.auth.changePassword`](shared.md#fn635) |
| [注销当前会话](#op1020) | 待验证 | [`shared.auth.signOut`](shared.md#fn639) |
| [读取空间成员及授权](#op1021) | 待验证 | [`shared.admin.fetchAdminUsers`](shared.md#fn620) |
| [读取工作空间设置](#op1022) | 待验证 | [`shared.admin.fetchAdminSettings`](shared.md#fn618) |
| [修改工作空间名称](#op1023) | 待验证 | [`shared.admin.updateAdminSettings`](shared.md#fn621) |
| [改密前读取当前会话](#op1189) | 边界 | server |
| [首屏核对账号与工作台入口](#op1190) | 边界 | server |
| [首屏加载空间目录](#op1191) | 边界 | server |
| [联调页校验当前身份](#op1193) | 边界 | server |
| [联调页读取可用工作空间](#op1194) | 边界 | server |
| [管理入口校验可管理空间](#op1195) | 边界 | server |
| [读取空间与平台管理员目录](#op1200) | 边界 | server |
| [新建工作空间](#op1201) | 边界 | server |
| [任命平台管理员](#op1202) | 边界 | server |
| [撤权前按邮箱查找账号](#op1203) | 边界 | server |
| [撤销平台管理员](#op1204) | 边界 | server |
| [拒绝撤销最后一名有效平台管理员](#op1205) | 边界 | server |
| [管理员创建账号](#op1206) | 边界 | server |
| [查询空间工作台开通状态与成员授权](#op1207) | 边界 | server |
| [为成员分配角色前查找账号](#op1208) | 边界 | server |
| [分配工作台角色](#op1209) | 边界 | server |
| [移除成员授权](#op1210) | 边界 | server |
| [开通工作台](#op1211) | 边界 | server |
| [关闭工作台](#op1212) | 边界 | server |
| [读取待审核密码重置申请](#op1213) | 边界 | server |
| [批准并生成一次性重置链接](#op1214) | 边界 | server |
| [拒绝密码重置申请](#op1215) | 边界 | server |
| [解析会话响应并核对账号切换](#op1225) | 边界 | local |

## PL-002

统一用量与配额

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [读取工作空间与工作台开通范围](#op1001) | 待验证 | [`shared.workspace.listWorkspaces`](shared.md#fn798) |
| [查询用量汇总与账本分组](#op1026) | 待验证 | [`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) |
| [核验待核账本管理权并绑定开通编号](#op1027) | 待验证 | [`shared.budgetReview.manager`](shared.md#fn646) |
| [分页筛选待核预占](#op1028) | 待验证 | [`shared.budgetReview.listReviews`](shared.md#fn645) |
| [展开待核列表时重新核验管理员与开通编号](#op1029) | 待验证 | [`shared.budgetReview.listReviews`](shared.md#fn645) |
| [筛选全部预占状态](#op1030) | 待验证 | [`shared.budgetReview.listReviews`](shared.md#fn645) |
| [按待核游标加载下一页](#op1031) | 待验证 | [`shared.budgetReview.listReviews`](shared.md#fn645) |
| [按项目复核预占明细及版本](#op1032) | 待验证 | [`shared.budgetReview.getReview`](shared.md#fn640) |
| [标记账本已核实](#op1033) | 待验证 | [`shared.budgetReview.submitReview`](shared.md#fn648) |
| [按任务查询用量账本](#op1183) | 待验证 | [`shared.integration.loadUsageSummary`](shared.md#fn706) |
| [结算后复核用量变化](#op1184) | 待验证 | [`shared.integration.loadUsageSummary`](shared.md#fn706) |
| [释放待核预占](#op1185) | 待验证 | [`shared.budgetReview.submitReview`](shared.md#fn648) |
| [批准预占结算](#op1186) | 待验证 | [`shared.budgetReview.submitReview`](shared.md#fn648) |
| [冲正已结算实扣](#op1187) | 待验证 | [`shared.budgetReview.submitReview`](shared.md#fn648) |
| [按游标续读用量明细](#op1188) | 待验证 | [`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) |
| [核验预算变更对象的成员角色与工作台范围](#op1216) | 边界 | server |
| [查询预算账户上限](#op1217) | 边界 | server |
| [开通费用额度](#op1218) | 边界 | server |
| [开通计算时长额度](#op1219) | 边界 | server |
| [发布工作流计价规则](#op1220) | 边界 | server |
| [读取开通关系核验工作台预算管理权](#op1231) | 边界 | server |

## PL-003

计算资源调度

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [配置计算资源并发与调度](#op1232) | 边界 | gap |

## PL-004

扩展注册与版本兼容

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [查看工作台已登记扩展](#op1024) | 待验证 | [`shared.admin.fetchAdminExtensions`](shared.md#fn616) |
| [注册扩展并验证版本兼容性](#op1233) | 边界 | gap |

## PL-005

审计与可观测性

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [查询操作审计记录](#op1025) | 待验证 | [`shared.admin.fetchAdminLogs`](shared.md#fn617) |
| [查询业务入口和工作进程状态](#op1034) | 待验证 | [`shared.diagnostics.fetchStatus`](shared.md#fn674) |
| [诊断中台服务身份与耗时](#op1035) | 待验证 | [`shared.diagnostics.requestProbe`](shared.md#fn675) |

## PL-006

历史工程导入

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [预检历史工程并生成缺失媒体报告](#op1234) | 待验证 | [`shared.historyImport.preflight`](shared.md#fn700) |
| [确认导入历史工程](#op1235) | 待验证 | [`shared.historyImport.confirm`](shared.md#fn697) |
| [回读历史工程导入报告](#op1236) | 待验证 | [`shared.historyImport.getImport`](shared.md#fn698) |

## 操作明细

### op999

**在选稿、上传与下载前核对当前账号** · SH-001 · 待验证 · api

[`shared.workspace.readActor`](shared.md#fn799) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/cy-attempt.ts) · [用例](../../apps/web/test/business-actor.spec.mts) · [旧表 998 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L999) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L165)

### op1000

**切页回前台复核工作台账号** · PL-001 · 待验证 · api

[`shared.workspace.readSession`](shared.md#fn800) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 示例读回通过 · 合成探针 fetch

[入口](../../apps/web/app/workbench/use-session-revalidation.ts) · [用例](../../apps/web/test/ui-ux-shell-identity.spec.mts) · [旧表 999 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1000)

### op1001

**读取工作空间与工作台开通范围** · PL-001 / PL-002 · 待验证 · api

[`shared.workspace.listWorkspaces`](shared.md#fn798) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/budget-review.ts) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1000 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1001)

### op1002

**按授权工作台创建项目** · SH-001 · 待验证 · api

[`shared.workspace.createProject`](shared.md#fn797) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.createProject](routes.md#r356) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/project-intent.ts) · [用例](../../apps/web/test/business-workspace.spec.mts) · [旧表 1001 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1002) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L166)

可选幂等键通过请求体传入，旧调用仅发送名称，非法键在发送前拒绝。

### op1003

**建项前核对登录账号，换号拒绝重试** · SH-001 · 待验证 · api

[`shared.projectIntent.createProjectIntent`](shared.md#fn749) → [`shared.projectIntent.createProjectIntent.submit`](shared.md#fn751) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/NewProject.tsx) · [用例](../../apps/web/test/business-project.spec.mts) · [旧表 1002 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1003) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L167)

按表单绑定账号，未确认原账号时不发送创建请求。

### op1004

**建项排他提交，回执丢失后手动同键重放** · SH-001 · 待验证 · api

[`shared.projectIntent.createProjectIntent`](shared.md#fn749) → [`shared.projectIntent.createProjectIntent.submit`](shared.md#fn751) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.createProject](routes.md#r356) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/NewProject.tsx) · [用例](../../apps/web/test/business-project.spec.mts) · [旧表 1003 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1004) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L168)

按账号、空间、工作台和去空格名称复用意图，明确拒绝或另建后换键。

### op1005

**建项冲突或原项目删除时保留原键并提示核对** · SH-001 · 待验证 · api

[`shared.projectIntent.createProjectIntent`](shared.md#fn749) → [`shared.projectIntent.createProjectIntent.submit`](shared.md#fn751) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.createProject](routes.md#r356) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/NewProject.tsx) · [用例](../../apps/web/test/business-workspace.spec.mts) · [旧表 1004 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1005) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L169)

409 分别处理 PROJECT_CREATE_CONFLICT 与 PROJECT_CREATE_DELETED，不自动重试。

### op1006

**取消后同名另建清除原建项意图** · SH-001 · 边界 · local

[入口](../../apps/web/app/workbench/NewProject.tsx) · [用例](../../apps/web/test/business-project.spec.mts) · [旧表 1005 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1006)

shared.projectIntent.createProjectIntent.reset。重置表单的本地幂等键，不撤销服务端项目。

### op1007

**访问守卫复核用户身份** · SH-001 · 待验证 · api

[`shared.accessGuard.installAccessGuard`](shared.md#fn614) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/WorkbenchAccessGuard.tsx) · [用例](../../apps/web/test/business-guard.spec.mts) · [旧表 1006 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1007)

### op1008

**独立宿主读取前后核对账号并在换号时清空页面** · SH-001 · 待验证 · api

[`shared.workspace.readSession`](shared.md#fn800) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 示例读回通过 · 合成探针 fetch

[入口](../../apps/web/lib/business-api/host.ts) · [用例](../../apps/web/test/business-host.spec.mts) · [旧表 1007 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1008)

### op1009

**访问守卫复核项目范围和角色** · SH-001 · 待验证 · api

[`shared.accessGuard.installAccessGuard`](shared.md#fn614) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/WorkbenchAccessGuard.tsx) · [用例](../../apps/web/test/business-guard.spec.mts) · [旧表 1008 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1009)

### op1010

**读取工作台项目集合快照并传递取消信号** · SH-001 · 待验证 · api

[`shared.workspace.readWorkbenchDetail`](shared.md#fn801) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/workbench-access-guard.ts) · [用例](../../apps/web/test/business-workspace.spec.mts) · [旧表 1009 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1010)

[关联断言 · 静态 L25](../../apps/web/test/business-workspace.spec.mts#L25)

读取集合中的项目版本及权限，未调用单项目 GET 或 PATCH。

### op1011

**独立宿主渲染前复核项目权限快照** · SH-001 · 待验证 · api

[`shared.workspace.readWorkbenchDetail`](shared.md#fn801) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/business-api/host.ts) · [用例](../../apps/web/test/business-host.spec.mts) · [旧表 1010 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1011)

### op1012

**宿主重绑或释放时中止旧读取并恢复原请求函数** · SH-001 · 边界 · local

[入口](../../apps/web/lib/business-api/host.ts) · [用例](../../apps/web/test/business-host.spec.mts) · [旧表 1011 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1012)

bindBusinessHost 管理守卫及会话生命周期，迟到结果不渲染。

### op1013

**读取项目成品封面及失效时间** · SH-001 / SH-007 · 待验证 · api

[`shared.projectCover.requestCover`](shared.md#fn748) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/cover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.projectCover](routes.md#r95) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/ProjectThumbnail.tsx) · [用例](../../apps/web/test/ui-home-thumbs.spec.mts) · [旧表 1012 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1013)

### op1014

**展示已授权项目的成品预览图** · SH-001 / SH-007 · 边界 · local

[入口](../../apps/web/app/workbench/ProjectThumbnail.tsx) · [用例](../../apps/web/test/ui-home-thumbs.spec.mts) · [旧表 1013 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1014)

shared.projectCover.requestCover 从项目 /deliveries/cover 取得内嵌 JPEG，img 使用 data:image/jpeg;base64 地址，到期移除，不另读整片。

### op1015

**封面地址逐段转义并处理拒绝访问** · SH-001 / SH-007 · 待验证 · api

[`shared.projectCover.requestCover`](shared.md#fn748) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/cover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.projectCover](routes.md#r95) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/ProjectThumbnail.tsx) · [用例](../../apps/web/test/business-workspace.spec.mts) · [旧表 1014 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1015) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L170)

[关联断言 · 静态 L18](../../apps/web/test/business-workspace.spec.mts#L18)

coverPath 构造交付路径，requestCover 接收 URL 和取消信号，返回内嵌 JPEG 或状态。

### op1016

**邮箱密码登录** · PL-001 · 待验证 · api

[`shared.auth.signIn`](shared.md#fn638) · `POST /api/auth/sign-in/email` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.signIn](routes.md#r227) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/login/LoginForm.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1015 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1016)

### op1017

**申请管理员审核密码重置** · PL-001 · 待验证 · api

[`shared.auth.forgotPassword`](shared.md#fn636) · `POST /api/auth/forgot-password` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.forgotPassword](routes.md#r224) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/forgot-password/ForgotPasswordForm.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1016 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1017)

### op1018

**提交一次性重置令牌与新密码** · PL-001 · 待验证 · api

[`shared.auth.resetPassword`](shared.md#fn637) · `POST /api/auth/reset-password` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.resetPassword](routes.md#r226) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/reset-password/ResetPasswordForm.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1017 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1018)

### op1019

**校验旧密码并修改密码** · PL-001 · 待验证 · api

[`shared.auth.changePassword`](shared.md#fn635) · `POST /api/auth/change-password` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.changePassword](routes.md#r223) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/change-password/ChangePasswordForm.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1018 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1019)

### op1020

**注销当前会话** · PL-001 · 待验证 · api

[`shared.auth.signOut`](shared.md#fn639) · `POST /api/auth/sign-out` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.signOut](routes.md#r228) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/WorkbenchShell.tsx) · [用例](../../apps/web/test/ui-sign-out.spec.mts) · [旧表 1019 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1020)

### op1021

**读取空间成员及授权** · PL-001 · 待验证 · api

[`shared.admin.fetchAdminUsers`](shared.md#fn620) · `GET /api/workbench/workspaces/{workspaceId}/admin/users` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AdminConsoleController.listUsers](routes.md#r26) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsersSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 1020 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1021)

### op1022

**读取工作空间设置** · PL-001 · 待验证 · api

[`shared.admin.fetchAdminSettings`](shared.md#fn618) · `GET /api/workbench/workspaces/{workspaceId}/admin/settings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AdminConsoleController.getSettings](routes.md#r25) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSettingsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 1021 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1022)

### op1023

**修改工作空间名称** · PL-001 · 待验证 · api

[`shared.admin.updateAdminSettings`](shared.md#fn621) · `PUT /api/workbench/workspaces/{workspaceId}/admin/settings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AdminConsoleController.updateSettings](routes.md#r600) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSettingsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 1022 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1023)

### op1024

**查看工作台已登记扩展** · PL-004 · 待验证 · api

[`shared.admin.fetchAdminExtensions`](shared.md#fn616) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/extensions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ExtensionsController.discover](routes.md#r51) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSkillsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 1023 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1024)

### op1025

**查询操作审计记录** · PL-005 · 待验证 · api

[`shared.admin.fetchAdminLogs`](shared.md#fn617) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/observability/records?limit={limit}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ObservabilityController.listRecords](routes.md#r77) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminLogsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 1024 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1025)

### op1026

**查询用量汇总与账本分组** · PL-002 · 待验证 · api

[`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.summary](routes.md#r208) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsageSection.tsx) · [用例](../../apps/web/test/qa-budget-review-summary.spec.mts) · [旧表 1025 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1026)

首读由同源代理根据 X-Admin-Usage-Page 请求头补入 pageSize=20。

### op1027

**核验待核账本管理权并绑定开通编号** · PL-002 · 待验证 · api

[`shared.budgetReview.manager`](shared.md#fn646) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsageSection.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1026 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1027)

### op1028

**分页筛选待核预占** · PL-002 · 待验证 · api

[`shared.budgetReview.listReviews`](shared.md#fn645) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.listReviews](routes.md#r206) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1027 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1028)

### op1029

**展开待核列表时重新核验管理员与开通编号** · PL-002 · 待验证 · api

[`shared.budgetReview.listReviews`](shared.md#fn645) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1028 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1029)

### op1030

**筛选全部预占状态** · PL-002 · 待验证 · api

[`shared.budgetReview.listReviews`](shared.md#fn645) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews?status=all` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.listReviews](routes.md#r206) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1029 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1030)

### op1031

**按待核游标加载下一页** · PL-002 · 待验证 · api

[`shared.budgetReview.listReviews`](shared.md#fn645) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews?cursor={cursor}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.listReviews](routes.md#r206) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1030 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1031)

### op1032

**按项目复核预占明细及版本** · PL-002 · 待验证 · api

[`shared.budgetReview.getReview`](shared.md#fn640) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews/{reviewId}?projectId={projectId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.getReview](routes.md#r207) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1031 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1032)

### op1033

**标记账本已核实** · PL-002 · 待验证 · api

[`shared.budgetReview.submitReview`](shared.md#fn648) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews/{reviewId}/actions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.applyReviewAction](routes.md#r592) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-live.spec.mts) · [旧表 1032 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1033)

### op1034

**查询业务入口和工作进程状态** · PL-005 · 待验证 · api

[`shared.diagnostics.fetchStatus`](shared.md#fn674) · `GET /api/status` · [BFF](../../apps/web/app/api/status/route.ts)

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/page.tsx) · [用例](../../apps/web/test/status.spec.mts) · [旧表 1033 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1034)

### op1035

**诊断中台服务身份与耗时** · PL-005 · 待验证 · api

[`shared.diagnostics.requestProbe`](shared.md#fn675) · `GET /api/workbench/admin/platform-probe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.probePlatform](routes.md#r21) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/ConnectionDiagnostics.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1034 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1035)

### op1036

**按语音转写用途筛选授权模型** · SH-004 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/models/capabilities?purpose=speech.transcribe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-model.ts) · [用例](../../apps/web/test/ui-ux-cy-library-pairing.spec.mts) · [旧表 1035 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1036)

### op1037

**读取工作台授权模型目录** · SH-004 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/capabilities` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/settings/models/model-settings-data.ts) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1036 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1037)

### op1038

**跨台读取模型能力和目录默认值** · SH-004 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/capabilities` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/settings/models/model-settings-data.ts) · [用例](../../apps/web/test/business-fields-shared-models.spec.mts) · [旧表 1037 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1038) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L171)

### op1039

**提交一次模型调用** · SH-004 · 待验证 · api

[`shared.models.submitModelInvocation`](shared.md#fn726) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/invocations` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.submitInvocation](routes.md#r342) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelMemberForm.tsx) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1038 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1039)

### op1040

**单次调用传递新提示词和参数，连点不重复写入偏好** · SH-004 · 待验证 · api

[`shared.models.submitModelInvocation`](shared.md#fn726) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/invocations` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.submitInvocation](routes.md#r342) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelMemberForm.tsx) · [用例](../../apps/web/test/business-fields-shared-models.spec.mts) · [旧表 1039 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1040) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L172)

### op1041

**查询模型调用结果与费用** · SH-004 · 待验证 · api

[`shared.models.fetchModelInvocation`](shared.md#fn719) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/invocations/{invocationId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.getInvocation](routes.md#r71) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelMemberPanel.tsx) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1040 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1041)

### op1042

**读取工作台模型默认配置** · SH-004 · 待验证 · api

[`shared.models.fetchModelSelections`](shared.md#fn720) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/selections` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.listSelections](routes.md#r72) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/model-settings-data.ts) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1041 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1042)

### op1043

**重开工作台回填已存偏好与零值** · SH-004 · 待验证 · api

[`shared.models.fetchModelSelections`](shared.md#fn720) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/selections` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.listSelections](routes.md#r72) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/model-settings-data.ts) · [用例](../../apps/web/test/business-fields-shared-models.spec.mts) · [旧表 1042 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1043) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L173)

### op1044

**保存指定用途的默认模型和参数** · SH-004 · 待验证 · api

[`shared.models.saveModelSelection`](shared.md#fn725) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/selections/{purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.upsertSelection](routes.md#r603) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelSelectionPanel.tsx) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1043 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1044)

### op1045

**连点保存工作台参数只写入一次** · SH-004 · 待验证 · api

[`shared.models.saveModelSelection`](shared.md#fn725) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/selections/{purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.upsertSelection](routes.md#r603) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelSelectionPanel.tsx) · [用例](../../apps/web/test/business-fields-shared-models.spec.mts) · [旧表 1044 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1045) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L174)

### op1046

**重置用途模型选择** · SH-004 · 待验证 · api

[`shared.models.resetModelSelection`](shared.md#fn723) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/selections/{purpose}/reset` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.resetSelection](routes.md#r345) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelSelectionPanel.tsx) · [用例](../../apps/web/test/model-settings-model.test.mts) · [旧表 1045 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1046)

[关联断言 · 静态 L33](../../apps/web/test/model-settings-model.test.mts#L33)

### op1047

**重置偏好并重开恢复目录默认值** · SH-004 · 待验证 · api

[`shared.models.resetModelSelection`](shared.md#fn723) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/selections/{purpose}/reset` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.resetSelection](routes.md#r345) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelSelectionPanel.tsx) · [用例](../../apps/web/test/business-fields-shared-models.spec.mts) · [旧表 1046 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1047) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L175)

### op1048

**读取系统提示词** · SH-004 · 待验证 · api

[`shared.models.fetchIcSystemPrompts`](shared.md#fn717) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic-generation-prompt.ts) · [用例](../../apps/web/test/model-settings-model.test.mts) · [旧表 1047 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1048)

[关联断言 · 静态 L56](../../apps/web/test/model-settings-model.test.mts#L56)

### op1049

**读取可编辑技能提示词** · SH-004 · 待验证 · api

[`shared.models.fetchIcSystemPrompts`](shared.md#fn717) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/system-prompts?editSkills=1` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/IcSystemPromptsPanel.tsx) · [用例](../../apps/web/test/qa71-ic-system-prompts.spec.mts) · [旧表 1048 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1049)

### op1050

**保存或清空系统提示词** · SH-004 · 待验证 · api

[`shared.models.saveIcSystemPrompts`](shared.md#fn724) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.saveSystemPrompts](routes.md#r604) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/IcSystemPromptsPanel.tsx) · [用例](../../apps/web/test/qa71-ic-system-prompts.spec.mts) · [旧表 1049 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1050)

### op1051

**加载画布可选技能** · SH-004 · 待验证 · api

[`shared.models.fetchSkillOptions`](shared.md#fn721) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/SystemSkillField.tsx) · [用例](../../apps/web/test/model-settings-model.test.mts) · [旧表 1050 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1051)

[关联断言 · 静态 L56](../../apps/web/test/model-settings-model.test.mts#L56)

### op1052

**加载工作流样例** · SH-005 · 待验证 · api

[`shared.workflow.fetchWorkflowSample`](shared.md#fn791) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/samples` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.samples](routes.md#r195) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/PublishedWorkflows.tsx) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1051 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1052)

### op1053

**工作流控制页加载样例定义** · SH-005 · 待验证 · api

[`shared.workflow.fetchWorkflowSample`](shared.md#fn791) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/samples` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.samples](routes.md#r195) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1052 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1053)

### op1054

**读取工作流运行历史** · SH-005 · 待验证 · api

[`shared.workflow.fetchWorkflowRuns`](shared.md#fn790) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/runs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.listRuns](routes.md#r193) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1053 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1054)

### op1055

**创建工作流定义** · SH-005 · 待验证 · api

[`shared.workflow.createWorkflow`](shared.md#fn787) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.createWorkflow](routes.md#r569) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1054 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1055)

### op1056

**启动样例运行** · SH-005 · 待验证 · api

[`shared.workflow.createWorkflowRun`](shared.md#fn788) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/{workflowId}/runs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.createRun](routes.md#r570) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1055 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1056)

### op1057

**运行已发布工作流** · SH-005 · 待验证 · api

[`shared.workflow.createWorkflowRun`](shared.md#fn788) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/{workflowId}/runs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.createRun](routes.md#r570) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/PublishedWorkflows.tsx) · [用例](../../apps/web/test/sh-workflow-run.spec.mts) · [旧表 1056 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1057)

### op1058

**推进可执行步骤** · SH-005 · 待验证 · api

[`shared.workflow.advanceWorkflowRun`](shared.md#fn786) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/runs/{runId}/advance` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.advanceRun](routes.md#r572) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1057 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1058)

### op1059

**从失败步骤恢复运行** · SH-005 · 待验证 · api

[`shared.workflow.resumeWorkflowRun`](shared.md#fn795) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/runs/{runId}/resume` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.resumeRun](routes.md#r573) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1058 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1059)

### op1060

**提交审批或退回决定** · SH-005 · 待验证 · api

[`shared.workflow.decideWorkflowStep`](shared.md#fn789) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/runs/{runId}/steps/{stepId}/decision` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.decideStep](routes.md#r574) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/workflows/workflow-control.ts) · [用例](../../apps/web/test/sh-005-workflows.spec.mts) · [旧表 1059 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1060)

### op1061

**查询已发布定义** · SH-005 / SH-006 · 待验证 · api

[`shared.workflow.listPublished`](shared.md#fn792) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.listWorkflows](routes.md#r191) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/PublishedWorkflows.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1060 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1061)

### op1062

**读取已发布定义版本** · SH-005 / SH-006 · 待验证 · api

[`shared.workflow.readPublished`](shared.md#fn794) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/{workflowId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.getWorkflow](routes.md#r192) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/PublishedWorkflows.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1061 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1062)

### op1063

**首次发布工作流定义** · SH-005 / SH-006 · 待验证 · api

[`shared.workflow.publishDefinition`](shared.md#fn793) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.createWorkflow](routes.md#r569) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/PublishedWorkflows.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1062 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1063)

### op1064

**发布已有定义的新版本** · SH-005 / SH-006 · 待验证 · api

[`shared.workflow.publishDefinition`](shared.md#fn793) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/workflows/{workflowId}/versions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[WorkflowController.updateWorkflow](routes.md#r571) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/PublishedWorkflows.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1063 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1064)

### op1065

**加载项目可预览素材** · SH-002 · 待验证 · api

[`shared.preview.fetchPreviewAssets`](shared.md#fn742) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/use-preview-assets.ts) · [用例](../../apps/web/test/sh-002-preview-browser.test.mts) · [旧表 1064 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1065)

### op1066

**准备预览代理和播放租约** · SH-002 · 待验证 · api

[`shared.preview.ensurePreviewProxy`](shared.md#fn741) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.ensurePreviewProxy](routes.md#r365) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/use-preview-lifecycle.ts) · [用例](../../apps/web/test/sh-002-preview-browser.test.mts) · [旧表 1065 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1066)

### op1067

**播放已就绪的短时授权代理视频** · SH-002 · 待验证 · api

[`shared.preview.ensurePreviewProxy`](shared.md#fn741) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/PreviewPlayerPanel.tsx) L125 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1066 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1067)

[原生消费 · 静态 L125](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/PreviewPlayerPanel.tsx#L125)

ensurePreviewProxy 同源 POST 到素材版本的 /preview 签发播放租约，签发另列。代理就绪后浏览器通过 video.src 原生 GET preview.playback.url，可分段读取，导出仍用原版本。

### op1068

**只读查看原件时按工作台、素材和版本申请预览授权** · SH-002 · 待验证 · api

[`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx) · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1067 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1068) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L176)

共享 preview 具名复用既有签发实现，第 29 行按实际工作台、素材和版本 POST preview 用途。第 58 行将返回的授权地址传给 OriginalPlayer，拒绝时不展示原件。

### op1069

**只读预览原图，撤权重开不复用旧地址** · SH-002 · 待验证 · api

[`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx) L77 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1068 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1069)

[原生消费 · 静态 L77](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx#L77)

同源 POST 签发另列。浏览器经 img 原生 GET 当前授权 URL，用例核对原图解码宽度、单次读取，以及撤权后重开不复用旧地址。

### op1070

**只读预览原始音频** · SH-002 · 待验证 · api

[`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx) L79 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1069 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1070)

[原生消费 · 静态 L79](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx#L79)

同源 POST 签发另列。浏览器经 audio 原生 GET 当前授权 URL，用例核对原始音频时长、单次读取及错版授权不加载。

### op1071

**只读播放授权原片** · SH-002 · 待验证 · api

[`shared.preview.requestEditorAssetReadUrl`](shared.md#fn746) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx) L81 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1070 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1071)

[原生消费 · 静态 L81](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/OriginalMedia.tsx#L81)

同源 POST 签发另列。浏览器经 video 原生 GET 当前授权 URL，用例核对原片解码宽度和单次读取。

### op1072

**映射预览时间到原始帧** · SH-002 · 待验证 · api

[`shared.preview.mapPreviewTime`](shared.md#fn743) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview/map` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.mapPreviewTime](routes.md#r368) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/use-preview-mapping.ts) · [用例](../../apps/web/test/sh-002-preview-browser.test.mts) · [旧表 1071 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1072)

### op1073

**释放在用预览租约** · SH-002 · 待验证 · api

[`shared.preview.releasePreviewLease`](shared.md#fn745) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview/lease/release` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.releasePreviewLease](routes.md#r367) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/use-preview-lifecycle.ts) · [用例](../../apps/web/test/sh-002-preview-browser.test.mts) · [旧表 1072 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1073)

### op1074

**清理预览缓存并保留原件** · SH-002 · 待验证 · api

[`shared.preview.cleanupPreviewProxy`](shared.md#fn740) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview/cleanup` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.cleanupPreviewProxy](routes.md#r366) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/preview/use-preview-cleanup.ts) · [用例](../../apps/web/test/sh-002-preview-browser.test.mts) · [旧表 1073 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1074)

### op1075

**列出项目草稿** · SH-006 · 待验证 · api

[`shared.draft.listDrafts`](shared.md#fn678) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.listDrafts](routes.md#r99) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-store.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1074 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1075)

### op1076

**选择草稿可引用素材** · SH-006 · 待验证 · api

[`shared.draft.listDraftAssets`](shared.md#fn677) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-store.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1075 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1076)

### op1077

**读取草稿及版本历史** · SH-006 · 待验证 · api

[`shared.draft.readDraft`](shared.md#fn680) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.getDraft](routes.md#r100) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-store.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1076 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1077)

### op1078

**保存新草稿** · SH-006 · 待验证 · api

[`shared.draft.createDraft`](shared.md#fn676) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.createDraft](routes.md#r381) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1077 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1078)

### op1079

**保存草稿新版本** · SH-006 · 待验证 · api

[`shared.draft.saveDraftVersion`](shared.md#fn685) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/versions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.saveVersion](routes.md#r388) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1078 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1079)

### op1080

**恢复连接后补登引用** · SH-006 · 待验证 · api

[`shared.draft.reconcileDraft`](shared.md#fn682) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.reconcile](routes.md#r386) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1079 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1080)

### op1081

**重新授权过期草稿** · SH-006 · 待验证 · api

[`shared.draft.reauthorizeDraft`](shared.md#fn681) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/authorization` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.reauthorize](routes.md#r382) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1080 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1081)

### op1082

**发布草稿** · SH-006 · 待验证 · api

[`shared.draft.publishDraft`](shared.md#fn679) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/publish` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.publish](routes.md#r385) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1081 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1082)

### op1083

**提交草稿渲染** · SH-006 / SH-007 · 待验证 · api

[`shared.draft.requestDraftRender`](shared.md#fn684) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/render-requests` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.render](routes.md#r387) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1082 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1083)

### op1084

**申请草稿引用播放授权** · SH-006 / SH-007 · 待验证 · api

[`shared.draft.requestDraftGrant`](shared.md#fn683) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/playback-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.playbackGrant](routes.md#r384) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1083 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1084)

### op1085

**申请草稿引用下载授权** · SH-006 / SH-007 · 待验证 · api

[`shared.draft.requestDraftGrant`](shared.md#fn683) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/drafts/{draftId}/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DraftController.downloadGrant](routes.md#r383) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/draft-actions.ts) · [用例](../../apps/web/test/drafts.spec.mts) · [旧表 1084 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1085)

### op1086

**读取项目交付归档列表** · SH-007 · 待验证 · api

[`shared.delivery.listDeliveryArchives`](shared.md#fn671) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.listArchives](routes.md#r92) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1085 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1086)

### op1087

**读取交付归档详情** · SH-007 · 待验证 · api

[`shared.delivery.getDeliveryArchive`](shared.md#fn669) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.getArchive](routes.md#r93) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1086 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1087)

### op1088

**提交文件及摘要创建归档** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryArchive`](shared.md#fn663) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.createArchive](routes.md#r374) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-upload-state.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1087 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1088)

### op1089

**补传失败归档项** · SH-007 · 待验证 · api

[`shared.delivery.retryDeliveryArchive`](shared.md#fn673) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.retryArchive](routes.md#r377) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1088 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1089)

### op1090

**申请归档文件下载授权** · SH-007 · 待验证 · api

[`shared.delivery.issueDeliveryGrant`](shared.md#fn670) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/items/{itemId}/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.issueDownloadGrant](routes.md#r375) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-client.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1089 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1090)

### op1091

**素材版本变更后重新签发授权** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryDownloads`](shared.md#fn664) → [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/items/{itemId}/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.issueDownloadGrant](routes.md#r375) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/business-fields-shared-delivery.spec.mts) · [旧表 1090 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1091) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L177)

### op1092

**首次下载签发并核对归档、条目和版本** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryDownloads`](shared.md#fn664) → [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/items/{itemId}/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.issueDownloadGrant](routes.md#r375) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/business-delivery.spec.mts) · [旧表 1091 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1092) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L178)

### op1093

**续签归档文件下载授权** · SH-007 · 待验证 · api

[`shared.delivery.renewDeliveryGrant`](shared.md#fn672) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/items/{itemId}/download-grants/{grantId}/renew` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.renewDownloadGrant](routes.md#r376) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-client.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1092 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1093)

### op1094

**缓存授权过期后按原授权编号续签，失败禁止回退** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryDownloads`](shared.md#fn664) → [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/items/{itemId}/download-grants/{grantId}/renew` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.renewDownloadGrant](routes.md#r376) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/business-delivery.spec.mts) · [旧表 1093 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1094) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L179)

### op1095

**按有效的传输授权地址下载归档文件** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryDownloads`](shared.md#fn664) → [`shared.delivery.createDeliveryDownloads.downloadItem`](shared.md#fn666) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 anchor

[入口](../../apps/web/lib/delivery-download.ts) L3 · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1094 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1095)

[原生消费 · 静态 L3](../../apps/web/lib/delivery-download.ts#L3)

delivery-client.ts 核对条目和版本后将授权地址交给浏览器链接。交付用例核对过期前和续签后的文件字节，清单的本地 Blob 不请求该地址。

### op1096

**下载归档清单** · SH-007 · 待验证 · api

[`shared.delivery.fetchDeliveryManifest`](shared.md#fn668) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/manifest` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.getManifest](routes.md#r94) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/delivery-client.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1095 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1096)

### op1097

**按归档编号读取清单并保存实际版本内容** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryDownloads`](shared.md#fn664) → [`shared.delivery.createDeliveryDownloads.downloadManifest`](shared.md#fn667) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/manifest` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.getManifest](routes.md#r94) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/business-fields-shared-delivery.spec.mts) · [旧表 1096 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1097) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L180)

### op1098

**读取归档清单并与归档摘要比对** · SH-007 · 待验证 · api

[`shared.delivery.createDeliveryDownloads`](shared.md#fn664) → [`shared.delivery.createDeliveryDownloads.downloadManifest`](shared.md#fn667) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/deliveries/{archiveId}/manifest` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DeliveryController.getManifest](routes.md#r94) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/delivery.spec.mts) · [旧表 1097 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1098)

### op1099

**读取图鉴条目供页面筛选** · SH-002 · 待验证 · api

[`shared.gallery.listGalleryEntries`](shared.md#fn690) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listEntries](routes.md#r53) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1098 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1099)

### op1100

**查询风格模板** · SH-006 · 待验证 · api

[`shared.gallery.listGalleryTemplates`](shared.md#fn692) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates?includeRetired=true` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listTemplates](routes.md#r59) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1099 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1100)

### op1101

**创建工作台风格模板** · SH-006 · 待验证 · api

[`shared.gallery.createGalleryTemplate`](shared.md#fn689) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.createTemplate](routes.md#r319) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1100 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1101)

### op1102

**按版本更新风格模板** · SH-006 · 待验证 · api

[`shared.gallery.updateGalleryTemplate`](shared.md#fn696) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates/{templateId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.updateTemplate](routes.md#r321) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1101 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1102)

### op1103

**停用风格模板** · SH-006 · 待验证 · api

[`shared.gallery.retireGalleryTemplate`](shared.md#fn695) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/templates/{templateId}/retire` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.retireTemplate](routes.md#r320) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1102 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1103)

### op1104

**读取项目历史成片** · SH-002 · 待验证 · api

[`shared.gallery.listHistoryClips`](shared.md#fn693) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listClips](routes.md#r56) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1103 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1104)

### op1105

**删除选中历史成片** · SH-002 · 待验证 · api

[`shared.gallery.changeHistoryClip`](shared.md#fn687) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips/{clipId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.deleteClip](routes.md#r316) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery-project.spec.mts) · [旧表 1104 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1105)

### op1106

**恢复历史成片** · SH-002 · 待验证 · api

[`shared.gallery.changeHistoryClip`](shared.md#fn687) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/history-clips/{clipId}/restore` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.restoreClip](routes.md#r317) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1105 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1106)

### op1107

**查询项目风格任务** · SH-003 · 待验证 · api

[`shared.gallery.listGalleryTasks`](shared.md#fn691) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.listTasks](routes.md#r57) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1106 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1107)

### op1108

**使用选定风格创建任务** · SH-003 · 待验证 · api

[`shared.gallery.createGalleryTask`](shared.md#fn688) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.createTask](routes.md#r318) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1107 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1108)

### op1109

**回读风格任务及来源快照** · SH-003 · 待验证 · api

[`shared.gallery.readGalleryTask`](shared.md#fn694) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/cy/gallery/projects/{projectId}/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GalleryController.readTask](routes.md#r58) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/gallery-state.ts) · [用例](../../apps/web/test/gallery.spec.mts) · [旧表 1108 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1109)

### op1110

**根据本地文件构建摘要清单** · SH-002 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1109 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1110)

仅在浏览器计算所选文件摘要，目录比对和素材上传分别登记。

### op1111

**读取项目素材库条目** · SH-002 · 待验证 · api

[`shared.library.listLibraryItems`](shared.md#fn713) · `GET /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/items` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.listItems](routes.md#r154) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useLibraryData.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1110 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1111)

### op1112

**按本地摘要比对远端目录** · SH-002 · 待验证 · api

[`shared.library.compareLibraryFiles`](shared.md#fn710) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/compare` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.compareSelection](routes.md#r503) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1111 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1112)

### op1113

**上传所选素材文件** · SH-002 · 待验证 · api

[`shared.library.uploadLibraryFile`](shared.md#fn716) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/items` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.uploadItem](routes.md#r502) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1112 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1113)

### op1114

**从项目素材库移除文件** · SH-002 · 待验证 · api

[`shared.library.deleteLibraryItem`](shared.md#fn711) · `DELETE /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/items/{itemId}` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.deleteItem](routes.md#r5) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useLibraryData.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1113 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1114)

### op1115

**预留自动选镜素材** · SH-002 · 待验证 · api

[`shared.library.prepareLibrarySelection`](shared.md#fn714) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/prepare` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.prepareSelection](routes.md#r506) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/selection-model.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1114 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1115)

### op1116

**提交自动选镜预留** · SH-002 · 待验证 · api

[`shared.library.transitionLibraryJob`](shared.md#fn715) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/jobs/{jobId}/commit` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.commitJob](routes.md#r505) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useSelectionController.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1115 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1116)

### op1117

**取消自动选镜预留** · SH-002 · 待验证 · api

[`shared.library.transitionLibraryJob`](shared.md#fn715) · `POST /api/cy/library/{workspaceId}/workbenches/cy/projects/{projectId}/library/selection/jobs/{jobId}/cancel` · [BFF](../../apps/web/app/api/cy/library/[...path]/route.ts)

[LibraryController.cancelJob](routes.md#r504) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/library/useSelectionController.ts) · [用例](../../apps/web/test/cy-002-library.spec.mts) · [旧表 1116 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1117)

### op1118

**保存对标资料** · SH-002 · 待验证 · api

[`shared.referenceEntry.saveReference`](shared.md#fn782) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[CatalogReferenceController.create](routes.md#r260) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/reference/ReferenceEntry.tsx) · [用例](../../apps/web/test/reference-entry.spec.mts) · [旧表 1117 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1118) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L181)

### op1119

**读取本人对标资料** · SH-002 · 待验证 · api

[`shared.referenceEntry.readReference`](shared.md#fn779) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/reference` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[CatalogReferenceController.read](routes.md#r29) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/reference/ReferenceEntry.tsx) · [用例](../../apps/web/test/reference-entry.spec.mts) · [旧表 1118 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1119) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L182)

### op1120

**提交或查回对标分析** · SH-002 · 待验证 · api

[`shared.referenceAnalysis.analyzeReference`](shared.md#fn764) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/analysis` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[CatalogReferenceController.analyze](routes.md#r252) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/analyze/ReferenceAnalysis.tsx) · [用例](../../apps/web/test/sh-ref-analyze.spec.mts) · [旧表 1119 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1120) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L183)

### op1121

**列出本人素材目录** · SH-002 · 待验证 · api

[`shared.assetCatalog.list`](shared.md#fn627) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.read](routes.md#r27) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1120 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1121) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L184)

### op1122

**查看本人素材版本** · SH-002 · 待验证 · api

[`shared.assetCatalog.detail`](shared.md#fn625) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.read](routes.md#r28) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1121 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1122) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L185)

### op1123

**保存固定版本到个人库** · SH-002 · 待验证 · api

[`shared.assetCatalog.save`](shared.md#fn631) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r259) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1122 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1123) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L186)

### op1124

**移除本人条目** · SH-002 · 待验证 · api

[`shared.assetCatalog.remove`](shared.md#fn630) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/remove` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r256) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1123 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1124) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L187)

### op1125

**将指定版本选入目标项目** · SH-002 · 待验证 · api

[`shared.assetCatalog.select`](shared.md#fn632) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/select` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r257) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1124 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1125) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L188)

### op1126

**创建所选文件上传意图** · SH-002 · 待验证 · api

[`shared.fileIntake.mountFileIntake`](shared.md#fn686) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Actions.tsx) · [用例](../../apps/web/test/file-intake.spec.mts) · [旧表 1125 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1126) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L189)

### op1127

**核对上传状态后重试** · SH-002 · 待验证 · api

[`shared.fileIntake.mountFileIntake`](shared.md#fn686) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/uploads/{uploadId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.getUpload](routes.md#r91) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Actions.tsx) · [用例](../../apps/web/test/file-intake.spec.mts) · [旧表 1126 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1127) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L190)

### op1128

**签发分片上传授权** · SH-002 · 待验证 · api

[`shared.fileIntake.mountFileIntake`](shared.md#fn686) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/uploads/{uploadId}/grant` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.renewUploadGrant](routes.md#r373) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Actions.tsx) · [用例](../../apps/web/test/file-intake.spec.mts) · [旧表 1127 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1128) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L191)

### op1129

**确认文件上传完成** · SH-002 · 待验证 · api

[`shared.fileIntake.mountFileIntake`](shared.md#fn686) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Actions.tsx) · [用例](../../apps/web/test/file-intake.spec.mts) · [旧表 1128 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1129) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L192)

### op1130

**公开本人指定版本** · SH-002 · 待验证 · api

[`shared.assetCatalog.publish`](shared.md#fn628) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/publish` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r254) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1129 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1130) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L193)

### op1131

**撤回本人发布** · SH-002 · 待验证 · api

[`shared.assetCatalog.withdraw`](shared.md#fn634) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/withdraw` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r258) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1130 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1131) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L194)

### op1132

**将公开版本加入个人库** · SH-002 · 待验证 · api

[`shared.assetCatalog.collect`](shared.md#fn622) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/collect` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r253) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1131 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1132) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L195)

### op1133

**申请指定用途的短期读取授权** · SH-002 · 待验证 · api

[`shared.assetCatalog.read`](shared.md#fn629) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetCatalogController.write](routes.md#r255) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/asset-catalog/Catalog.tsx) · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1132 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1133) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L196)

### op1134

**打开素材目录短期下载授权** · SH-002 · 待验证 · api

[`shared.assetCatalog.read`](shared.md#fn629) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/asset-catalog/Publish.tsx) L30 · [用例](../../apps/web/test/asset-catalog.spec.mts) · [旧表 1133 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1134)

[原生消费 · 静态 L30](../../apps/web/app/asset-catalog/Publish.tsx#L30)

点击下载文件后浏览器在新窗口读取刚签发的固定版本，签发操作单独登记。

### op1135

**读取本人素材与引用** · SH-002 · 待验证 · api

[`shared.personalAssets.listPersonalAssets`](shared.md#fn733) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.list](routes.md#r79) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1134 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1135) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L197)

### op1136

**导入个人素材包** · SH-002 · 待验证 · api

[`shared.personalAssets.importPersonalAssets`](shared.md#fn732) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/import` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.importPackage](routes.md#r353) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1135 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1136) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L198)

### op1137

**创建个人文字素材** · SH-002 · 待验证 · api

[`shared.personalAssets.createPersonalText`](shared.md#fn728) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.createEntry](routes.md#r346) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1136 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1137) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L199)

### op1138

**编辑个人素材信息** · SH-002 · 待验证 · api

[`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.updateEntry](routes.md#r351) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1137 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1138) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L200)

### op1139

**删除个人素材条目** · SH-002 · 待验证 · api

[`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.deleteEntry](routes.md#r347) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1138 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1139) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L201)

### op1140

**同步选中条目** · SH-002 · 待验证 · api

[`shared.personalAssets.syncPersonalEntries`](shared.md#fn736) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/sync` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.sync](routes.md#r355) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1139 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1140) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L202)

### op1141

**核对个人素材同步回执** · SH-002 · 待验证 · api

[`shared.personalAssets.reconcilePersonalAssets`](shared.md#fn735) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.reconcile](routes.md#r354) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1140 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1141)

### op1142

**添加个人素材引用** · SH-002 · 待验证 · api

[`shared.personalAssets.addPersonalReference`](shared.md#fn727) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.createReference](routes.md#r349) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1141 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1142) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L203)

### op1143

**移除指定素材引用** · SH-002 · 待验证 · api

[`shared.personalAssets.deletePersonalReference`](shared.md#fn730) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/references/{referenceId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.deleteReference](routes.md#r350) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1142 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1143) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L204)

### op1144

**申请素材版本预览授权** · SH-002 · 待验证 · api

[`shared.personalAssets.readPersonalGrant`](shared.md#fn734) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.readGrant](routes.md#r348) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-previews.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1143 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1144) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L205)

### op1145

**导出个人素材包** · SH-002 · 待验证 · api

[`shared.personalAssets.exportPersonalAssets`](shared.md#fn731) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/export` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.exportPackage](routes.md#r352) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1144 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1145) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L206)

### op1146

**按条目批量加载预览并比对版本** · SH-002 · 待验证 · api

[`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.readGrant](routes.md#r348) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1145 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1146) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L207)

### op1147

**个人视频授权预览** · SH-002 · 待验证 · api

[`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/personal-assets/PersonalAssetPreview.tsx) L21 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1146 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1147)

[原生消费 · 静态 L21](../../apps/web/app/workbench/personal-assets/PersonalAssetPreview.tsx#L21)

同源 POST 签发另列。loadEntryPreviews 核对条目和版本后，PersonalAssetPreview 第 17 行写入 common.src。第 21 行的 video 在第 22 行展开属性并 GET。

### op1148

**个人音频授权播放与版本隔离** · SH-002 · 待验证 · api

[`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/personal-assets/PersonalAssetPreview.tsx) L33 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1147 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1148)

[原生消费 · 静态 L33](../../apps/web/app/workbench/personal-assets/PersonalAssetPreview.tsx#L33)

同源 POST 签发另列。loadEntryPreviews 仅保留匹配条目的 preview grant，第 17 行写入 common.src，第 33 行展开到原生 audio 并 GET，错版显示错误。

### op1149

**个人图片授权预览** · SH-002 · 待验证 · api

[`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/personal-assets/PersonalAssetPreview.tsx) L36 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1148 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1149)

[原生消费 · 静态 L36](../../apps/web/app/workbench/personal-assets/PersonalAssetPreview.tsx#L36)

同源 POST 签发另列。loadEntryPreviews 核对条目和版本后，第 17 行写入 common.src。第 36 行的 img 在第 37 行展开属性并 GET。

### op1150

**读取提示词分类** · SH-006 · 待验证 · api

[`shared.prompts.listPromptCategories`](shared.md#fn757) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listCategories](routes.md#r198) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-categories.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1149 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1150) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L208)

### op1151

**新增提示词分类** · SH-006 · 待验证 · api

[`shared.prompts.createPromptCategory`](shared.md#fn753) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.createCategory](routes.md#r579) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-categories.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1150 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1151) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L209)

### op1152

**修改提示词分类** · SH-006 · 待验证 · api

[`shared.prompts.updatePromptCategory`](shared.md#fn761) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories/{code}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.updateCategoryAlias](routes.md#r581) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-categories.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1151 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1152) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L210)

### op1153

**检索提示词** · SH-006 · 待验证 · api

[`shared.prompts.listPromptEntries`](shared.md#fn758) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts?page={page}&pageSize={pageSize}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listPrompts](routes.md#r196) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1152 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1153) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L211)

关键词 keyword、分类 category 和可重复 tags 按需附加在分页参数之前。

### op1154

**创建提示词** · SH-006 · 待验证 · api

[`shared.prompts.createPromptEntry`](shared.md#fn754) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.createPrompt](routes.md#r575) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1153 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1154) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L212)

### op1155

**按版本编辑提示词** · SH-006 · 待验证 · api

[`shared.prompts.updatePromptEntry`](shared.md#fn762) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/{promptId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.updatePromptAlias](routes.md#r578) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1154 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1155) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L213)

### op1156

**删除提示词** · SH-006 · 待验证 · api

[`shared.prompts.deletePromptEntry`](shared.md#fn756) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/{promptId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.deletePromptAlias](routes.md#r576) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1155 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1156) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L214)

### op1157

**保存带参数的提示词引用** · SH-006 · 待验证 · api

[`shared.prompts.createPromptReference`](shared.md#fn755) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/{promptId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.createReference](routes.md#r577) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-references.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1156 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1157) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L215)

### op1158

**列出提示词引用快照** · SH-006 · 待验证 · api

[`shared.prompts.listPromptReferences`](shared.md#fn759) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listReferences](routes.md#r199) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-references.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1157 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1158) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L216)

### op1159

**读回提示词快照** · SH-006 · 待验证 · api

[`shared.prompts.readPromptReference`](shared.md#fn760) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/references/{referenceId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.readReference](routes.md#r200) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-references.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 1158 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1159) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L217)

### op1160

**读取授权资料目录** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/bundles/use-resources.ts) · [用例](../../apps/web/test/bundle-publish.spec.mts) · [旧表 1159 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1160)

### op1161

**读取资料条目及版本** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/bundles/use-resources.ts) · [用例](../../apps/web/test/bundle-publish.spec.mts) · [旧表 1160 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1161)

### op1162

**复制资料为个人副本** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.copy`](shared.md#fn658) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}/copy` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.copy](routes.md#r282) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/bundles/use-resources.ts) · [用例](../../apps/web/test/bundle-publish.spec.mts) · [旧表 1161 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1162)

### op1163

**复制预设到个人目录并核对原件仍只读** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.copy`](shared.md#fn658) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}/copy` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.copy](routes.md#r282) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/bundles/use-resources.ts) · [用例](../../apps/web/test/business-fields-shared-bundles.spec.mts) · [旧表 1162 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1163) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L218)

### op1164

**修改并保存个人副本** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.save`](shared.md#fn662) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}/save` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.save](routes.md#r283) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/bundles/use-resources.ts) · [用例](../../apps/web/test/bundle-publish.spec.mts) · [旧表 1163 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1164)

### op1165

**按副本修订号改名，保留提示词和零值参数** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.save`](shared.md#fn662) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}/save` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.save](routes.md#r283) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/bundles/use-resources.ts) · [用例](../../apps/web/test/business-fields-shared-bundles.spec.mts) · [旧表 1164 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1165) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L219)

### op1166

**按资料键加载媒体** · SH-002 / SH-006 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/workbench/bundles/BundleShelf.tsx) · [用例](../../apps/web/test/bundle-publish.spec.mts) · [旧表 1165 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1166)

工厂生成同源地址，浏览器媒体控件读取，测试含范围读取与撤回后拒绝。

### op1167

**浏览器按资料键预览图片、音频与视频** · SH-002 / SH-006 · 边界 · local

[入口](../../apps/web/app/workbench/bundles/BundleShelf.tsx) · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1166 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1167)

shared.bundles.bundleClient.mediaURL 构造同源 GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/bundles/{id}/media/{key}，浏览器按类型加载，服务端核验授权和媒体键。

### op1168

**切换资料时更新浏览器媒体下载链接** · SH-002 / SH-006 · 边界 · local

[入口](../../apps/web/app/workbench/bundles/BundleShelf.tsx) · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1167 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1168)

下载链接使用 shared.bundles.bundleClient.mediaURL 返回的同源 /bundles/{id}/media/{key}，download 取当前媒体键。用例核对地址与文件名，授权及范围读取另计。

### op1169

**列出资料发布批次** · SH-006 · 待验证 · api

[`shared.bundleAdmin.listBatches`](shared.md#fn652) · `GET /admin/bundles/api` · [BFF](../../apps/web/app/admin/bundles/api/[[...path]]/route.ts)

[BundleController.history](routes.md#r11) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/admin/bundles/use-bundles.ts) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1168 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1169)

### op1170

**查询生效批次报告** · SH-006 · 待验证 · api

[`shared.bundleAdmin.detail`](shared.md#fn651) · `GET /admin/bundles/api/{release}` · [BFF](../../apps/web/app/admin/bundles/api/[[...path]]/route.ts)

[BundleController.report](routes.md#r12) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/admin/bundles/use-bundles.ts) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1169 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1170)

### op1171

**预检资料发布批次** · SH-006 · 待验证 · api

[`shared.bundleAdmin.preview`](shared.md#fn653) · `POST /admin/bundles/api/preflight` · [BFF](../../apps/web/app/admin/bundles/api/[[...path]]/route.ts)

[BundleController.preflight](routes.md#r233) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/admin/bundles/use-bundles.ts) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1170 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1171)

### op1172

**按预检摘要确认发布** · SH-006 · 待验证 · api

[`shared.bundleAdmin.publish`](shared.md#fn654) · `POST /admin/bundles/api/publish` · [BFF](../../apps/web/app/admin/bundles/api/[[...path]]/route.ts)

[BundleController.publish](routes.md#r234) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/admin/bundles/use-bundles.ts) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1171 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1172)

### op1173

**撤回生效批次** · SH-006 · 待验证 · api

[`shared.bundleAdmin.withdraw`](shared.md#fn655) · `POST /admin/bundles/api/{release}/withdraw` · [BFF](../../apps/web/app/admin/bundles/api/[[...path]]/route.ts)

[BundleController.withdraw](routes.md#r232) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/admin/bundles/use-bundles.ts) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1172 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1173)

### op1174

**代理授权上传分片** · SH-002 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}&partNumber={partNumber}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/edit-revision-client.ts) · [用例](../../apps/web/test/w7-upload-stream.test.mts) · [旧表 1173 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1174)

有查询串时追加 &partNumber，无查询串时用 ?partNumber。

### op1175

**申请直传分片目标** · SH-002 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/edit-revision-client.ts) · [用例](../../apps/web/test/w7-upload-stream.test.mts) · [旧表 1174 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1175)

在直传授权查询串追加分片号，申请本片上传地址。

### op1176

**直传分片并禁止覆盖** · SH-002 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/edit-revision-client.ts) · [用例](../../apps/web/test/w7-upload-stream.test.mts) · [旧表 1175 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1176)

使用 prepare 返回的 direct.url，禁止覆盖，已存在时仍需确认。

### op1177

**确认分片并核对摘要** · SH-002 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/edit-revision-client.ts) · [用例](../../apps/web/test/w7-upload-stream.test.mts) · [旧表 1176 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1177)

向原授权地址确认分片编号、长度与摘要。

### op1178

**联调读取样片列表** · SH-002 · 待验证 · api

[`shared.integration.loadAssetPanel`](shared.md#fn705) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/integration/useIntegrationAssets.ts) · [用例](../../apps/web/test/ui-integration-foundation.spec.mts) · [旧表 1177 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1178)

### op1179

**联调读取首项版本详情** · SH-002 · 待验证 · api

[`shared.integration.loadAssetPanel`](shared.md#fn705) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/assets/{assetId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.getAsset](routes.md#r90) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/integration/useIntegrationAssets.ts) · [用例](../../apps/web/test/ui-integration-foundation.spec.mts) · [旧表 1178 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1179)

### op1180

**联调按一次授权创建任务** · SH-003 · 待验证 · api

[`shared.integration.createTask`](shared.md#fn704) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TaskController.createTask](routes.md#r564) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/integration/useIntegrationTaskFlow.ts) · [用例](../../apps/web/test/ui-integration-foundation-flow.spec.mts) · [旧表 1179 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1180)

重复点击只提交一次，503 后手动重试沿用原意图与授权。

### op1181

**同一任务手动重试复用意图，切换项目后丢弃** · SH-003 · 边界 · local

[入口](../../apps/web/app/workbench/integration/useIntegrationTaskFlow.ts) · [用例](../../apps/web/test/ui-integration-foundation-flow.spec.mts) · [旧表 1180 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1181)

shared.integration.newTaskCreateIntent。生成本地意图，创建与对账的请求分别登记。

### op1182

**联调重查任务并对账** · SH-003 · 待验证 · api

[`shared.integration.reconcileTask`](shared.md#fn708) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects/{projectId}/tasks/{taskId}/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TaskController.reconcileTask](routes.md#r568) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/integration/useIntegrationTaskFlow.ts) · [用例](../../apps/web/test/ui-integration-foundation-flow.spec.mts) · [旧表 1181 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1182)

对账失败保留原任务，只重发对账。切换项目中止旧请求，不取消服务端任务。

### op1183

**按任务查询用量账本** · PL-002 · 待验证 · api

[`shared.integration.loadUsageSummary`](shared.md#fn706) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/summary?taskId={taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.summary](routes.md#r208) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/integration/useIntegrationTaskFlow.ts) · [用例](../../apps/web/test/ui-integration-foundation-flow.spec.mts) · [旧表 1182 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1183)

### op1184

**结算后复核用量变化** · PL-002 · 待验证 · api

[`shared.integration.loadUsageSummary`](shared.md#fn706) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/summary?taskId={taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.summary](routes.md#r208) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/integration/SettlementCheck.tsx) · [用例](../../apps/web/test/base-008-integration-settlement.spec.mts) · [旧表 1183 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1184)

### op1185

**释放待核预占** · PL-002 · 待验证 · api

[`shared.budgetReview.submitReview`](shared.md#fn648) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews/{reviewId}/actions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.applyReviewAction](routes.md#r592) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1184 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1185)

### op1186

**批准预占结算** · PL-002 · 待验证 · api

[`shared.budgetReview.submitReview`](shared.md#fn648) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews/{reviewId}/actions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.applyReviewAction](routes.md#r592) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 1185 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1186)

### op1187

**冲正已结算实扣** · PL-002 · 待验证 · api

[`shared.budgetReview.submitReview`](shared.md#fn648) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/reviews/{reviewId}/actions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.applyReviewAction](routes.md#r592) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-live.spec.mts) · [旧表 1186 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1187)

### op1188

**按游标续读用量明细** · PL-002 · 待验证 · api

[`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/summary?pageSize=20&cursor={cursor}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.summary](routes.md#r208) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsageSection.tsx) · [用例](../../apps/web/test/qa-budget-review-summary.spec.mts) · [旧表 1187 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1188)

保留不透明游标，工作台切换时丢弃旧分页。

### op1189

**改密前读取当前会话** · PL-001 · 边界 · server

[入口](../../apps/web/app/change-password/page.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1188 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1189)

改密页用会话 Cookie 请求 GET /api/auth/get-session，未登录不能改密。

### op1190

**首屏核对账号与工作台入口** · PL-001 · 边界 · server

[入口](../../apps/web/app/workbench/page.tsx) · [用例](../../apps/web/test/permissions.spec.mts) · [旧表 1189 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1190)

loadWorkbench 调用 readWorkbenchIdentity，通过 GET /v1/workbench 核验会话与受保护入口。

### op1191

**首屏加载空间目录** · PL-001 · 边界 · server

[入口](../../apps/web/app/workbench/page.tsx) · [用例](../../apps/web/test/permissions.spec.mts) · [旧表 1190 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1191)

loadWorkspaceList 通过 GET /v1/workbench/workbenches 读取当前账号获准进入的空间。

### op1192

**服务端读取授权项目列表与角色** · SH-001 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/page.tsx) · [用例](../../apps/web/test/permissions.spec.mts) · [旧表 1191 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1192)

loadWorkbenchContext 校验空间与工作台后 GET /v1/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects，从集合取得项目与角色，不调用单项目 GET 或 PATCH。

### op1193

**联调页校验当前身份** · PL-001 · 边界 · server

[入口](../../apps/web/app/workbench/integration/page.tsx) · [用例](../../apps/web/test/ui-integration-foundation.spec.mts) · [旧表 1192 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1193)

loadIntegrationIdentity 调用 readWorkbenchIdentity，通过 GET /v1/workbench 核验当前用户。

### op1194

**联调页读取可用工作空间** · PL-001 · 边界 · server

[入口](../../apps/web/app/workbench/integration/page.tsx) · [用例](../../apps/web/test/ui-integration-foundation.spec.mts) · [旧表 1193 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1194)

loadIntegrationWorkspaces 调用 readWorkbenchList，通过 GET /v1/workbench/workbenches 读取获准范围。

### op1195

**管理入口校验可管理空间** · PL-001 · 边界 · server

[入口](../../apps/web/app/workbench/admin/page.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 1194 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1195)

loadWorkspaceList 通过 GET /v1/workbench/workbenches 筛选当前用户可管理的工作台。

### op1196

**校验模型设置页身份及空间范围** · SH-004 · 边界 · server

[入口](../../apps/web/app/workbench/settings/models/page.tsx) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1195 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1196)

loadWorkbench 调用 readWorkbenchIdentity，通过 GET /v1/workbench 核验平台身份，loadWorkspaceList 通过 GET /v1/workbench/workbenches 限定空间。

### op1197

**校验工作台模型配置访问权** · SH-004 · 边界 · server

[入口](../../apps/web/app/workbench/settings/models/page.tsx) · [用例](../../apps/web/test/sh-004-models.spec.mts) · [旧表 1196 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1197)

loadWorkbenchAccess 经 loadWorkbenchContext 校验开通关系后 GET /v1/workbench/workspaces/{workspaceId}/workbenches/{workbench}/projects，按工作台角色决定配置权限。

### op1198

**核验资料发布管理员身份** · SH-006 · 边界 · server

[入口](../../apps/web/app/admin/bundles/page.tsx) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1197 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1198)

loadWorkbench 调用 readWorkbenchIdentity，通过 GET /v1/workbench 核验平台管理员身份。

### op1199

**加载资料发布页授权空间** · SH-006 · 边界 · server

[入口](../../apps/web/app/admin/bundles/page.tsx) · [用例](../../apps/web/test/bundle-admin.spec.mts) · [旧表 1198 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1199)

loadWorkspaceList 通过 GET /v1/workbench/workbenches 加载管理员可见空间。

### op1200

**读取空间与平台管理员目录** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Directory.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1199 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1200)

Directory 通过 read 请求 GET /v1/admin/role-spaces，仅读取当前会话可见的目录。

### op1201

**新建工作空间** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Directory.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1200 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1201)

account 通过 POST /v1/admin/role-spaces 提交空间名称，服务端检查平台权限。

### op1202

**任命平台管理员** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Directory.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1201 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1202)

account 通过 POST /v1/admin/platform-admins 按账号邮箱任命，服务端检查平台权限。

### op1203

**撤权前按邮箱查找账号** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Directory.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1202 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1203)

account 先 POST /v1/admin/role-spaces/lookup 查找邮箱，失败时不执行撤权。

### op1204

**撤销平台管理员** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Directory.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1203 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1204)

account 按查得的用户编号 DELETE /v1/admin/platform-admins/{userId}，仅平台管理员可操作。

### op1205

**拒绝撤销最后一名有效平台管理员** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Directory.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1204 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1205)

account 按查得的用户编号 DELETE /v1/admin/platform-admins/{userId}，禁止移除最后一名有效平台管理员。

### op1206

**管理员创建账号** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/CreateAccount.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1205 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1206)

createAccount 核对确认密码后 POST /v1/admin/users，服务端检查管理员权限。

### op1207

**查询空间工作台开通状态与成员授权** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Space.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1206 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1207)

Space 调用 read 请求 GET /v1/workspaces/{workspaceId}/roles，仅展示当前空间授权。

### op1208

**为成员分配角色前查找账号** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Opening.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1207 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1208)

assign 在未指定 userId 时 POST /v1/admin/role-spaces/lookup，查找失败停止分配。

### op1209

**分配工作台角色** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Opening.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1208 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1209)

assign 通过 POST /v1/workspaces/{workspaceId}/roles/assign 提交成员、角色和工作台开通编号。

### op1210

**移除成员授权** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Opening.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1209 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1210)

assign 通过 POST /v1/workspaces/{workspaceId}/roles/assign 提交 role 为 null，限定本次开通。

### op1211

**开通工作台** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Opening.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1210 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1211)

change 通过 POST /v1/workspaces/{workspaceId}/roles/opening 提交工作台及空开通编号。

### op1212

**关闭工作台** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/Opening.tsx) · [用例](../../apps/web/test/sh-roles.spec.mts) · [旧表 1211 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1212)

change 通过 POST /v1/workspaces/{workspaceId}/roles/opening 提交现有开通编号，避免误关新开通。

### op1213

**读取待审核密码重置申请** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/ResetRequests.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1212 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1213)

ResetRequests 通过 read 请求 GET /v1/admin/password-reset-requests，仅管理员可见。

### op1214

**批准并生成一次性重置链接** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/ResetDecision.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1213 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1214)

reviewReset 通过 POST /v1/admin/password-reset-requests/{requestId}/approve 审核，链接只显示一次。

### op1215

**拒绝密码重置申请** · PL-001 · 边界 · server

[入口](../../apps/web/app/admin/roles/ResetDecision.tsx) · [用例](../../apps/web/test/identity.spec.mts) · [旧表 1214 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1215)

reviewReset 通过 POST /v1/admin/password-reset-requests/{requestId}/reject 拒绝指定申请。

### op1216

**核验预算变更对象的成员角色与工作台范围** · PL-002 · 边界 · server

[入口](../../apps/web/app/admin/roles/WorkflowBudget.tsx) · [用例](../../apps/web/test/sh-workflow-budget.spec.mts) · [旧表 1215 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1216)

authorized 通过 GET /v1/workspaces/{workspaceId}/roles 核对成员与工作台授权，另由 managesBudget 核验开通编号。

### op1217

**查询预算账户上限** · PL-002 · 边界 · server

[入口](../../apps/web/app/admin/roles/WorkflowBudget.tsx) · [用例](../../apps/web/test/sh-workflow-budget.spec.mts) · [旧表 1216 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1217)

loadLimits 通过 GET /v1/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/summary?userId={userId}&model={model} 读取被授权成员的账户上限。

### op1218

**开通费用额度** · PL-002 · 边界 · server

[入口](../../apps/web/app/admin/roles/WorkflowBudget.tsx) · [用例](../../apps/web/test/sh-workflow-budget.spec.mts) · [旧表 1217 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1218)

openingBudgetRequest 构造 PUT /v1/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/budgets，绑定开通编号和 createOnly，以费用单位创建账户。

### op1219

**开通计算时长额度** · PL-002 · 边界 · server

[入口](../../apps/web/app/admin/roles/WorkflowBudget.tsx) · [用例](../../apps/web/test/sh-workflow-budget.spec.mts) · [旧表 1218 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1219)

openingBudgetRequest 构造 PUT /v1/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/budgets，绑定开通编号和 createOnly，以计算时长单位创建账户。

### op1220

**发布工作流计价规则** · PL-002 · 边界 · server

[入口](../../apps/web/app/admin/roles/WorkflowBudget.tsx) · [用例](../../apps/web/test/sh-workflow-budget.spec.mts) · [旧表 1219 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1220)

publish 通过 POST /v1/workbench/workspaces/{workspaceId}/workbenches/{workbench}/usage/pricing-rules 提交费用和时长两项规则，须先开通两个账户。

### op1221

**读取定价模型目录** · SH-004 · 边界 · server

[入口](../../apps/web/app/admin/prices/page.tsx) · [用例](../../apps/web/test/ui-admin-bundles-prices.spec.mts) · [旧表 1220 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1221)

估价页通过 read 请求 GET /v1/platform/models/admin/profiles，限定管理员可见档案。

### op1222

**读取模型历史估价** · SH-004 · 边界 · server

[入口](../../apps/web/app/admin/prices/page.tsx) · [用例](../../apps/web/test/ui-admin-bundles-prices.spec.mts) · [旧表 1221 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1222)

估价页通过 read 请求 GET /v1/platform/models/admin/prices?profileKey={profileKey}，只读取所选档案。

### op1223

**保存视频估价新版本** · SH-004 · 边界 · server

[入口](../../apps/web/app/admin/prices/PriceEditor.tsx) · [用例](../../apps/web/test/ui-admin-bundles-prices.spec.mts) · [旧表 1222 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1223)

saveEstimate 通过 POST /v1/platform/models/admin/prices 提交价格及预期档案版本，核对返回版本。

### op1224

**停用视频估价** · SH-004 · 边界 · server

[入口](../../apps/web/app/admin/prices/PriceEditor.tsx) · [用例](../../apps/web/test/ui-admin-bundles-prices.spec.mts) · [旧表 1223 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1224)

saveEstimate 通过 POST /v1/platform/models/admin/prices 发布 enabled 为 false 的新版本，冲突后需重新核对。

### op1225

**解析会话响应并核对账号切换** · PL-001 · 边界 · local

[入口](../../apps/web/app/workbench/use-session-revalidation.ts) · [用例](../../apps/web/test/ui-ux-shell-identity.spec.mts) · [旧表 1224 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1225)

共享 identity 仅解析响应，网络读取登记在 workspace。

### op1226

**按已签发授权触发浏览器文件下载** · SH-007 · 边界 · local

[入口](../../apps/web/lib/delivery-client.ts) · [用例](../../apps/web/test/business-delivery.spec.mts) · [旧表 1225 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1226)

shared.delivery.createDeliveryDownloads.downloadItem。有效授权直接复用，连点不重复触发，取消后不使用缓存或迟到的授权。

### op1227

**清除缓存后再次下载同版素材重新签发授权** · SH-007 · 边界 · local

[入口](../../apps/web/lib/delivery-archives-state.ts) · [用例](../../apps/web/test/business-fields-shared-delivery.spec.mts) · [旧表 1226 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1227)

shared.delivery.createDeliveryDownloads.clearGrants。实测下载工厂显式清缓存后再次签发。补传成功调用清理的页面衔接尚无携带旧缓存的联合用例。

### op1228

**比对清单摘要后保存本地清单** · SH-007 · 边界 · local

[入口](../../apps/web/lib/delivery-client.ts) · [用例](../../apps/web/test/business-delivery.spec.mts) · [旧表 1227 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1228)

shared.delivery.createDeliveryDownloads.downloadManifest。仅当响应摘要匹配时将 manifest 保存为按归档日期命名的 JSON，取消后不触发下载。

### op1229

**打开草稿引用当前的短时播放或下载授权链接** · SH-006 / SH-007 · 待验证 · api

[`shared.draft.requestDraftGrant`](shared.md#fn683) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/draft/DraftReferences.tsx) L98 · [用例](../../apps/web/test/business-fields-shared-media.spec.mts) · [旧表 1228 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1229)

[原生消费 · 静态 L98](../../apps/web/app/workbench/draft/DraftReferences.tsx#L98)

requestDraftGrant 向 /playback-grants 或 /download-grants 发起的同源 POST 签发分别登记。两种用途共用同一链接，点击后浏览器在新窗口原生 GET 当前 grant.url，不重复签发。

### op1230

**将个人素材包写入浏览器下载** · SH-002 · 边界 · local

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 1229 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1230)

shared.personalAssets.exportPersonalAssets 返回素材包，triggerBase64Download 在浏览器解码为 Blob 并以回执文件名下载，不再读取远端地址。

### op1231

**读取开通关系核验工作台预算管理权** · PL-002 · 边界 · server

[入口](../../apps/web/app/admin/roles/Opening.tsx) · [用例](../../apps/web/test/sh-workflow-budget.spec.mts) · [旧表 1230 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1231)

managesBudget 通过 GET /v1/workbench/workbenches 核验管理角色并绑定开通编号。

### op1232

**配置计算资源并发与调度** · PL-003 · 边界 · gap

[历史分类 · 明确不做](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · — · [旧表 1231 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1232)

未发现公共前端配置 CPU、GPU 或并发配额的入口，任务提交与用量预算不证明调度配置。

### op1233

**注册扩展并验证版本兼容性** · PL-004 · 边界 · gap

[历史分类 · 明确不做](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · — · [旧表 1232 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1233)

管理页仅调用 fetchAdminExtensions 读取扩展，未发现注册、权限或版本兼容性校验入口。

### op1234

**预检历史工程并生成缺失媒体报告** · PL-006 · 待验证 · api

[`shared.historyImport.preflight`](shared.md#fn700) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/imports/preflight` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImportsController.preflight](routes.md#r323) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/history-import/HistoryImport.tsx) · [用例](../../apps/web/test/history-import.spec.mts) · [旧表 1233 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1234) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L220)

### op1235

**确认导入历史工程** · PL-006 · 待验证 · api

[`shared.historyImport.confirm`](shared.md#fn697) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/imports/confirm` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImportsController.confirm](routes.md#r322) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/history-import/HistoryImport.tsx) · [用例](../../apps/web/test/history-import.spec.mts) · [旧表 1234 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1235) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L221)

### op1236

**回读历史工程导入报告** · PL-006 · 待验证 · api

[`shared.historyImport.getImport`](shared.md#fn698) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/imports/{importId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImportsController.getImport](routes.md#r61) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/history-import/HistoryImport.tsx) · [用例](../../apps/web/test/history-import.spec.mts) · [旧表 1235 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1236) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L222)

### op1237

**跨工作台订阅任务事件与取消任务** · SH-003 · 边界 · gap

[历史分类 · 已有等价实现](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · — · [旧表 1236 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L1237)

公共联调仅创建任务、对账与读用量，中止浏览器请求不取消任务。图鉴任务回读及各台专属取消不证明公共订阅和取消。

## Signatures

### fn614

[`shared.accessGuard.installAccessGuard`](../../apps/web/lib/workbench-access-guard.ts)

```ts
(nativeFetch: Fetch, actor: string, detail: WorkbenchDetail, onLoss: StopAccess) => () => void
```

### fn615

[`shared.admin.adminAccessDenied`](../../apps/web/lib/admin-console-client.ts)

```ts
(error: unknown) => boolean
```

### fn616

[`shared.admin.fetchAdminExtensions`](../../apps/web/lib/admin-console-client.ts)

```ts
(workspaceId: string, workbench: string) => Promise<AdminExtensionView[]>
```

### fn617

[`shared.admin.fetchAdminLogs`](../../apps/web/lib/admin-console-client.ts)

```ts
(workspaceId: string, workbench: string, limit?: number) => Promise<AdminLogRow[]>
```

### fn618

[`shared.admin.fetchAdminSettings`](../../apps/web/lib/admin-console-client.ts)

```ts
(workspaceId: string) => Promise<AdminSettingsPayload>
```

### fn619

[`shared.admin.fetchAdminUsageSummary`](../../apps/web/lib/admin-console-client.ts)

```ts
(workspaceId: string, workbench: string, previous?: AdminUsagePage | undefined, signal?: AbortSignal | undefined) => Promise<AdminUsagePage>
```

### fn620

[`shared.admin.fetchAdminUsers`](../../apps/web/lib/admin-console-client.ts)

```ts
(workspaceId: string) => Promise<AdminUsersPayload>
```

### fn621

[`shared.admin.updateAdminSettings`](../../apps/web/lib/admin-console-client.ts)

```ts
(workspaceId: string, name: string) => Promise<AdminSettingsPayload>
```

### fn622

[`shared.assetCatalog.collect`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) => Promise<CatalogResult<CatalogEntry>>
```

### fn623

[`shared.assetCatalog.createIntent`](../../apps/web/lib/asset-catalog-client.ts)

```ts
() => { for(input: unknown): string; reset(): void; }
```

### fn624

[`shared.assetCatalog.describeEntry`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(entry: CatalogEntry) => string
```

### fn625

[`shared.assetCatalog.detail`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind, id: string, signal: AbortSignal) => Promise<CatalogResult<CatalogEntry>>
```

### fn626

[`shared.assetCatalog.filterEntries`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(entries: CatalogEntry[], query: string) => CatalogEntry[]
```

### fn627

[`shared.assetCatalog.list`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind, signal: AbortSignal, scope?: "private" | "public") => Promise<CatalogResult<CatalogList>>
```

### fn628

[`shared.assetCatalog.publish`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, id: string, input: PublishInput, signal: AbortSignal) => Promise<CatalogResult<CatalogEntry>>
```

### fn629

[`shared.assetCatalog.read`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) => Promise<CatalogResult<{ url: string; expiresAt: string; }>>
```

### fn630

[`shared.assetCatalog.remove`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) => Promise<CatalogResult<string>>
```

### fn631

[`shared.assetCatalog.save`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, input: SaveInput, signal: AbortSignal) => Promise<CatalogResult<CatalogEntry>>
```

### fn632

[`shared.assetCatalog.select`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, id: string, projectId: string, requestId: string, signal: AbortSignal) => Promise<CatalogResult<{ assetId: string; version: string; }>>
```

### fn633

[`shared.assetCatalog.sourceLabel`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(item: CatalogEntry) => string
```

### fn634

[`shared.assetCatalog.withdraw`](../../apps/web/lib/asset-catalog-client.ts)

```ts
(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) => Promise<CatalogResult<string>>
```

### fn635

[`shared.auth.changePassword`](../../apps/web/lib/auth-client.ts)

```ts
(currentPassword: string, newPassword: string) => Promise<Response>
```

### fn636

[`shared.auth.forgotPassword`](../../apps/web/lib/auth-client.ts)

```ts
(email: string) => Promise<Response>
```

### fn637

[`shared.auth.resetPassword`](../../apps/web/lib/auth-client.ts)

```ts
(token: string, newPassword: string) => Promise<Response>
```

### fn638

[`shared.auth.signIn`](../../apps/web/lib/auth-client.ts)

```ts
(email: string, password: string) => Promise<Response>
```

### fn639

[`shared.auth.signOut`](../../apps/web/lib/auth-client.ts)

```ts
() => Promise<Response>
```

### fn640

[`shared.budgetReview.getReview`](../../apps/web/lib/budget-review.ts)

```ts
(scope: Scope, item: { units: string[]; version: number; reviewId: string; taskId: string; projectId: string; userId: string; model: string; reason: string; status: "released" | "reversed" | "review_required" | "reviewed" | "settled"; count: number; }, signal: AbortSignal) => Promise<{ units: string[]; reviewId: string; taskId: string; projectId: string; userId: string; model: string; reason: string; status: "released" | "reversed" | "review_required" | "reviewed" | "settled"; count: number; version: number; rows: { estimatedAmount: UsageAmount; settledAmount: UsageAmount; reversedAmount: UsageAmount; measuredQuantity: UsageAmount; id: string; unit: string; status: string; legacy: boolean; }[]; consistent: boolean; }>
```

### fn641

[`shared.budgetReview.inYuan`](../../apps/web/lib/budget-review.ts)

```ts
(row: { estimatedAmount: UsageAmount; settledAmount: UsageAmount; reversedAmount: UsageAmount; measuredQuantity: UsageAmount; id: string; unit: string; status: string; legacy: boolean; }) => boolean
```

### fn642

[`shared.budgetReview.issueOf`](../../apps/web/lib/budget-review.ts)

```ts
(error: unknown) => Issue
```

### fn643

[`shared.budgetReview.lineText`](../../apps/web/lib/budget-review.ts)

```ts
(row: { estimatedAmount: UsageAmount; settledAmount: UsageAmount; reversedAmount: UsageAmount; measuredQuantity: UsageAmount; id: string; unit: string; status: string; legacy: boolean; }, value: UsageAmount) => string
```

### fn644

[`shared.budgetReview.lineUnit`](../../apps/web/lib/budget-review.ts)

```ts
(row: { estimatedAmount: UsageAmount; settledAmount: UsageAmount; reversedAmount: UsageAmount; measuredQuantity: UsageAmount; id: string; unit: string; status: string; legacy: boolean; }) => string
```

### fn645

[`shared.budgetReview.listReviews`](../../apps/web/lib/budget-review.ts)

```ts
(scope: Scope, all: boolean, signal: AbortSignal, trail?: readonly string[]) => Promise<{ entitlementId: string; name: string; label: string; items: { units: string[]; version: number; reviewId: string; taskId: string; projectId: string; userId: string; model: string; reason: string; status: "released" | "reversed" | "review_required" | "reviewed" | "settled"; count: number; }[]; nextCursor: string | null; trail: readonly string[]; }>
```

### fn646

[`shared.budgetReview.manager`](../../apps/web/lib/budget-review.ts)

```ts
(scope: Scope, signal: AbortSignal) => Promise<{ entitlementId: string; name: string; label: string; }>
```

### fn647

[`shared.budgetReview.prepare`](../../apps/web/lib/budget-review.ts)

```ts
(detail: { units: string[]; reviewId: string; taskId: string; projectId: string; userId: string; model: string; reason: string; status: "released" | "reversed" | "review_required" | "reviewed" | "settled"; count: number; version: number; rows: { estimatedAmount: UsageAmount; settledAmount: UsageAmount; reversedAmount: UsageAmount; measuredQuantity: UsageAmount; id: string; unit: string; status: string; legacy: boolean; }[]; consistent: boolean; }, entitlementId: string, action: "release" | "reverse" | "review" | "settle", form: FormData) => { projectId: string; expectedVersion: number; entitlementId: string; action: "release" | "reverse" | "review" | "settle"; reason: string; basis: string; idempotencyKey: string; amounts: undefined; } | { projectId: string; expectedVersion: number; entitlementId: string; action: "release" | "reverse" | "review" | "settle"; reason: string; basis: string; idempotencyKey: string; amounts: ({ reservationId: string; amountCny: Cny; amount?: never; } | { amountCny?: never; reservationId: string; amount: number; })[]; } | undefined
```

### fn648

[`shared.budgetReview.submitReview`](../../apps/web/lib/budget-review.ts)

```ts
(scope: Scope, detail: { units: string[]; reviewId: string; taskId: string; projectId: string; userId: string; model: string; reason: string; status: "released" | "reversed" | "review_required" | "reviewed" | "settled"; count: number; version: number; rows: { estimatedAmount: UsageAmount; settledAmount: UsageAmount; reversedAmount: UsageAmount; measuredQuantity: UsageAmount; id: string; unit: string; status: string; legacy: boolean; }[]; consistent: boolean; }, intent: Intent, signal: AbortSignal) => Promise<{ replayed: boolean; consistent: boolean; }>
```

### fn649

[`shared.bundleAdmin.BundleFailure`](../../apps/web/lib/bundle-admin.ts)

```ts
typeof BundleFailure
```

### fn650

[`shared.bundleAdmin.canPublish`](../../apps/web/lib/bundle-admin.ts)

```ts
(report: Report) => boolean
```

### fn651

[`shared.bundleAdmin.detail`](../../apps/web/lib/bundle-admin.ts)

```ts
(batch: Batch) => Promise<Report>
```

### fn652

[`shared.bundleAdmin.listBatches`](../../apps/web/lib/bundle-admin.ts)

```ts
() => Promise<Batch[]>
```

### fn653

[`shared.bundleAdmin.preview`](../../apps/web/lib/bundle-admin.ts)

```ts
(release: string) => Promise<Preview>
```

### fn654

[`shared.bundleAdmin.publish`](../../apps/web/lib/bundle-admin.ts)

```ts
(report: Preview) => Promise<"已发布" | "已发布，未重复写入">
```

### fn655

[`shared.bundleAdmin.withdraw`](../../apps/web/lib/bundle-admin.ts)

```ts
(release: string) => Promise<string>
```

### fn656

[`shared.bundles.BundleClientError`](../../apps/web/lib/bundles.ts)

```ts
typeof BundleClientError
```

### fn657

[`shared.bundles.bundleClient`](../../apps/web/lib/bundles.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind) => { list(): Promise<{ items: BundleSummary[]; canWrite: boolean; }>; detail(id: string): Promise<BundleResource>; copy(id: string, requestId: string): Promise<BundleResource>; save(copy: BundleResource, title: string, payload: JsonRecord): Promise<BundleResource>; mediaURL(id: string, key: string): string; }
```

### fn658

[`shared.bundles.bundleClient.copy`](../../apps/web/lib/bundles.ts)

```ts
(id: string, requestId: string) => Promise<BundleResource>
```

### fn659

[`shared.bundles.bundleClient.detail`](../../apps/web/lib/bundles.ts)

```ts
(id: string) => Promise<BundleResource>
```

### fn660

[`shared.bundles.bundleClient.list`](../../apps/web/lib/bundles.ts)

```ts
() => Promise<{ items: BundleSummary[]; canWrite: boolean; }>
```

### fn661

[`shared.bundles.bundleClient.mediaURL`](../../apps/web/lib/bundles.ts)

```ts
(id: string, key: string) => string
```

### fn662

[`shared.bundles.bundleClient.save`](../../apps/web/lib/bundles.ts)

```ts
(copy: BundleResource, title: string, payload: JsonRecord) => Promise<BundleResource>
```

### fn663

[`shared.delivery.createDeliveryArchive`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, input: { archiveDate: string; archiveKey?: string; items: DeliveryItemPayload[]; }) => Promise<DeliveryResult<{ archive: DeliveryArchiveView; reused: boolean; }>>
```

### fn664

[`shared.delivery.createDeliveryDownloads`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, signal: AbortSignal) => { downloadItem: (archiveId: string, item: DownloadItem) => Promise<DownloadResult>; downloadManifest: (archive: Pick<DeliveryArchiveView, "archiveDate" | "id" | "manifestSha256">) => Promise<{ ok: true; data: { manifest: unknown; manifestSha256: string; }; } | { ok: false; message: string; code?: string; } | { readonly ok: false; readonly message: "下载已取消"; } | { readonly ok: false; readonly message: "正在下载，请稍后重试"; } | { readonly ok: false; readonly message: "清单摘要校验不一致，已取消下载。"; }>; clearGrants: () => void; }
```

### fn665

[`shared.delivery.createDeliveryDownloads.clearGrants`](../../apps/web/lib/delivery-client.ts)

```ts
() => void
```

### fn666

[`shared.delivery.createDeliveryDownloads.downloadItem`](../../apps/web/lib/delivery-client.ts)

```ts
(archiveId: string, item: DownloadItem) => Promise<DownloadResult>
```

### fn667

[`shared.delivery.createDeliveryDownloads.downloadManifest`](../../apps/web/lib/delivery-client.ts)

```ts
(archive: Pick<DeliveryArchiveView, "archiveDate" | "id" | "manifestSha256">) => Promise<{ ok: true; data: { manifest: unknown; manifestSha256: string; }; } | { ok: false; message: string; code?: string; } | { readonly ok: false; readonly message: "下载已取消"; } | { readonly ok: false; readonly message: "正在下载，请稍后重试"; } | { readonly ok: false; readonly message: "清单摘要校验不一致，已取消下载。"; }>
```

### fn668

[`shared.delivery.fetchDeliveryManifest`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, archiveId: string, signal?: AbortSignal | undefined) => Promise<DeliveryResult<{ manifest: unknown; manifestSha256: string; }>>
```

### fn669

[`shared.delivery.getDeliveryArchive`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, archiveId: string) => Promise<DeliveryResult<{ archive: DeliveryArchiveView; reused: boolean; }>>
```

### fn670

[`shared.delivery.issueDeliveryGrant`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, archiveId: string, itemId: string, signal?: AbortSignal | undefined) => Promise<DeliveryResult<DeliveryGrantView>>
```

### fn671

[`shared.delivery.listDeliveryArchives`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, date?: string | undefined) => Promise<DeliveryResult<DeliveryArchiveSummaryView[]>>
```

### fn672

[`shared.delivery.renewDeliveryGrant`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, archiveId: string, itemId: string, grantId: string, signal?: AbortSignal | undefined) => Promise<DeliveryResult<DeliveryGrantView>>
```

### fn673

[`shared.delivery.retryDeliveryArchive`](../../apps/web/lib/delivery-client.ts)

```ts
(basePath: string, archiveId: string) => Promise<DeliveryResult<{ archive: DeliveryArchiveView; retriedItemKeys: string[]; }>>
```

### fn674

[`shared.diagnostics.fetchStatus`](../../apps/web/lib/diagnostics-client.ts)

```ts
() => Promise<Response>
```

### fn675

[`shared.diagnostics.requestProbe`](../../apps/web/lib/diagnostics-client.ts)

```ts
(signal: AbortSignal) => Promise<ProbeOutcome>
```

### fn676

[`shared.draft.createDraft`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, input: DraftSaveInput) => Promise<DraftResult<DraftView>>
```

### fn677

[`shared.draft.listDraftAssets`](../../apps/web/lib/draft-client.ts)

```ts
(path: string) => Promise<DraftResult<DraftAssetOption[]>>
```

### fn678

[`shared.draft.listDrafts`](../../apps/web/lib/draft-client.ts)

```ts
(base: string) => Promise<DraftResult<DraftSummaryView[]>>
```

### fn679

[`shared.draft.publishDraft`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string) => Promise<DraftResult<DraftView>>
```

### fn680

[`shared.draft.readDraft`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string) => Promise<DraftResult<DraftView>>
```

### fn681

[`shared.draft.reauthorizeDraft`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string) => Promise<DraftResult<DraftView>>
```

### fn682

[`shared.draft.reconcileDraft`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string) => Promise<DraftResult<DraftReconcileResult>>
```

### fn683

[`shared.draft.requestDraftGrant`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string, kind: DraftGrantKind, referenceId: string) => Promise<DraftResult<DraftGrantView>>
```

### fn684

[`shared.draft.requestDraftRender`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string) => Promise<DraftResult<DraftRenderRequestView>>
```

### fn685

[`shared.draft.saveDraftVersion`](../../apps/web/lib/draft-client.ts)

```ts
(base: string, draftId: string, input: DraftSaveInput) => Promise<DraftResult<DraftView>>
```

### fn686

[`shared.fileIntake.mountFileIntake`](../../apps/web/lib/file-intake/control.ts)

```ts
(root: HTMLElement, scope: Scope, onSaved: () => void) => () => void
```

### fn687

[`shared.gallery.changeHistoryClip`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string, clipId: string, action: "delete" | "restore") => Promise<GalleryResult<GalleryClipView>>
```

### fn688

[`shared.gallery.createGalleryTask`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string, input: GalleryTaskPayload) => Promise<GalleryResult<GalleryTaskView>>
```

### fn689

[`shared.gallery.createGalleryTemplate`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, input: { name: string; entryId: string; } | { bundleId: string; }) => Promise<GalleryResult<GalleryTemplateView>>
```

### fn690

[`shared.gallery.listGalleryEntries`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, query?: EntryQuery) => Promise<GalleryResult<GalleryEntryView[]>>
```

### fn691

[`shared.gallery.listGalleryTasks`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string) => Promise<GalleryResult<GalleryTaskSummaryView[]>>
```

### fn692

[`shared.gallery.listGalleryTemplates`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, includeRetired?: boolean) => Promise<GalleryResult<GalleryTemplateView[]>>
```

### fn693

[`shared.gallery.listHistoryClips`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string) => Promise<GalleryResult<GalleryClipView[]>>
```

### fn694

[`shared.gallery.readGalleryTask`](../../apps/web/lib/gallery-client.ts)

```ts
(projectBase: string, taskId: string) => Promise<GalleryResult<GalleryTaskView>>
```

### fn695

[`shared.gallery.retireGalleryTemplate`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, templateId: string, expectedVersion: number) => Promise<GalleryResult<GalleryTemplateView>>
```

### fn696

[`shared.gallery.updateGalleryTemplate`](../../apps/web/lib/gallery-client.ts)

```ts
(base: string, templateId: string, input: { expectedVersion: number; entryId: string; }) => Promise<GalleryResult<GalleryTemplateView>>
```

### fn697

[`shared.historyImport.confirm`](../../apps/web/lib/history-import-client.ts)

```ts
(scope: Scope, archive: Archive, check: Preview, signal: AbortSignal) => Promise<{ readonly error: string; readonly imports?: never; readonly reused?: never; } | { readonly error?: never; readonly imports: Receipt[]; readonly reused: boolean; }>
```

### fn698

[`shared.historyImport.getImport`](../../apps/web/lib/history-import-client.ts)

```ts
(scope: Scope, id: string, signal: AbortSignal) => Promise<{ readonly error: string; readonly record?: never; } | { readonly error?: never; readonly record: Receipt; }>
```

### fn699

[`shared.historyImport.mountHistoryImport`](../../apps/web/lib/history-import-view.ts)

```ts
(root: HTMLElement, view: View) => void
```

### fn700

[`shared.historyImport.preflight`](../../apps/web/lib/history-import-client.ts)

```ts
(scope: Scope, archive: Archive, signal: AbortSignal) => Promise<{ readonly error: string; readonly preview?: never; } | { readonly error?: never; readonly preview: Preview; }>
```

### fn701

[`shared.identity.asRecord`](../../apps/web/lib/identity-client.ts)

```ts
(value: unknown) => JsonRecord | undefined
```

### fn702

[`shared.identity.readJsonRecord`](../../apps/web/lib/identity-client.ts)

```ts
(response: Response) => Promise<JsonRecord | undefined>
```

### fn703

[`shared.identity.safeErrorMessage`](../../apps/web/lib/identity-client.ts)

```ts
(payload: JsonRecord | undefined, fallback: string) => string
```

### fn704

[`shared.integration.createTask`](../../apps/web/lib/integration-request.ts)

```ts
(scope: IntegrationScope, assetId: string, version: VersionView, intent: TaskCreateIntent, signal?: AbortSignal | undefined) => Promise<IntegrationResult<TaskSummary>>
```

### fn705

[`shared.integration.loadAssetPanel`](../../apps/web/lib/integration-request.ts)

```ts
(scope: IntegrationScope, signal?: AbortSignal | undefined) => Promise<IntegrationResult<AssetPanelData>>
```

### fn706

[`shared.integration.loadUsageSummary`](../../apps/web/lib/integration-request.ts)

```ts
(scope: IntegrationScope, taskId: string, signal?: AbortSignal | undefined) => Promise<IntegrationResult<UsageSummary>>
```

### fn707

[`shared.integration.newTaskCreateIntent`](../../apps/web/lib/integration-request.ts)

```ts
() => TaskCreateIntent
```

### fn708

[`shared.integration.reconcileTask`](../../apps/web/lib/integration-request.ts)

```ts
(scope: IntegrationScope, taskId: string, signal?: AbortSignal | undefined) => Promise<IntegrationResult<TaskSummary>>
```

### fn709

[`shared.library.buildLocalManifest`](../../apps/web/lib/library-client.ts)

```ts
(files: readonly File[]) => Promise<SelectedLocalFile[]>
```

### fn710

[`shared.library.compareLibraryFiles`](../../apps/web/lib/library-client.ts)

```ts
(base: string, files: readonly SelectedLocalFile[]) => Promise<LibraryComparison>
```

### fn711

[`shared.library.deleteLibraryItem`](../../apps/web/lib/library-client.ts)

```ts
(base: string, itemId: string) => Promise<void>
```

### fn712

[`shared.library.libraryBasePath`](../../apps/web/lib/library-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn713

[`shared.library.listLibraryItems`](../../apps/web/lib/library-client.ts)

```ts
(base: string) => Promise<{ items: LibraryItem[]; options: LibraryOptions; }>
```

### fn714

[`shared.library.prepareLibrarySelection`](../../apps/web/lib/library-client.ts)

```ts
(base: string, input: { bookId: string; fps: number; scenes: SelectionSceneInput[]; batchId: string; purpose: string; }) => Promise<LibraryJob | null>
```

### fn715

[`shared.library.transitionLibraryJob`](../../apps/web/lib/library-client.ts)

```ts
(base: string, jobId: string, action: "cancel" | "commit") => Promise<LibraryJob>
```

### fn716

[`shared.library.uploadLibraryFile`](../../apps/web/lib/library-client.ts)

```ts
(base: string, input: { file: SelectedLocalFile; category: string; purpose: string; bookId: string | null; }) => Promise<{ uploaded: boolean; replaced: boolean; item: LibraryItem; }>
```

### fn717

[`shared.models.fetchIcSystemPrompts`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, editSkills?: boolean) => Promise<IcSystemPrompts>
```

### fn718

[`shared.models.fetchModelCapabilities`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, purpose?: string | undefined) => Promise<ModelCapability[]>
```

### fn719

[`shared.models.fetchModelInvocation`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, invocationId: string) => Promise<ModelInvocation>
```

### fn720

[`shared.models.fetchModelSelections`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string) => Promise<ModelWorkbenchSelection[]>
```

### fn721

[`shared.models.fetchSkillOptions`](../../apps/web/lib/model-settings-client.ts)

```ts
(workspaceId: string) => Promise<{ id: string; selection: string; }[]>
```

### fn722

[`shared.models.modelSettingsBase`](../../apps/web/lib/model-settings-client.ts)

```ts
(workspaceId: string, workbench: string) => string
```

### fn723

[`shared.models.resetModelSelection`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, purpose: string) => Promise<void>
```

### fn724

[`shared.models.saveIcSystemPrompts`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, prompts: IcSystemPrompts) => Promise<IcSystemPrompts>
```

### fn725

[`shared.models.saveModelSelection`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, purpose: string, input: { profileKey: string; defaultParameters: Record<string, unknown>; }) => Promise<ModelWorkbenchSelection>
```

### fn726

[`shared.models.submitModelInvocation`](../../apps/web/lib/model-settings-client.ts)

```ts
(base: string, input: SubmitModelInvocationInput) => Promise<{ invocation: ModelInvocation; replayed: boolean; }>
```

### fn727

[`shared.personalAssets.addPersonalReference`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, entryId: string, target: string) => Promise<PersonalAssetsResult<{ reference: PersonalAssetReferenceView; receipt: PersonalAssetReceiptView; }>>
```

### fn728

[`shared.personalAssets.createPersonalText`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, input: { title: string; content: string; tags: string[]; category: string | null; }) => Promise<PersonalAssetsResult<PersonalAssetMutationResult>>
```

### fn729

[`shared.personalAssets.deletePersonalEntry`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, entryId: string) => Promise<PersonalAssetsResult<PersonalAssetMutationResult>>
```

### fn730

[`shared.personalAssets.deletePersonalReference`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, entryId: string, referenceId: string) => Promise<PersonalAssetsResult<{ reference: PersonalAssetReferenceView; receipt: PersonalAssetReceiptView; }>>
```

### fn731

[`shared.personalAssets.exportPersonalAssets`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, entryIds?: string[] | undefined) => Promise<PersonalAssetsResult<{ package: PersonalAssetExportPackage; receipt: PersonalAssetReceiptView; }>>
```

### fn732

[`shared.personalAssets.importPersonalAssets`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, input: { fileName: string; contentBase64: string; }) => Promise<PersonalAssetsResult<PersonalAssetMutationResult>>
```

### fn733

[`shared.personalAssets.listPersonalAssets`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string) => Promise<PersonalAssetsResult<PersonalAssetListResult>>
```

### fn734

[`shared.personalAssets.readPersonalGrant`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, entryId: string, purpose?: "preview" | "transfer") => Promise<PersonalAssetsResult<PersonalAssetReadGrant>>
```

### fn735

[`shared.personalAssets.reconcilePersonalAssets`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string) => Promise<PersonalAssetsResult<{ outbox: { drained: number; pending: number; }; }>>
```

### fn736

[`shared.personalAssets.syncPersonalEntries`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, input: { edits: Record<string, { title?: string; tags?: string[]; category?: string | null; }>; removed: string[]; reportMissing: boolean; }) => Promise<PersonalAssetsResult<PersonalAssetMutationResult>>
```

### fn737

[`shared.personalAssets.updatePersonalEntry`](../../apps/web/lib/personal-assets-client.ts)

```ts
(base: string, entryId: string, input: { title?: string; content?: string; tags?: string[]; category?: string | null; }) => Promise<PersonalAssetsResult<PersonalAssetMutationResult>>
```

### fn738

[`shared.personalPreviews.loadEntryPreviews`](../../apps/web/lib/personal-assets-previews.ts)

```ts
(base: string, entries: readonly PersonalAssetEntryView[]) => Promise<PersonalAssetPreviewMap>
```

### fn739

[`shared.preview.PreviewClientError`](../../apps/web/lib/preview-client.ts)

```ts
typeof PreviewClientError
```

### fn740

[`shared.preview.cleanupPreviewProxy`](../../apps/web/lib/preview-client.ts)

```ts
(base: string, assetId: string, versionId: string) => Promise<PreviewCleanup>
```

### fn741

[`shared.preview.ensurePreviewProxy`](../../apps/web/lib/preview-client.ts)

```ts
(base: string, assetId: string, versionId: string) => Promise<PreviewEnsureResponse>
```

### fn742

[`shared.preview.fetchPreviewAssets`](../../apps/web/lib/preview-client.ts)

```ts
(base: string) => Promise<PreviewAssetSummary[]>
```

### fn743

[`shared.preview.mapPreviewTime`](../../apps/web/lib/preview-client.ts)

```ts
(base: string, assetId: string, versionId: string, seconds: string) => Promise<PreviewMapResponse>
```

### fn744

[`shared.preview.previewBasePath`](../../apps/web/lib/preview-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string) => string
```

### fn745

[`shared.preview.releasePreviewLease`](../../apps/web/lib/preview-client.ts)

```ts
(base: string, assetId: string, versionId: string, leaseId: string | undefined) => Promise<boolean>
```

### fn746

[`shared.preview.requestEditorAssetReadUrl`](../../apps/web/lib/asset-read-url.ts)

```ts
(assetsBase: string, assetId: string, versionId: string) => Promise<string>
```

### fn747

[`shared.projectCover.coverPath`](../../apps/web/lib/project-cover-client.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind, projectId: string) => string
```

### fn748

[`shared.projectCover.requestCover`](../../apps/web/lib/project-cover-client.ts)

```ts
(url: string, signal: AbortSignal) => Promise<Preview | Status>
```

### fn749

[`shared.projectIntent.createProjectIntent`](../../apps/web/lib/project-intent.ts)

```ts
() => { submit: (workspaceId: string, workbench: WorkbenchKind, input: string) => Promise<Result>; reset: () => void; }
```

### fn750

[`shared.projectIntent.createProjectIntent.reset`](../../apps/web/lib/project-intent.ts)

```ts
() => void
```

### fn751

[`shared.projectIntent.createProjectIntent.submit`](../../apps/web/lib/project-intent.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind, input: string) => Promise<Result>
```

### fn752

[`shared.prompts.PromptLibraryError`](../../apps/web/lib/prompt-library-client.ts)

```ts
typeof PromptLibraryError
```

### fn753

[`shared.prompts.createPromptCategory`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, input: { code: string; name: string; sourceKind?: "system"; }) => Promise<PromptCategoryView>
```

### fn754

[`shared.prompts.createPromptEntry`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, input: PromptEntryInput) => Promise<PromptEntryView>
```

### fn755

[`shared.prompts.createPromptReference`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, promptId: string, parameters: Record<string, unknown>) => Promise<PromptReferenceView>
```

### fn756

[`shared.prompts.deletePromptEntry`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, promptId: string, expectedVersion: number) => Promise<{ id: string; version: number; }>
```

### fn757

[`shared.prompts.listPromptCategories`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string) => Promise<PromptCategoryView[]>
```

### fn758

[`shared.prompts.listPromptEntries`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, query: PromptListQuery) => Promise<PromptListResult>
```

### fn759

[`shared.prompts.listPromptReferences`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string) => Promise<PromptReferenceView[]>
```

### fn760

[`shared.prompts.readPromptReference`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, referenceId: string) => Promise<PromptReferenceView>
```

### fn761

[`shared.prompts.updatePromptCategory`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, code: string, input: { expectedVersion: number; enabled?: boolean; name?: string; }) => Promise<PromptCategoryView>
```

### fn762

[`shared.prompts.updatePromptEntry`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, promptId: string, input: PromptEntryUpdateInput) => Promise<PromptEntryView>
```

### fn763

[`shared.referenceAnalysis.advice`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(item: Analysis) => string
```

### fn764

[`shared.referenceAnalysis.analyzeReference`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(scope: CatalogScope, id: string, order: Order | Receipt, signal: AbortSignal) => Promise<CatalogResult<Analysis>>
```

### fn765

[`shared.referenceAnalysis.draftArgs`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(scope: CatalogScope, projectId: string, title: string, text: string) => [string, { title: string; text: string; references: never[]; }]
```

### fn766

[`shared.referenceAnalysis.forget`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(id: string) => void
```

### fn767

[`shared.referenceAnalysis.historyLink`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(scope: CatalogScope, projectId: string) => string
```

### fn768

[`shared.referenceAnalysis.makeOrder`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(selection: Selection, form: FormData) => Order
```

### fn769

[`shared.referenceAnalysis.notice`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(result: CatalogResult<Analysis>) => string
```

### fn770

[`shared.referenceAnalysis.prepareSelection`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(result: CatalogResult<ReferenceDetail>, models: ModelCapability[]) => CatalogResult<Selection>
```

### fn771

[`shared.referenceAnalysis.remember`](../../apps/web/lib/reference-analysis-client.ts)

```ts
(id: string, order: Order) => { profileKey: string; modelId: string; configVersion: number; requestId: string; projectId: string; goal: string; version: string; confirmFee: true; contentHash: string; }
```

### fn772

[`shared.referenceBatch.batchStatus`](../../apps/web/lib/reference-batch.ts)

```ts
(rows: readonly PreviewRow[]) => { summary: string; action: string; count: number; invalid: number; }
```

### fn773

[`shared.referenceBatch.importReferences`](../../apps/web/lib/reference-batch.ts)

```ts
(rows: readonly PreviewRow[], save: Save, signal: AbortSignal, progress?: ((completed: number) => void) | undefined) => Promise<PreviewRow[]>
```

### fn774

[`shared.referenceBatch.previewReferences`](../../apps/web/lib/reference-batch-preview.ts)

```ts
(rows: SourceRow[], api: CatalogScope, saved?: Map<string, string>) => PreviewRow[]
```

### fn775

[`shared.referenceBatch.readReferenceFile`](../../apps/web/lib/reference-batch-file.ts)

```ts
(file: File) => Promise<SourceRow[]>
```

### fn776

[`shared.referenceBatch.rowDetails`](../../apps/web/lib/reference-batch.ts)

```ts
({ fields, input }: PreviewRow) => string[]
```

### fn777

[`shared.referenceEntry.canAttachMedia`](../../apps/web/lib/reference-entry-client.ts)

```ts
(item: CatalogEntry) => boolean | undefined
```

### fn778

[`shared.referenceEntry.localMinute`](../../apps/web/lib/reference-entry-client.ts)

```ts
(date: Date) => string
```

### fn779

[`shared.referenceEntry.readReference`](../../apps/web/lib/reference-entry-client.ts)

```ts
(scope: CatalogScope, id: string, signal: AbortSignal) => Promise<CatalogResult<ReferenceDetail>>
```

### fn780

[`shared.referenceEntry.referenceDraft`](../../apps/web/lib/reference-entry-client.ts)

```ts
(form: FormData, intent: { for: (input: unknown) => string; }) => ReferenceInput
```

### fn781

[`shared.referenceEntry.referenceFields`](../../apps/web/lib/reference-entry-client.ts)

```ts
(record: ReferenceDetail) => [string, string][]
```

### fn782

[`shared.referenceEntry.saveReference`](../../apps/web/lib/reference-entry-client.ts)

```ts
(scope: CatalogScope, input: ReferenceInput, signal: AbortSignal) => Promise<CatalogResult<ReferenceDetail>>
```

### fn783

[`shared.referenceEntry.validateReferenceInput`](../../apps/web/lib/reference-entry-input.ts)

```ts
(value: unknown) => string | null
```

### fn784

[`shared.upload.sendUploadPart`](../../apps/web/lib/upload-part.ts)

```ts
(grant: PartGrant, partNumber: number, contentType: string, chunk: Blob | Uint8Array<ArrayBufferLike>) => Promise<void>
```

### fn785

[`shared.workflow.WorkflowClientError`](../../apps/web/lib/workflow-client.ts)

```ts
typeof WorkflowClientError
```

### fn786

[`shared.workflow.advanceWorkflowRun`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, runId: string) => Promise<WorkflowRun>
```

### fn787

[`shared.workflow.createWorkflow`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, name: string, definition: WorkflowDefinition) => Promise<WorkflowCreated>
```

### fn788

[`shared.workflow.createWorkflowRun`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, workflowId: string, inputs: unknown) => Promise<WorkflowRun>
```

### fn789

[`shared.workflow.decideWorkflowStep`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, runId: string, stepId: string, decision: "approve" | "reject") => Promise<WorkflowRun>
```

### fn790

[`shared.workflow.fetchWorkflowRuns`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string) => Promise<WorkflowRun[]>
```

### fn791

[`shared.workflow.fetchWorkflowSample`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string) => Promise<WorkflowSample>
```

### fn792

[`shared.workflow.listPublished`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string) => Promise<{ workflowId: string; name: string; latestVersion: number; runnable: boolean | undefined; }[]>
```

### fn793

[`shared.workflow.publishDefinition`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, name: string, definition: unknown, current?: { workflowId: string; latestVersion: number; } | undefined) => Promise<{ workflowId: string; name: string; latestVersion: number; runnable: boolean | undefined; }>
```

### fn794

[`shared.workflow.readPublished`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, key: string) => Promise<{ workflowId: string; name: string; latestVersion: number; runnable: boolean | undefined; definition: unknown; }>
```

### fn795

[`shared.workflow.resumeWorkflowRun`](../../apps/web/lib/workflow-client.ts)

```ts
(base: string, runId: string) => Promise<WorkflowRun>
```

### fn796

[`shared.workflow.workflowBasePath`](../../apps/web/lib/workflow-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string) => string
```

### fn797

[`shared.workspace.createProject`](../../apps/web/lib/workspace-client.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind, name: string, idempotencyKey?: string | undefined) => Promise<Response>
```

### fn798

[`shared.workspace.listWorkspaces`](../../apps/web/lib/workspace-client.ts)

```ts
(signal: AbortSignal) => Promise<Response>
```

### fn799

[`shared.workspace.readActor`](../../apps/web/lib/workspace-client.ts)

```ts
(signal?: AbortSignal | undefined) => Promise<{ status: number; ok: boolean; id: string | undefined; error: { code: unknown; message: unknown; } | undefined; }>
```

### fn800

[`shared.workspace.readSession`](../../apps/web/lib/workspace-client.ts)

```ts
(signal?: AbortSignal | undefined, read?: { (input: URL | RequestInfo, init?: RequestInit | undefined): Promise<Response>; (input: string | Request | URL, init?: RequestInit | undefined): Promise<Response>; } | undefined) => Promise<Response>
```

### fn801

[`shared.workspace.readWorkbenchDetail`](../../apps/web/lib/workspace-client.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind, signal?: AbortSignal | undefined, read?: { (input: URL | RequestInfo, init?: RequestInit | undefined): Promise<Response>; (input: string | Request | URL, init?: RequestInit | undefined): Promise<Response>; } | undefined) => Promise<Response>
```

### fn802

[`shared.workspace.workbenchProjectsPath`](../../apps/web/lib/workspace-client.ts)

```ts
(workspaceId: string, workbench: WorkbenchKind) => string
```
