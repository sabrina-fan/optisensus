# ic 操作与签名

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

[源入口](../../apps/web/lib/business-api/ic.ts) · [登记清单](../../apps/web/lib/business-api/coverage/ic.json) · [客户端参数与返回](#signatures)

## IC-001

画布项目管理

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [画布列表](#op7) | 待验证 | [`ic.canvas.listCanvases`](ic.md#fn241) |
| [打开指定画布](#op8) | 待验证 | [`ic.canvas.openCanvas`](ic.md#fn243) |
| [新建空白画布](#op9) | 待验证 | [`ic.canvas.manageCanvas`](ic.md#fn242) |
| [首页提交需求并创建助手画布](#op10) | 待验证 | [`ic.canvas.manageCanvas`](ic.md#fn242) |
| [按版本复制画布](#op11) | 待验证 | [`ic.canvas.manageCanvas`](ic.md#fn242) |
| [删除指定版本画布](#op12) | 待验证 | [`ic.canvas.manageCanvas`](ic.md#fn242) |
| [重命名画布](#op13) | 待验证 | [`ic.canvas.renameCanvas`](ic.md#fn244) |
| [按选择顺序导出 v3 画布清单与媒体摘要](#op14) | 待验证 | [`ic.canvasPackage.exportCanvasPackage`](ic.md#fn268) |
| [回导选中的 v3 画布清单与媒体摘要](#op15) | 待验证 | [`ic.canvasPackage.importCanvasPackage`](ic.md#fn270) |
| [多选 ZIP 在取件和交付时核对画布空间授权](#op16) | 待验证 | [`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) |
| [多选 ZIP 核对取件前后登录账号](#op17) | 待验证 | [`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) |
| [按选择顺序取回同版授权归档并合为一个 ZIP](#op18) | 待验证 | [`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) |
| [多选 ZIP 交付前复核全部选中画布状态和版本](#op19) | 待验证 | [`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) |
| [导入归档并读取缺件报告](#op20) | 待验证 | [`ic.canvas.importCanvasArchive`](ic.md#fn239) |
| [导出画布压缩包](#op21) | 待验证 | [`ic.canvas.exportCanvasArchive`](ic.md#fn238) |
| [保存节点关系和视图](#op22) | 待验证 | [`ic.canvas.saveCanvasDocument`](ic.md#fn245) |
| [核对画布工作空间授权](#op23) | 待验证 | [`ic.canvasAccess.checkCanvas`](ic.md#fn247) |
| [核对素材面板项目权限](#op24) | 待验证 | [`ic.canvasAccess.sourceActor`](ic.md#fn248) |
| [复用面板前复核授权](#op25) | 待验证 | [`ic.canvasAccess.sourceActor`](ic.md#fn248) |
| [识别素材面板当前用户](#op26) | 待验证 | [`ic.canvasAccess.sourceActor`](ic.md#fn248) |
| [读取并校验教程归档媒体](#op27) | 待验证 | [`ic.canvasBundle.boardFile`](ic.md#fn249) |
| [生成教程画布导入 ZIP](#op28) | 边界 | local |
| [浏览只读教程及副本](#op29) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [打开教程详情](#op30) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [解析教程媒体地址](#op31) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [进入画布前读取会话和工作空间](#op32) | 边界 | server |

## IC-002

画布视图与编辑

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [拖拽节点与缩放画布](#op33) | 边界 | local |
| [小地图定位](#op34) | 边界 | local |
| [框选与吸附](#op35) | 边界 | local |
| [分组及移动](#op36) | 边界 | local |
| [快捷键与撤销重做](#op37) | 边界 | local |
| [复制已保存的画布选区为跨画布快照](#op38) | 待验证 | [`ic.canvasClipboard.copySelection`](ic.md#fn250) |
| [将跨画布快照粘贴到当前视口](#op39) | 待验证 | [`ic.canvasClipboard.pasteSelection`](ic.md#fn251) |
| [剪贴板粘贴媒体](#op40) | 边界 | local |
| [按归档版本及节点读取分组素材](#op96) | 待验证 | [`ic.canvasMedia.downloadEntry`](ic.md#fn254) |
| [按分组收集可读媒体并生成 ZIP](#op97) | 边界 | local |

## IC-003

媒体节点与连线

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [读取已授权节点工作流版本](#op1) | 待验证 | [`ic.nodeWorkflow.listNodeWorkflows`](ic.md#fn366) |
| [回读节点输入和画布版本](#op2) | 待验证 | [`ic.nodeWorkflow.saveNodeWorkflow`](ic.md#fn368) |
| [保存工作流绑定及输入映射](#op3) | 待验证 | [`ic.nodeWorkflow.saveNodeWorkflow`](ic.md#fn368) |
| [核验节点工作流版本和输入](#op4) | 待验证 | [`ic.nodeWorkflow.runNodeWorkflow`](ic.md#fn367) |
| [提交节点工作流任务](#op5) | 待验证 | [`ic.nodeWorkflow.runNodeWorkflow`](ic.md#fn367) |
| [查回工作流原单和输出](#op6) | 待验证 | [`ic.nodeWorkflow.runNodeWorkflow`](ic.md#fn367) |
| [视频定点取帧回写](#op41) | 待验证 | [`ic.canvas.captureCanvasFrame`](ic.md#fn236) |
| [分离音轨生成相连节点](#op42) | 待验证 | [`ic.canvas.deriveCanvasMedia`](ic.md#fn237) |
| [裁剪媒体并保留原节点](#op43) | 待验证 | [`ic.canvas.deriveCanvasMedia`](ic.md#fn237) |
| [解码归档音频波形](#op44) | 待验证 | [`ic.canvasMedia.readPeaks`](ic.md#fn257) |
| [读取并核验已归档的全景原件](#op45) | 待验证 | [`ic.canvasMedia.archivedImage`](ic.md#fn253) |
| [获取可定位的同源媒体](#op46) | 待验证 | [`ic.canvasMedia.localPreview`](ic.md#fn255) |
| [构造归档节点预览地址](#op47) | 待验证 | [`ic.canvasMedia.previewBase`](ic.md#fn256) |
| [按图片节点的素材引用选择授权入口](#op48) | 边界 | local |
| [追加 PNG 前保存画布脏稿](#op49) | 待验证 | [`ic.canvasPng.appendPng`](ic.md#fn271) |
| [按来源节点追加单张 PNG 原件](#op50) | 待验证 | [`ic.canvasPng.appendPng`](ic.md#fn271) |
| [以 ZIP 一次追加多张 PNG 切片](#op51) | 待验证 | [`ic.canvasPng.appendPng`](ic.md#fn271) |
| [PNG 追加结果未知时回读画布](#op52) | 待验证 | [`ic.canvasPng.appendPng`](ic.md#fn271) |
| [项目授权前核验同版画布原件](#op53) | 待验证 | [`ic.canvasPng.verifyOriginal`](ic.md#fn274) |
| [将画布图片指定版本授权给可写项目](#op54) | 待验证 | [`ic.canvasPng.grant`](ic.md#fn273) |
| [按节点类型列出模型能力](#op55) | 待验证 | [`ic.canvasNodes.nodeProfiles`](ic.md#fn259) |
| [登记和恢复节点原单并写回固定版本](#op57) | 待验证 | [`ic.nodeWriteback.nodeOrder`](ic.md#fn369) |
| [原位替换节点素材版本](#op58) | 待验证 | [`ic.nodeMediaEdit.replaceNodeMedia`](ic.md#fn362) |
| [生成文本节点](#op59) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [回查文本节点原单](#op60) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [合成语音节点](#op61) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [回查语音合成](#op62) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [节点生图预检](#op63) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [提交节点生图](#op64) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [回查节点图片](#op65) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [回收草稿并核对转正凭证](#op66) | 待验证 | [`ic.canvasNodes.promotionRequest`](ic.md#fn262) |
| [按调用编号回查旧草稿](#op67) | 待验证 | [`ic.canvasNodes.promotionRequest`](ic.md#fn262) |
| [按原键恢复转正订单](#op68) | 待验证 | [`ic.canvasNodes.promoteDraft`](ic.md#fn261) |
| [核对草稿转正报价](#op69) | 待验证 | [`ic.canvasNodes.promoteDraft`](ic.md#fn261) |
| [预检草稿转正参数](#op70) | 待验证 | [`ic.canvasNodes.promoteDraft`](ic.md#fn261) |
| [确认提交草稿转正](#op71) | 待验证 | [`ic.canvasNodes.promoteDraft`](ic.md#fn261) |
| [保存视频配置前核对模型版本](#op72) | 待验证 | [`ic.canvasNodes.saveVideoField`](ic.md#fn266) |
| [核对元素所属项目素材](#op73) | 待验证 | [`ic.canvasNodes.saveVideoField`](ic.md#fn266) |
| [保存视频节点分镜与元素配置](#op74) | 待验证 | [`ic.canvasNodes.saveVideoField`](ic.md#fn266) |
| [批量节点逐笔送单](#op75) | 待验证 | [`ic.canvasNodes.runNodes`](ic.md#fn264) |
| [保存节点生成结果](#op76) | 待验证 | [`ic.canvasNodes.saveNodeText`](ic.md#fn265) |
| [理解连接图片](#op77) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [看图查原单和保存前复核](#op78) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [节点分单恢复](#op79) | 待验证 | [`ic.image.lookupImagePart`](ic.md#fn327) |
| [查询可用图片模型](#op80) | 待验证 | [`ic.imageProfiles.fetchImageCapabilities`](ic.md#fn337) |
| [画布节点视频核价](#op81) | 待验证 | [`ic.video.confirmVideoGeneration`](ic.md#fn444) |
| [加载生成系统词](#op82) | 待验证 | [`ic.generationPrompt.readGenerationPrompt`](ic.md#fn295) |
| [送单前核对系统词版本](#op83) | 待验证 | [`ic.generationPrompt.verifyGenerationPrompt`](ic.md#fn296) |
| [按看图账号读取固定系统词](#op84) | 待验证 | [`ic.canvasNodes.savedSystem`](ic.md#fn267) |
| [节点执行前复核文档版本](#op85) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [视觉调用前复核账号](#op86) | 待验证 | [`ic.canvasNodes.runNode`](ic.md#fn263) |
| [查询画布视频节点能力](#op87) | 待验证 | [`ic.video.fetchVideoCreationModels`](ic.md#fn446) |
| [提交视频节点](#op88) | 待验证 | [`ic.video.submitVideoGeneration`](ic.md#fn451) |
| [视频节点按键查原单](#op89) | 待验证 | [`ic.video.recoverVideoGeneration`](ic.md#fn450) |
| [回查视频节点结果](#op90) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [画布蒙版编辑提交](#op91) | 待验证 | [`ic.image.submitImageGeneration`](ic.md#fn329) |
| [取回蒙版编辑结果](#op92) | 待验证 | [`ic.image.collectImageGeneration`](ic.md#fn324) |
| [持久化蒙版编辑子节点](#op93) | 待验证 | [`ic.canvas.saveCanvasDocument`](ic.md#fn245) |
| [保存节点提示词](#op94) | 待验证 | [`ic.canvas.saveCanvasDocument`](ic.md#fn245) |
| [连线和端口类型校验](#op95) | 边界 | local |
| [按归档版本及节点读取分组素材](#op96) | 待验证 | [`ic.canvasMedia.downloadEntry`](ic.md#fn254) |
| [按分组收集可读媒体并生成 ZIP](#op97) | 边界 | local |
| [蒙版绘制合成](#op98) | 边界 | local |
| [计算本地音频波形](#op99) | 边界 | local |
| [预览音频裁剪范围](#op100) | 边界 | local |
| [预览视频裁剪时间](#op101) | 边界 | local |
| [载入音色选项时核对账号](#op102) | 待验证 | [`ic.voiceClone.loadChoices`](ic.md#fn463) |
| [载入音色选项前复核项目写权限](#op103) | 待验证 | [`ic.voiceClone.loadChoices`](ic.md#fn463) |
| [载入音色选项前筛选原始音频](#op104) | 待验证 | [`ic.voiceClone.loadChoices`](ic.md#fn463) |
| [载入音色选项前核对跨项目样本](#op105) | 待验证 | [`ic.voiceClone.loadChoices`](ic.md#fn463) |
| [载入音色选项前核对专用档案](#op106) | 待验证 | [`ic.voiceClone.loadChoices`](ic.md#fn463) |
| [创建音色或刷新状态时核对账号](#op107) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [创建音色或刷新状态前复核项目写权限](#op108) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [创建音色或刷新状态前筛选原始音频](#op109) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [创建音色或刷新状态前核对跨项目样本](#op110) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [创建音色或刷新状态前核对专用档案](#op111) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [合成语音或恢复原单时核对账号](#op112) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [合成语音或恢复原单前复核项目写权限](#op113) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [合成语音或恢复原单前筛选原始音频](#op114) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [合成语音或恢复原单前核对跨项目样本](#op115) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [合成语音或恢复原单前核对专用档案](#op116) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [按原样本查询音色状态](#op117) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [确认许可后创建音色](#op118) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [按修订号刷新音色部署状态](#op119) | 待验证 | [`ic.voiceClone.voiceRequest`](ic.md#fn466) |
| [使用复刻音色合成语音](#op120) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [按原键找回复刻语音合成单](#op121) | 待验证 | [`ic.voiceClone.synthesisRequest`](ic.md#fn465) |
| [按复刻原单签发试听授权](#op122) | 待验证 | [`ic.voiceClone.previewAudio`](ic.md#fn464) |
| [取回并核对复刻试听音频](#op123) | 待验证 | [`ic.voiceClone.previewAudio`](ic.md#fn464) |
| [取消视频订单](#op196) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [读取视频账单](#op198) | 待验证 | [`ic.video.videoHistory`](ic.md#fn454) |
| [账单页回查已受理任务](#op205) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [账单页按键恢复未拿到调用编号的原单](#op206) | 待验证 | [`ic.video.recoverVideoGeneration`](ic.md#fn450) |

## IC-004

摄像机与全景图

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [配置摄像机参数](#op124) | 边界 | local |
| [全景投影和视角调整](#op125) | 边界 | local |
| [导入导出视角参数](#op126) | 边界 | local |

## IC-005

三维导演台

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [核对导演台当前账号](#op127) | 待验证 | [`ic.director.directorUser`](ic.md#fn284) |
| [会话网关异常时区分退出与离线](#op128) | 待验证 | [`ic.director.directorUser`](ic.md#fn284) |
| [核对导演台写权限](#op129) | 待验证 | [`ic.director.checkWriter`](ic.md#fn283) |
| [请求并校验授权人偶](#op130) | 待验证 | [`ic.directorActor.loadActor`](ic.md#fn286) |
| [保存本地模型包和缩略图](#op131) | 待验证 | [`ic.directorModels.saveModelBundle`](ic.md#fn289) |
| [读取素材库模型并核对摘要](#op132) | 待验证 | [`ic.directorModels.readModel`](ic.md#fn288) |
| [加载项目模型副本](#op133) | 待验证 | [`ic.directorModels.loadProjectModel`](ic.md#fn287) |
| [读取并核验相连全景图](#op134) | 待验证 | [`ic.panorama.panoramaBytes`](ic.md#fn372) |
| [解码全景背景像素](#op135) | 待验证 | [`ic.panorama.loadPanoramaPixels`](ic.md#fn371) |
| [回写前核对原画布](#op136) | 待验证 | [`ic.canvas.openCanvas`](ic.md#fn243) |
| [保存导演台镜头和截图来源](#op137) | 待验证 | [`ic.canvas.saveCanvasDocument`](ic.md#fn245) |
| [筛选个人模型](#op138) | 待验证 | [`shared.personalAssets.listPersonalAssets`](shared.md#fn733) |
| [编辑模型条目](#op139) | 待验证 | [`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) |
| [移除个人模型](#op140) | 待验证 | [`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) |
| [列出共享人偶](#op141) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取共享人偶详情](#op142) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [解析人偶文件链接](#op143) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [进入导演台核对画布与账号](#op144) | 边界 | server |
| [导入模型与调整机位](#op145) | 边界 | local |

## IC-006

图片工作流

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [列出工作流模板](#op146) | 待验证 | [`ic.imageWorkflow.fetchWorkflowTemplates`](ic.md#fn350) |
| [读取模板指定版本](#op147) | 待验证 | [`ic.imageWorkflow.fetchTemplateVersion`](ic.md#fn348) |
| [列出可绑定画布](#op148) | 待验证 | [`ic.imageWorkflow.fetchWorkflowCanvases`](ic.md#fn349) |
| [加载画布配置节点](#op149) | 待验证 | [`ic.imageWorkflow.openWorkflowCanvas`](ic.md#fn352) |
| [查询模板节点绑定](#op150) | 待验证 | [`ic.imageWorkflow.fetchImageWorkflowBindings`](ic.md#fn346) |
| [绑定模板和配置节点](#op151) | 待验证 | [`ic.imageWorkflow.createImageWorkflowBinding`](ic.md#fn344) |
| [查询批量运行历史](#op152) | 待验证 | [`ic.imageWorkflow.fetchImageWorkflowRuns`](ic.md#fn347) |
| [提交普通工作流并核对绑定](#op153) | 待验证 | [`ic.imageWorkflow.createImageWorkflowRun`](ic.md#fn345) |
| [请求最终提示词预览](#op154) | 待验证 | [`ic.imageWorkflow.previewImageWorkflowRun`](ic.md#fn354) |
| [刷新整批状态](#op155) | 待验证 | [`ic.imageWorkflow.refreshImageWorkflowRun`](ic.md#fn356) |
| [单项查单](#op156) | 待验证 | [`ic.imageWorkflow.checkImageWorkflowItem`](ic.md#fn343) |
| [取消单项保留成功项](#op157) | 待验证 | [`ic.imageWorkflow.cancelImageWorkflowItem`](ic.md#fn342) |
| [重试失败项](#op158) | 待验证 | [`ic.imageWorkflow.retryImageWorkflowItem`](ic.md#fn358) |
| [起草工作流模板](#op159) | 待验证 | [`ic.imageWorkflow.requestDesign`](ic.md#fn357) |
| [规划系列图片](#op160) | 待验证 | [`ic.imageWorkflow.planSeries`](ic.md#fn353) |
| [保存审核后的模板](#op161) | 待验证 | [`ic.imageWorkflow.saveDesign`](ic.md#fn359) |
| [列出项目设计参考图](#op162) | 待验证 | [`ic.imageWorkflow.projectImages`](ic.md#fn355) |
| [核验最终提示词与预览指纹](#op163) | 待验证 | [`ic.workflowBatch.preview`](ic.md#fn467) |
| [按审核指纹提交或重放批次](#op164) | 待验证 | [`ic.workflowBatch.sendBatch`](ic.md#fn468) |
| [工作流项目准入](#op165) | 边界 | server |

## IC-007

AI 图片创作

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [查询可用图片模型](#op80) | 待验证 | [`ic.imageProfiles.fetchImageCapabilities`](ic.md#fn337) |
| [加载生成系统词](#op82) | 待验证 | [`ic.generationPrompt.readGenerationPrompt`](ic.md#fn295) |
| [送单前核对系统词版本](#op83) | 待验证 | [`ic.generationPrompt.verifyGenerationPrompt`](ic.md#fn296) |
| [画布蒙版编辑提交](#op91) | 待验证 | [`ic.image.submitImageGeneration`](ic.md#fn329) |
| [取回蒙版编辑结果](#op92) | 待验证 | [`ic.image.collectImageGeneration`](ic.md#fn324) |
| [持久化蒙版编辑子节点](#op93) | 待验证 | [`ic.canvas.saveCanvasDocument`](ic.md#fn245) |
| [列出可用图片项目](#op166) | 实际可用（离线读取） | [`ic.image.fetchImageProjects`](ic.md#fn326) |
| [列出项目参考图](#op167) | 待验证 | [`ic.image.fetchImageAssets`](ic.md#fn325) |
| [提交图片生成](#op168) | 待验证 | [`ic.image.submitImageGeneration`](ic.md#fn329) |
| [回收并核验图片数量](#op169) | 待验证 | [`ic.image.collectImageGeneration`](ic.md#fn324) |
| [找回拆分图片原单](#op170) | 待验证 | [`ic.image.lookupImageTask`](ic.md#fn328) |
| [读取生成档案和单笔限制](#op171) | 待验证 | [`ic.imageProfiles.fetchImageCreationProfiles`](ic.md#fn338) |
| [申请编辑原图读取授权](#op172) | 待验证 | [`ic.imageEdit.readEditImage`](ic.md#fn334) |
| [下载原图用于蒙版](#op173) | 待验证 | [`ic.imageEdit.readEditImage`](ic.md#fn334) |
| [核对图像编辑模型](#op174) | 待验证 | [`ic.imageEdit.prepareImageEdit`](ic.md#fn333) |
| [重试前复核档案和版本](#op175) | 待验证 | [`ic.imageEdit.verifyEditRetry`](ic.md#fn335) |
| [核对参考图上传用户](#op176) | 待验证 | [`ic.imageUpload.currentActor`](ic.md#fn339) |
| [创建参考图分片上传](#op177) | 待验证 | [`ic.imageUpload.uploadImageReference`](ic.md#fn340) |
| [续签未完成的上传](#op178) | 待验证 | [`ic.imageUpload.uploadImageReference`](ic.md#fn340) |
| [完成参考图上传并登记版本](#op179) | 待验证 | [`ic.imageUpload.uploadImageReference`](ic.md#fn340) |
| [预申请分片直传](#op180) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [写入授权分片](#op181) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传分片摘要](#op182) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [通过授权地址上传代理分片](#op183) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [拆单前复核可写项目](#op184) | 待验证 | [`ic.image.fetchImageProjects`](ic.md#fn326) |
| [拆单前复核参考版本](#op185) | 待验证 | [`ic.image.fetchImageAssets`](ic.md#fn325) |
| [图像编辑前核对项目](#op186) | 待验证 | [`ic.image.fetchImageProjects`](ic.md#fn326) |
| [图像编辑前核对原图版本](#op187) | 待验证 | [`ic.image.fetchImageAssets`](ic.md#fn325) |
| [上传编辑标注图](#op188) | 待验证 | [`ic.imageUpload.uploadImageReference`](ic.md#fn340) |
| [图片工作空间准入](#op189) | 边界 | server |
| [读取图片生成历史](#op211) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [按不透明游标翻页生成历史](#op213) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [历史列表加载前后复核账号](#op214) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [分批复核本地原单和普通历史可见性](#op215) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [变更生成历史前复核账号](#op216) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [仅本人隐藏生成记录](#op217) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [取消本人隐藏](#op218) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [管理员回收生成记录](#op219) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [管理员恢复生成记录](#op220) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [下载历史产物前和落盘前复核账号](#op221) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |
| [签发前及下载完成后复核生成记录可见性](#op222) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |
| [申请历史产物的指定版本传输授权](#op223) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |
| [取回并核对生成历史文件](#op224) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |

## IC-008

AI 视频创作

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [加载生成系统词](#op82) | 待验证 | [`ic.generationPrompt.readGenerationPrompt`](ic.md#fn295) |
| [送单前核对系统词版本](#op83) | 待验证 | [`ic.generationPrompt.verifyGenerationPrompt`](ic.md#fn296) |
| [加载视频创作能力](#op190) | 待验证 | [`ic.video.fetchVideoCreationModels`](ic.md#fn446) |
| [列出视频参考素材](#op191) | 待验证 | [`ic.video.fetchVideoAssets`](ic.md#fn445) |
| [预检参数和模型版本](#op192) | 待验证 | [`ic.video.preflightVideoGeneration`](ic.md#fn449) |
| [携确认凭证提交视频](#op193) | 待验证 | [`ic.video.submitVideoGeneration`](ic.md#fn451) |
| [按幂等键找回视频原单](#op194) | 待验证 | [`ic.video.recoverVideoGeneration`](ic.md#fn450) |
| [回收视频并核对调用编号](#op195) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [取消视频订单](#op196) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [原单未找到时回查历史调用](#op197) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [读取视频账单](#op198) | 待验证 | [`ic.video.videoHistory`](ic.md#fn454) |
| [申请视频预览授权](#op199) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [播放任务结果授权视频](#op200) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [申请原视频下载授权](#op201) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [复核项目可写性和角色](#op202) | 待验证 | [`ic.videoAccess.checkVideoProject`](ic.md#fn456) |
| [视频核价并等待确认](#op203) | 待验证 | [`ic.videoRequests.quoteAndConfirmVideo`](ic.md#fn460) |
| [下载授权视频](#op204) | 待验证 | [`ic.videoRequests.downloadFromGrant`](ic.md#fn459) |
| [账单页回查已受理任务](#op205) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [账单页按键恢复未拿到调用编号的原单](#op206) | 待验证 | [`ic.video.recoverVideoGeneration`](ic.md#fn450) |
| [重试时重新预检](#op207) | 待验证 | [`ic.video.preflightVideoGeneration`](ic.md#fn449) |
| [恢复或重试后提交](#op208) | 待验证 | [`ic.video.submitVideoGeneration`](ic.md#fn451) |
| [重试前重新核价](#op209) | 待验证 | [`ic.videoRequests.quoteAndConfirmVideo`](ic.md#fn460) |
| [视频项目准入](#op210) | 边界 | server |
| [读取视频生成历史](#op212) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [按不透明游标翻页生成历史](#op213) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [历史列表加载前后复核账号](#op214) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [分批复核本地原单和普通历史可见性](#op215) | 待验证 | [`ic.generationHistory.loadHistory`](ic.md#fn293) |
| [变更生成历史前复核账号](#op216) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [仅本人隐藏生成记录](#op217) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [取消本人隐藏](#op218) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [管理员回收生成记录](#op219) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [管理员恢复生成记录](#op220) | 待验证 | [`ic.generationHistory.changeHistory`](ic.md#fn291) |
| [下载历史产物前和落盘前复核账号](#op221) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |
| [签发前及下载完成后复核生成记录可见性](#op222) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |
| [申请历史产物的指定版本传输授权](#op223) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |
| [取回并核对生成历史文件](#op224) | 待验证 | [`ic.generationHistory.downloadHistory`](ic.md#fn292) |

## IC-009

提示词库

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [加载生成系统词](#op82) | 待验证 | [`ic.generationPrompt.readGenerationPrompt`](ic.md#fn295) |
| [送单前核对系统词版本](#op83) | 待验证 | [`ic.generationPrompt.verifyGenerationPrompt`](ic.md#fn296) |
| [列出提示词分类](#op225) | 待验证 | [`ic.promptLibrary.listPromptCategories`](ic.md#fn394) |
| [创建提示词分类](#op226) | 待验证 | [`ic.promptLibrary.createPromptCategory`](ic.md#fn390) |
| [更新分类](#op227) | 待验证 | [`ic.promptLibrary.updatePromptCategory`](ic.md#fn398) |
| [按关键词分类标签分页检索](#op228) | 待验证 | [`ic.promptLibrary.listPromptEntries`](ic.md#fn395) |
| [新建提示词](#op229) | 待验证 | [`ic.promptLibrary.createPromptEntry`](ic.md#fn391) |
| [按版本编辑提示词](#op230) | 待验证 | [`ic.promptLibrary.updatePromptEntry`](ic.md#fn399) |
| [删除指定版本提示词](#op231) | 待验证 | [`ic.promptLibrary.deletePromptEntry`](ic.md#fn393) |
| [生成引用快照](#op232) | 待验证 | [`ic.promptLibrary.createPromptReference`](ic.md#fn392) |
| [列出历史引用](#op233) | 待验证 | [`ic.promptLibrary.listPromptReferences`](ic.md#fn396) |
| [读回引用时正文和参数](#op234) | 待验证 | [`ic.promptLibrary.readPromptReference`](ic.md#fn397) |
| [画布检索提示词候选](#op235) | 待验证 | [`ic.promptLibrary.listPromptEntries`](ic.md#fn395) |
| [复制系统提示词到个人素材](#op236) | 待验证 | [`shared.personalAssets.createPersonalText`](shared.md#fn728) |
| [选择提示词填充正文](#op237) | 边界 | local |

## IC-010

画布助手与工具调用

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [助手列出可用画布](#op238) | 待验证 | [`ic.assistant.loadCanvasList`](ic.md#fn228) |
| [助手读取选中画布](#op239) | 待验证 | [`ic.assistant.loadCanvas`](ic.md#fn227) |
| [创建助手画布](#op240) | 待验证 | [`ic.assistant.createCanvas`](ic.md#fn220) |
| [读取对话模型档案](#op241) | 待验证 | [`ic.assistant.loadTextCapabilities`](ic.md#fn229) |
| [列出本人授权](#op242) | 待验证 | [`ic.assistant.listGrants`](ic.md#fn226) |
| [授权工具和作用范围](#op243) | 待验证 | [`ic.assistant.createGrant`](ic.md#fn221) |
| [撤销工具授权](#op244) | 待验证 | [`ic.assistant.revokeGrant`](ic.md#fn233) |
| [发送对话并请求提案](#op245) | 待验证 | [`ic.assistant.runAssistant`](ic.md#fn234) |
| [发起媒体操作提案](#op246) | 待验证 | [`ic.assistant.runAssistant`](ic.md#fn234) |
| [列出提案](#op247) | 待验证 | [`ic.assistant.listChanges`](ic.md#fn225) |
| [核对变更详情](#op248) | 待验证 | [`ic.assistant.getChange`](ic.md#fn223) |
| [确认写入画布](#op249) | 待验证 | [`ic.assistant.confirmChange`](ic.md#fn219) |
| [拒绝变更](#op250) | 待验证 | [`ic.assistant.rejectChange`](ic.md#fn232) |
| [撤销已确认的变更](#op251) | 待验证 | [`ic.assistant.undoChange`](ic.md#fn235) |
| [查看助手审计](#op252) | 待验证 | [`ic.assistant.listAudit`](ic.md#fn224) |
| [重开对话恢复历史](#op253) | 待验证 | [`ic.assistant.readDialog`](ic.md#fn231) |
| [按工具用途加载生成档案](#op254) | 待验证 | [`ic.assistant.generationProfiles`](ic.md#fn222) |
| [恢复媒体轮次](#op255) | 待验证 | [`ic.assistant.mediaCommand`](ic.md#fn230) |
| [确认媒体操作或查询原单](#op256) | 待验证 | [`ic.assistant.mediaCommand`](ic.md#fn230) |
| [拒绝媒体提案](#op257) | 待验证 | [`ic.assistant.mediaCommand`](ic.md#fn230) |
| [预检画布版本和提案素材](#op258) | 待验证 | [`ic.hypitBuild.prepare`](ic.md#fn314) |
| [查询最近构建](#op259) | 待验证 | [`ic.hypitBuild.recent`](ic.md#fn315) |
| [核对构建进度](#op260) | 待验证 | [`ic.hypitBuild.refresh`](ic.md#fn316) |
| [提交已校验快照](#op261) | 待验证 | [`ic.hypitBuild.submit`](ic.md#fn317) |
| [按修订号取消构建](#op262) | 待验证 | [`ic.hypitBuild.cancel`](ic.md#fn311) |
| [申请成功构建的传输授权](#op263) | 待验证 | [`ic.hypitTransfer.transfer`](ic.md#fn323) |
| [校验构建文件大小和摘要后下载](#op264) | 待验证 | [`ic.hypitTransfer.transfer`](ic.md#fn323) |
| [核对媒体结果分页信息](#op265) | 待验证 | [`ic.hypitFile.loadFile`](ic.md#fn318) |
| [取回剪段或宫格文件](#op266) | 待验证 | [`ic.hypitFile.loadFile`](ic.md#fn318) |
| [助手加载可选系统技能](#op267) | 待验证 | [`shared.models.fetchSkillOptions`](shared.md#fn721) |
| [查询助手媒体工具候选模型](#op268) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [选择助手视频分析工程](#op269) | 待验证 | [`ic.remake.listRemakeProjects`](ic.md#fn404) |
| [助手工作空间准入](#op270) | 边界 | server |

## IC-011

我的素材与素材库

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [浏览只读教程及副本](#op29) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [打开教程详情](#op30) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [解析教程媒体地址](#op31) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [保存本人画布节点固定版本](#op56) | 待验证 | [`ic.canvasLibrary.saveNode`](ic.md#fn252) |
| [筛选个人模型](#op138) | 待验证 | [`shared.personalAssets.listPersonalAssets`](shared.md#fn733) |
| [编辑模型条目](#op139) | 待验证 | [`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) |
| [移除个人模型](#op140) | 待验证 | [`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) |
| [列出共享人偶](#op141) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取共享人偶详情](#op142) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [解析人偶文件链接](#op143) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [复制系统提示词到个人素材](#op236) | 待验证 | [`shared.personalAssets.createPersonalText`](shared.md#fn728) |
| [读取个人素材目录](#op271) | 待验证 | [`shared.personalAssets.listPersonalAssets`](shared.md#fn733) |
| [新建文字条目](#op272) | 待验证 | [`shared.personalAssets.createPersonalText`](shared.md#fn728) |
| [编辑分类标签和标题](#op273) | 待验证 | [`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) |
| [删除单条素材保留其他引用](#op274) | 待验证 | [`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) |
| [同步素材条目](#op275) | 待验证 | [`shared.personalAssets.syncPersonalEntries`](shared.md#fn736) |
| [核对同步状态](#op276) | 待验证 | [`shared.personalAssets.reconcilePersonalAssets`](shared.md#fn735) |
| [添加素材引用](#op277) | 待验证 | [`shared.personalAssets.addPersonalReference`](shared.md#fn727) |
| [移除素材引用](#op278) | 待验证 | [`shared.personalAssets.deletePersonalReference`](shared.md#fn730) |
| [导入素材包](#op279) | 待验证 | [`shared.personalAssets.importPersonalAssets`](shared.md#fn732) |
| [导出素材包](#op280) | 待验证 | [`shared.personalAssets.exportPersonalAssets`](shared.md#fn731) |
| [申请个人素材预览授权](#op281) | 待验证 | [`shared.personalAssets.readPersonalGrant`](shared.md#fn734) |
| [批量装载素材预览授权](#op282) | 待验证 | [`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) |
| [为复刻工程复制只读示例](#op283) | 待验证 | [`shared.bundles.bundleClient.copy`](shared.md#fn658) |
| [保存复刻示例个人副本](#op284) | 待验证 | [`shared.bundles.bundleClient.save`](shared.md#fn662) |
| [过滤个人素材](#op285) | 边界 | local |
| [将素材插入画布](#op286) | 边界 | local |

## IC-012

账号与管理后台

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [账号登录后进入管理后台](#op287) | 待验证 | [`shared.auth.signIn`](shared.md#fn638) |
| [退出工作台](#op288) | 待验证 | [`shared.auth.signOut`](shared.md#fn639) |
| [查看用户和角色](#op289) | 待验证 | [`shared.admin.fetchAdminUsers`](shared.md#fn620) |
| [读取工作空间设置](#op290) | 待验证 | [`shared.admin.fetchAdminSettings`](shared.md#fn618) |
| [更新工作空间名称](#op291) | 待验证 | [`shared.admin.updateAdminSettings`](shared.md#fn621) |
| [查看工作台扩展技能](#op292) | 待验证 | [`shared.admin.fetchAdminExtensions`](shared.md#fn616) |
| [读取工作台审计日志](#op293) | 待验证 | [`shared.admin.fetchAdminLogs`](shared.md#fn617) |
| [统计模型用量](#op294) | 待验证 | [`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) |
| [按游标续读工作台用量](#op295) | 待验证 | [`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) |
| [管理页读取已授权模型档案](#op296) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [读取模型选择](#op297) | 待验证 | [`shared.models.fetchModelSelections`](shared.md#fn720) |
| [按用途保存默认模型](#op298) | 待验证 | [`shared.models.saveModelSelection`](shared.md#fn725) |
| [恢复默认模型](#op299) | 待验证 | [`shared.models.resetModelSelection`](shared.md#fn723) |
| [读取工作台系统提示词](#op300) | 待验证 | [`shared.models.fetchIcSystemPrompts`](shared.md#fn717) |
| [更新系统提示词和技能](#op301) | 待验证 | [`shared.models.saveIcSystemPrompts`](shared.md#fn724) |
| [核实用量复核权限](#op302) | 待验证 | [`shared.budgetReview.manager`](shared.md#fn646) |
| [分页列出待复核账目](#op303) | 待验证 | [`shared.budgetReview.listReviews`](shared.md#fn645) |
| [读取复核详情](#op304) | 待验证 | [`shared.budgetReview.getReview`](shared.md#fn640) |
| [提交账目复核结论](#op305) | 待验证 | [`shared.budgetReview.submitReview`](shared.md#fn648) |
| [管理端查看技能分类](#op306) | 待验证 | [`ic.promptLibrary.listPromptCategories`](ic.md#fn394) |
| [管理端查看技能提示词](#op307) | 待验证 | [`ic.promptLibrary.listPromptEntries`](ic.md#fn395) |

## IC-013

Hypit 创作入口

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [预申请分片直传](#op180) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [写入授权分片](#op181) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传分片摘要](#op182) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [通过授权地址上传代理分片](#op183) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [取消视频订单](#op196) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [读取视频账单](#op198) | 待验证 | [`ic.video.videoHistory`](ic.md#fn454) |
| [账单页回查已受理任务](#op205) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [账单页按键恢复未拿到调用编号的原单](#op206) | 待验证 | [`ic.video.recoverVideoGeneration`](ic.md#fn450) |
| [预检画布版本和提案素材](#op258) | 待验证 | [`ic.hypitBuild.prepare`](ic.md#fn314) |
| [查询最近构建](#op259) | 待验证 | [`ic.hypitBuild.recent`](ic.md#fn315) |
| [核对构建进度](#op260) | 待验证 | [`ic.hypitBuild.refresh`](ic.md#fn316) |
| [提交已校验快照](#op261) | 待验证 | [`ic.hypitBuild.submit`](ic.md#fn317) |
| [按修订号取消构建](#op262) | 待验证 | [`ic.hypitBuild.cancel`](ic.md#fn311) |
| [申请成功构建的传输授权](#op263) | 待验证 | [`ic.hypitTransfer.transfer`](ic.md#fn323) |
| [校验构建文件大小和摘要后下载](#op264) | 待验证 | [`ic.hypitTransfer.transfer`](ic.md#fn323) |
| [核对媒体结果分页信息](#op265) | 待验证 | [`ic.hypitFile.loadFile`](ic.md#fn318) |
| [取回剪段或宫格文件](#op266) | 待验证 | [`ic.hypitFile.loadFile`](ic.md#fn318) |
| [列出项目原片](#op308) | 待验证 | [`ic.hypit.catalog`](ic.md#fn297) |
| [获取改编文本模型](#op309) | 待验证 | [`ic.hypit.catalog`](ic.md#fn297) |
| [获取转写档案](#op310) | 待验证 | [`ic.hypit.catalog`](ic.md#fn297) |
| [枚举可回写画布](#op311) | 待验证 | [`ic.hypit.catalog`](ic.md#fn297) |
| [读取个人参考视频](#op312) | 待验证 | [`ic.hypit.catalog`](ic.md#fn297) |
| [加载改编视频模型](#op313) | 待验证 | [`ic.video.fetchVideoModels`](ic.md#fn447) |
| [提交改编视频](#op314) | 待验证 | [`ic.video.submitVideoGeneration`](ic.md#fn451) |
| [恢复改编原单](#op315) | 待验证 | [`ic.video.recoverVideoGeneration`](ic.md#fn450) |
| [查询改编视频](#op316) | 待验证 | [`ic.video.collectVideoGeneration`](ic.md#fn443) |
| [申请改编结果下载](#op317) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [按授权链接下载改编成片](#op318) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [从授权链接导入原片](#op319) | 待验证 | [`ic.hypitStudio.resolveReplacement`](ic.md#fn321) |
| [申请复制个人视频](#op320) | 待验证 | [`ic.hypitStudio.resolveReplacement`](ic.md#fn321) |
| [下载授权个人原片并校验大小](#op321) | 待验证 | [`ic.hypitStudio.resolveReplacement`](ic.md#fn321) |
| [生成或恢复改编计划](#op322) | 待验证 | [`ic.hypitStudio.requestAnalysis`](ic.md#fn320) |
| [按版本写入改编结果](#op323) | 待验证 | [`ic.hypitStudio.writeCanvas`](ic.md#fn322) |
| [检查交接用户会话](#op324) | 待验证 | [`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) |
| [确认交接视频仍有效](#op325) | 待验证 | [`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) |
| [复核交接版本预览授权](#op326) | 待验证 | [`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) |
| [改编视频生成核价](#op329) | 待验证 | [`ic.video.confirmVideoGeneration`](ic.md#fn444) |
| [申请改编视频预览](#op330) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [通过预览授权读取改编原片或成片](#op331) | 待验证 | [`ic.video.fetchVideoReadGrant`](ic.md#fn448) |
| [上传本地或个人原片](#op332) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [登记改编原片版本](#op333) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [检查合成视频媒体信息](#op334) | 边界 | local |
| [编译SVML和预览导出清单](#op335) | 边界 | local |
| [导出改编方案](#op336) | 边界 | local |
| [停止查询和移除本地跟踪](#op337) | 边界 | local |
| [在真实存储环境核对助手构建文件取回](#op338) | 待验证 | gap |
| [改编项目准入](#op339) | 边界 | server |

## IC-014

Popost 视频创作

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [预申请分片直传](#op180) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [写入授权分片](#op181) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传分片摘要](#op182) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [通过授权地址上传代理分片](#op183) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [检查交接用户会话](#op324) | 待验证 | [`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) |
| [确认交接视频仍有效](#op325) | 待验证 | [`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) |
| [复核交接版本预览授权](#op326) | 待验证 | [`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) |
| [列出编排引擎和许可](#op340) | 待验证 | [`ic.popost.fetchPopostEngines`](ic.md#fn381) |
| [查询场景工程列表](#op341) | 待验证 | [`ic.popost.fetchPopostProjects`](ic.md#fn382) |
| [读取场景和渲染记录](#op342) | 待验证 | [`ic.popost.fetchPopostDetail`](ic.md#fn380) |
| [创建场景工程](#op343) | 待验证 | [`ic.popost.createPopostProject`](ic.md#fn377) |
| [更新场景编排及旁白](#op344) | 待验证 | [`ic.popost.updatePopostProject`](ic.md#fn386) |
| [生成场景预览](#op345) | 待验证 | [`ic.popost.createPopostRender`](ic.md#fn378) |
| [请求渲染打包](#op346) | 待验证 | [`ic.popost.createPopostRender`](ic.md#fn378) |
| [重试渲染](#op347) | 待验证 | [`ic.popost.retryPopostRender`](ic.md#fn385) |
| [申请成片下载](#op348) | 待验证 | [`ic.popost.createPopostDownloadGrant`](ic.md#fn376) |
| [获取预览媒体](#op349) | 待验证 | [`ic.popost.fetchPlaybackBlob`](ic.md#fn379) |
| [选择场景素材](#op350) | 待验证 | [`ic.video.fetchVideoAssets`](ic.md#fn445) |
| [查询可导入的场景模板](#op351) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取场景源工程](#op352) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [解析场景包媒体地址](#op353) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [教程场景转为可编辑工程](#op354) | 待验证 | [`ic.popost.createPopostProject`](ic.md#fn377) |
| [查询配音和语音处理能力](#op355) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [上传配音参考音视频](#op356) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [登记配音参考版本](#op357) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [通过短时授权下载成片](#op358) | 待验证 | [`ic.popost.createPopostDownloadGrant`](ic.md#fn376) |
| [场景项目准入](#op359) | 边界 | server |

## IC-015

视频复刻

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [预申请分片直传](#op180) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [写入授权分片](#op181) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [核验直传分片摘要](#op182) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [通过授权地址上传代理分片](#op183) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [为复刻工程复制只读示例](#op283) | 待验证 | [`shared.bundles.bundleClient.copy`](shared.md#fn658) |
| [保存复刻示例个人副本](#op284) | 待验证 | [`shared.bundles.bundleClient.save`](shared.md#fn662) |
| [初始化复刻替换素材上传](#op327) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [登记复刻替换素材版本](#op328) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [查询配音和语音处理能力](#op355) | 待验证 | [`shared.models.fetchModelCapabilities`](shared.md#fn718) |
| [上传配音参考音视频](#op356) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [登记配音参考版本](#op357) | 待验证 | [`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) |
| [查询参考片所属项目](#op360) | 待验证 | [`ic.remake.listRemakeProjects`](ic.md#fn404) |
| [列出项目参考片](#op361) | 待验证 | [`ic.remake.listReferences`](ic.md#fn403) |
| [以资产和版本登记参考片](#op362) | 待验证 | [`ic.remake.importReference`](ic.md#fn401) |
| [列出参考片取帧](#op363) | 待验证 | [`ic.remake.listFrames`](ic.md#fn402) |
| [按时间点发起取帧](#op364) | 待验证 | [`ic.remake.createFrame`](ic.md#fn400) |
| [核对未决取帧](#op365) | 待验证 | [`ic.remake.reconcileFrame`](ic.md#fn405) |
| [上传并导入参考视频](#op366) | 待验证 | [`ic.remakeUpload.uploadReferenceVideo`](ic.md#fn420) |
| [枚举复刻引擎](#op367) | 待验证 | [`ic.remakePlan.listRemakeEngines`](ic.md#fn411) |
| [按参考片查询复刻方案](#op368) | 待验证 | [`ic.remakePlan.listRemakePlans`](ic.md#fn412) |
| [打开分镜及审计详情](#op369) | 待验证 | [`ic.remakePlan.getRemakePlan`](ic.md#fn410) |
| [复刻运行后刷新详情取得预览授权](#op370) | 待验证 | [`ic.remakePlan.getRemakePlan`](ic.md#fn410) |
| [创建复刻方案并分析参考片](#op371) | 待验证 | [`ic.remakePlan.createRemakePlan`](ic.md#fn408) |
| [更新分镜替换素材](#op372) | 待验证 | [`ic.remakePlan.patchRemakePlan`](ic.md#fn413) |
| [逐镜复核](#op373) | 待验证 | [`ic.remakePlan.reviewRemakeShot`](ic.md#fn417) |
| [查询未决分析](#op374) | 待验证 | [`ic.remakePlan.reconcileRemakeAnalysis`](ic.md#fn414) |
| [取消分析](#op375) | 待验证 | [`ic.remakePlan.cancelRemakeAnalysis`](ic.md#fn406) |
| [预览复刻视频](#op376) | 待验证 | [`ic.remakePlan.runRemakePreviewOrExport`](ic.md#fn418) |
| [生成复刻导出](#op377) | 待验证 | [`ic.remakePlan.runRemakePreviewOrExport`](ic.md#fn418) |
| [取消复刻任务](#op378) | 待验证 | [`ic.remakePlan.cancelRemakeRun`](ic.md#fn407) |
| [恢复未决复刻任务](#op379) | 待验证 | [`ic.remakePlan.recoverRemakeRun`](ic.md#fn415) |
| [申请复刻下载授权](#op380) | 待验证 | [`ic.remakePlan.requestRemakeGrant`](ic.md#fn416) |
| [查询可导入复刻工程](#op381) | 待验证 | [`shared.bundles.bundleClient.list`](shared.md#fn660) |
| [读取复刻工程原始映射](#op382) | 待验证 | [`shared.bundles.bundleClient.detail`](shared.md#fn659) |
| [解析复刻源片地址](#op383) | 待验证 | [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) |
| [核对复刻工作空间](#op384) | 边界 | server |
| [显示复刻预览图](#op385) | 待验证 | [`ic.remakePlan.getRemakePlan`](ic.md#fn410) |
| [下载当前复刻运行产物](#op386) | 待验证 | [`ic.remakePlan.downloadRemakeGrant`](ic.md#fn409) |

## IC-016

视频深度捕捉

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [创建深度捕捉任务](#op387) | 待验证 | [`ic.depth.submitDepthJob`](ic.md#fn279) |
| [列出深度任务状态](#op388) | 待验证 | [`ic.depth.listDepthJobs`](ic.md#fn277) |
| [协调异步深度任务](#op389) | 待验证 | [`ic.depth.reconcileDepthJob`](ic.md#fn278) |
| [取消未回写任务](#op390) | 待验证 | [`ic.depth.cancelDepthJob`](ic.md#fn275) |
| [下载并校验深度视频](#op391) | 待验证 | [`ic.depth.fetchDepthVideo`](ic.md#fn276) |
| [列出深度模型](#op392) | 待验证 | [`ic.depthSource.profiles`](ic.md#fn282) |
| [核对源片版本](#op393) | 待验证 | [`ic.depthSource.currentVersion`](ic.md#fn280) |
| [申请源片读取授权](#op394) | 待验证 | [`ic.depthSource.loadOriginal`](ic.md#fn281) |
| [校验源片摘要和时间轴](#op395) | 待验证 | [`ic.depthSource.loadOriginal`](ic.md#fn281) |
| [获取源片时间基和画面时钟](#op396) | 待验证 | [`shared.preview.ensurePreviewProxy`](shared.md#fn741) |
| [释放深度校准预览租约](#op397) | 待验证 | [`shared.preview.releasePreviewLease`](shared.md#fn745) |
| [校准帧时钟和轨迹](#op398) | 边界 | local |

## IC-017

脚本视频与示例工程

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [列出只读示例](#op399) | 待验证 | [`ic.scriptVideo.fetchScriptExamples`](ic.md#fn430) |
| [打开示例脚本](#op400) | 待验证 | [`ic.scriptVideo.fetchScriptExample`](ic.md#fn429) |
| [预览脚本分镜](#op401) | 待验证 | [`ic.scriptVideo.previewScript`](ic.md#fn434) |
| [按用途加载生成配置](#op402) | 待验证 | [`ic.scriptVideo.fetchScriptProfiles`](ic.md#fn431) |
| [列出个人脚本副本](#op403) | 待验证 | [`ic.scriptVideo.fetchScriptCopies`](ic.md#fn427) |
| [从示例另存个人副本](#op404) | 待验证 | [`ic.scriptVideo.createScriptCopy`](ic.md#fn424) |
| [读取脚本副本](#op405) | 待验证 | [`ic.scriptVideo.fetchScriptCopy`](ic.md#fn428) |
| [保存脚本副本和分镜](#op406) | 待验证 | [`ic.scriptVideo.updateScriptCopy`](ic.md#fn441) |
| [停止分镜任务](#op407) | 待验证 | [`ic.scriptVideo.stopScriptTasks`](ic.md#fn440) |
| [视频任务核价](#op408) | 待验证 | [`ic.scriptVideo.confirmScriptVideo`](ic.md#fn422) |
| [脚本视频确认前按原用途复核模型版本](#op409) | 待验证 | [`ic.scriptVideo.fetchScriptProfiles`](ic.md#fn431) |
| [确认视频核价并提交](#op410) | 待验证 | [`ic.scriptVideo.confirmScriptVideo`](ic.md#fn422) |
| [重试失败分镜](#op411) | 待验证 | [`ic.scriptVideo.retryScriptTasks`](ic.md#fn437) |
| [查询渲染记录](#op412) | 待验证 | [`ic.scriptVideo.fetchScriptRenders`](ic.md#fn432) |
| [发起隔离渲染](#op413) | 待验证 | [`ic.scriptVideo.createScriptRender`](ic.md#fn425) |
| [重试失败渲染](#op414) | 待验证 | [`ic.scriptVideo.retryScriptRender`](ic.md#fn436) |
| [创建成片归档](#op415) | 待验证 | [`ic.scriptVideo.createScriptArchive`](ic.md#fn423) |
| [查询归档状态](#op416) | 待验证 | [`ic.scriptVideo.fetchScriptArchive`](ic.md#fn426) |
| [重试归档](#op417) | 待验证 | [`ic.scriptVideo.retryScriptArchive`](ic.md#fn435) |
| [获取成片下载授权](#op418) | 待验证 | [`ic.scriptVideo.grantScriptDownload`](ic.md#fn433) |
| [用教程脚本创建个人副本](#op419) | 待验证 | [`ic.scriptVideo.createScriptCopy`](ic.md#fn424) |
| [播放脚本渲染结果](#op420) | 待验证 | [`ic.scriptVideo.retryScriptRender`](ic.md#fn436) |
| [下载脚本渲染归档](#op421) | 待验证 | [`ic.scriptVideo.grantScriptDownload`](ic.md#fn433) |
| [脚本项目准入](#op422) | 边界 | server |

## 操作明细

### op1

**读取已授权节点工作流版本** · IC-003 · 待验证 · api

[`ic.nodeWorkflow.listNodeWorkflows`](ic.md#fn366) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=media.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeWorkflow.tsx) · [用例](../../apps/web/test/ic-node-workflow.spec.mts) · [旧表 1 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L2) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L2)

### op2

**回读节点输入和画布版本** · IC-003 · 待验证 · api

[`ic.nodeWorkflow.saveNodeWorkflow`](ic.md#fn368) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeWorkflow.tsx) · [用例](../../apps/web/test/ic-node-workflow.spec.mts) · [旧表 2 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L3) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L3)

### op3

**保存工作流绑定及输入映射** · IC-003 · 待验证 · api

[`ic.nodeWorkflow.saveNodeWorkflow`](ic.md#fn368) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeWorkflow.tsx) · [用例](../../apps/web/test/ic-node-workflow.spec.mts) · [旧表 3 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L4) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L4)

### op4

**核验节点工作流版本和输入** · IC-003 · 待验证 · api

[`ic.nodeWorkflow.runNodeWorkflow`](ic.md#fn367) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/preflight` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.preflightProjectGeneration](routes.md#r512) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeWorkflow.tsx) · [用例](../../apps/web/test/ic-node-workflow.spec.mts) · [旧表 4 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L5) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L5)

### op5

**提交节点工作流任务** · IC-003 · 待验证 · api

[`ic.nodeWorkflow.runNodeWorkflow`](ic.md#fn367) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeWorkflow.tsx) · [用例](../../apps/web/test/ic-node-workflow.spec.mts) · [旧表 5 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L6) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L6)

### op6

**查回工作流原单和输出** · IC-003 · 待验证 · api

[`ic.nodeWorkflow.runNodeWorkflow`](ic.md#fn367) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/{invocationId}?kind=workflow&count=1` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collectGeneratedArtifacts](routes.md#r157) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeWorkflow.tsx) · [用例](../../apps/web/test/ic-node-workflow.spec.mts) · [旧表 6 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L7) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L7)

### op7

**画布列表** · IC-001 · 待验证 · api

[`ic.canvas.listCanvases`](ic.md#fn241) · `GET /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.listCanvases](routes.md#r41) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-collection.ts) · [用例](../../apps/web/test/ic-001b-canvas-archive.spec.mts) · [旧表 7 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L8)

### op8

**打开指定画布** · IC-001 · 待验证 · api

[`ic.canvas.openCanvas`](ic.md#fn243) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-selection.ts) · [用例](../../apps/web/test/ic-001b-canvas-archive.spec.mts) · [旧表 8 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L9)

### op9

**新建空白画布** · IC-001 · 待验证 · api

[`ic.canvas.manageCanvas`](ic.md#fn242) · `POST /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.createCanvas](routes.md#r284) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-workspace.ts) · [用例](../../apps/web/test/ui-004-canvas-browser.test.mts) · [旧表 9 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L10)

### op10

**首页提交需求并创建助手画布** · IC-001 · 待验证 · api

[`ic.canvas.manageCanvas`](ic.md#fn242) · `POST /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.createCanvas](routes.md#r284) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/ic-start/prompt-start.ts) · [用例](../../apps/web/test/ic-prompt-start.spec.mts) · [旧表 10 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L11) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L8)

### op11

**按版本复制画布** · IC-001 · 待验证 · api

[`ic.canvas.manageCanvas`](ic.md#fn242) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/copy` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.copyCanvas](routes.md#r297) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-workspace.ts) · [用例](../../apps/web/test/ui-004-canvas-browser.test.mts) · [旧表 11 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L12)

### op12

**删除指定版本画布** · IC-001 · 待验证 · api

[`ic.canvas.manageCanvas`](ic.md#fn242) · `DELETE /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.deleteCanvas](routes.md#r2) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-workspace.ts) · [用例](../../apps/web/test/ui-004-canvas-browser.test.mts) · [旧表 12 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L13)

### op13

**重命名画布** · IC-001 · 待验证 · api

[`ic.canvas.renameCanvas`](ic.md#fn244) · `PATCH /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.renameCanvas](routes.md#r213) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-editor.ts) · [用例](../../apps/web/test/ui-004-canvas-browser.test.mts) · [旧表 13 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L14)

### op14

**按选择顺序导出 v3 画布清单与媒体摘要** · IC-001 · 待验证 · api

[`ic.canvasPackage.exportCanvasPackage`](ic.md#fn268) · `POST /api/ic/canvas/{workspaceId}/canvases/export` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.exportCanvasPackage](routes.md#r306) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasBatch.tsx) · [用例](../../apps/web/test/ic-archive-multi.spec.mts) · [旧表 14 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L15)

### op15

**回导选中的 v3 画布清单与媒体摘要** · IC-001 · 待验证 · api

[`ic.canvasPackage.importCanvasPackage`](ic.md#fn270) · `POST /api/ic/canvas/{workspaceId}/canvases/import` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.importCanvasPackage](routes.md#r307) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasManifest.tsx) · [用例](../../apps/web/test/ic-manifest-import.spec.mts) · [旧表 15 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L16) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L9)

### op16

**多选 ZIP 在取件和交付时核对画布空间授权** · IC-001 · 待验证 · api

[`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasBatch.tsx) · [用例](../../apps/web/test/ic-archive-multi.spec.mts) · [旧表 16 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L17)

### op17

**多选 ZIP 核对取件前后登录账号** · IC-001 · 待验证 · api

[`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasBatch.tsx) · [用例](../../apps/web/test/ic-archive-multi.spec.mts) · [旧表 17 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L18)

### op18

**按选择顺序取回同版授权归档并合为一个 ZIP** · IC-001 · 待验证 · api

[`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/archive` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.exportCanvasArchive](routes.md#r43) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasBatch.tsx) · [用例](../../apps/web/test/ic-archive-multi.spec.mts) · [旧表 18 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L19)

### op19

**多选 ZIP 交付前复核全部选中画布状态和版本** · IC-001 · 待验证 · api

[`ic.canvasPackage.exportCanvasSelectionArchive`](ic.md#fn269) · `GET /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.listCanvases](routes.md#r41) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasBatch.tsx) · [用例](../../apps/web/test/ic-archive-multi.spec.mts) · [旧表 19 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L20)

### op20

**导入归档并读取缺件报告** · IC-001 · 待验证 · api

[`ic.canvas.importCanvasArchive`](ic.md#fn239) · `POST /api/ic/canvas/{workspaceId}/canvases/archive/import` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.importCanvasArchive](routes.md#r303) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-import.ts) · [用例](../../apps/web/test/ic-001b-canvas-archive.spec.mts) · [旧表 20 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L21)

### op21

**导出画布压缩包** · IC-001 · 待验证 · api

[`ic.canvas.exportCanvasArchive`](ic.md#fn238) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/archive` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.exportCanvasArchive](routes.md#r43) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-export.ts) · [用例](../../apps/web/test/ic-001b-canvas-archive.spec.mts) · [旧表 21 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L22)

### op22

**保存节点关系和视图** · IC-001 · 待验证 · api

[`ic.canvas.saveCanvasDocument`](ic.md#fn245) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-editor.ts) · [用例](../../apps/web/test/ic-001b-canvas-archive.spec.mts) · [旧表 22 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L23)

### op23

**核对画布工作空间授权** · IC-001 · 待验证 · api

[`ic.canvasAccess.checkCanvas`](ic.md#fn247) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasArchiveWorkbench.tsx) · [用例](../../apps/web/test/ic-late-authority.spec.mts) · [旧表 23 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L24)

### op24

**核对素材面板项目权限** · IC-001 · 待验证 · api

[`ic.canvasAccess.sourceActor`](ic.md#fn248) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardTools.tsx) · [用例](../../apps/web/test/ui-ux-canvas-sources.spec.mts) · [旧表 24 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L25)

### op25

**复用面板前复核授权** · IC-001 · 待验证 · api

[`ic.canvasAccess.sourceActor`](ic.md#fn248) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardTools.tsx) · [用例](../../apps/web/test/ui-ux-canvas-sources.spec.mts) · [旧表 25 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L26)

### op26

**识别素材面板当前用户** · IC-001 · 待验证 · api

[`ic.canvasAccess.sourceActor`](ic.md#fn248) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardTools.tsx) · [用例](../../apps/web/test/ui-ux-canvas-sources.spec.mts) · [旧表 26 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L27)

### op27

**读取并校验教程归档媒体** · IC-001 · 待验证 · api

[`ic.canvasBundle.boardFile`](ic.md#fn249) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BundleShelf.tsx) · [用例](../../apps/web/test/business-fields-ic-archive.spec.mts) · [旧表 27 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L28) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L10)

[关联断言 · 静态 L8](../../apps/web/test/business-fields-ic-archive.spec.mts#L8)

### op28

**生成教程画布导入 ZIP** · IC-001 · 边界 · local

[入口](../../apps/web/lib/ic/canvas/bundle-archive.ts) · [用例](../../apps/web/test/business-fields-ic-archive.spec.mts) · [旧表 28 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L29)

boardFile 校验媒体后调用 board-zip.ts 生成 projects.json 和文件目录。复制后再导出核对内容。

### op29

**浏览只读教程及副本** · IC-001 / IC-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-001/canvas/BundleShelf.tsx) · [用例](../../apps/web/test/ic-data.spec.mts) · [旧表 29 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L30)

### op30

**打开教程详情** · IC-001 / IC-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-001/canvas/BundleShelf.tsx) · [用例](../../apps/web/test/ic-data.spec.mts) · [旧表 30 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L31)

### op31

**解析教程媒体地址** · IC-001 / IC-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/lib/ic/canvas/bundle-archive.ts) · [用例](../../apps/web/test/ic-data.spec.mts) · [旧表 31 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L32)

构造教程媒体链接，实际读取和摘要校验由 boardFile 执行。

### op32

**进入画布前读取会话和工作空间** · IC-001 · 边界 · server

[入口](../../apps/web/app/ic-001/canvas/page.tsx) · [用例](../../apps/web/test/ui-004-canvas-browser.test.mts) · [旧表 32 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L33)

服务端读取会话，浏览器入口不接收Cookie。

### op33

**拖拽节点与缩放画布** · IC-002 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/use-board-gestures.ts) · [用例](../../apps/web/test/ic-002-canvas-view-browser.test.mts) · [旧表 33 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L34)

视口和节点在浏览器更新，持久化共用IC-001文档保存。

### op34

**小地图定位** · IC-002 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/BoardMap.tsx) · [用例](../../apps/web/test/ic-002-viewport.test.mts) · [旧表 34 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L35)

按节点范围计算视口坐标。

### op35

**框选与吸附** · IC-002 · 边界 · local

[入口](../../apps/web/app/ic-002/canvas-lab/use-canvas-interactions.ts) · [用例](../../apps/web/test/ic-002-viewport.test.mts) · [旧表 35 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L36)

本地几何和选区运算，无独立服务端请求。

### op36

**分组及移动** · IC-002 · 边界 · local

[入口](../../apps/web/app/ic-002/canvas-lab/grouping.ts) · [用例](../../apps/web/test/ic-002-group-drag.test.mts) · [旧表 36 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L37)

分组变更随文档保存。

### op37

**快捷键与撤销重做** · IC-002 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/use-board.ts) · [用例](../../apps/web/test/ic-002-history-browser.test.mts) · [旧表 37 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L38)

编辑历史保持在浏览器。

### op38

**复制已保存的画布选区为跨画布快照** · IC-002 · 待验证 · api

[`ic.canvasClipboard.copySelection`](ic.md#fn250) · `POST /api/ic/canvas/{workspaceId}/canvases/clipboard/copy` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.copyCanvasClipboard](routes.md#r304) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-001/canvas/board-clipboard.ts) · [用例](../../apps/web/test/business-ic-clipboard.spec.mts) · [旧表 38 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L39) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L11)

[关联断言 · 静态 L16](../../apps/web/test/business-ic-clipboard.spec.mts#L16)

按源画布 ID、保存版本及所选节点或分组 ID 创建快照。系统剪贴板仅写令牌，不上传节点正文。

### op39

**将跨画布快照粘贴到当前视口** · IC-002 · 待验证 · api

[`ic.canvasClipboard.pasteSelection`](ic.md#fn251) · `POST /api/ic/canvas/{workspaceId}/canvases/clipboard/paste` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.pasteCanvasClipboard](routes.md#r305) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-001/canvas/board-clipboard.ts) · [用例](../../apps/web/test/business-ic-clipboard.spec.mts) · [旧表 39 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L40) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L12)

令牌通过本地格式检查后按目标版本、视口和本次幂等键提交。仅接受对应目标的下一版和有效新节点 ID，素材失效时提示待处理。

### op40

**剪贴板粘贴媒体** · IC-002 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/board-clipboard.ts) · [用例](../../apps/web/test/ic-002-clipboard-browser.test.mts) · [旧表 40 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L41)

浏览器读取剪贴板并转换媒体节点。

### op41

**视频定点取帧回写** · IC-003 · 待验证 · api

[`ic.canvas.captureCanvasFrame`](ic.md#fn236) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/frame` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.captureCanvasFrame](routes.md#r299) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-frame.ts) · [用例](../../apps/web/test/ic-003-canvas-frame-browser.test.mts) · [旧表 41 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L42)

### op42

**分离音轨生成相连节点** · IC-003 · 待验证 · api

[`ic.canvas.deriveCanvasMedia`](ic.md#fn237) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/derive` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.deriveCanvasMedia](routes.md#r298) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-derive.ts) · [用例](../../apps/web/test/ic-003-derive.spec.mts) · [旧表 42 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L43)

### op43

**裁剪媒体并保留原节点** · IC-003 · 待验证 · api

[`ic.canvas.deriveCanvasMedia`](ic.md#fn237) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/derive` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.deriveCanvasMedia](routes.md#r298) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-canvas-derive.ts) · [用例](../../apps/web/test/ic-003-derive.spec.mts) · [旧表 43 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L44)

### op44

**解码归档音频波形** · IC-003 · 待验证 · api

[`ic.canvasMedia.readPeaks`](ic.md#fn257) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/media-range-preview.ts) · [用例](../../apps/web/test/business-ic-canvas-audio.spec.mts) · [旧表 44 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L45) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L13)

### op45

**读取并核验已归档的全景原件** · IC-003 · 待验证 · api

[`ic.canvasMedia.archivedImage`](ic.md#fn253) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-panorama-pixels.ts) · [用例](../../apps/web/test/business-ic-canvas-panorama.spec.mts) · [旧表 45 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L46) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L14)

[关联断言 · 静态 L23](../../apps/web/test/business-ic-canvas-panorama.spec.mts#L23)

### op46

**获取可定位的同源媒体** · IC-003 · 待验证 · api

[`ic.canvasMedia.localPreview`](ic.md#fn255) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/media-range-preview.ts) · [用例](../../apps/web/test/ic-001-preview-stale.spec.mts) · [旧表 46 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L47)

### op47

**构造归档节点预览地址** · IC-003 · 待验证 · api

[`ic.canvasMedia.previewBase`](ic.md#fn256) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/ic-001/canvas/BoardArchiveMedia.tsx) · [用例](../../apps/web/test/ic-001-preview-stale.spec.mts) · [旧表 47 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L48)

仅构造同源预览地址，读取由媒体元素或下载客户端执行。

### op48

**按图片节点的素材引用选择授权入口** · IC-003 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/BoardImageTools.tsx) · [用例](../../apps/web/test/ic-003-png-join.spec.mts) · [旧表 48 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L49)

asset(node) 只解析 metadata.assetReference 的素材和版本编号。未绑定的本地图可新建授权副本，已有引用的图片可授权给项目。

### op49

**追加 PNG 前保存画布脏稿** · IC-003 · 待验证 · api

[`ic.canvasPng.appendPng`](ic.md#fn271) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardPng.tsx) · [用例](../../apps/web/test/business-ic-png-html.spec.mts) · [旧表 49 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L50)

appendPng(input, pieces, saved) 在 board.dirty 时以原 expectedVersion 保存当前 snapshot，核对版本加一后回调 saved 并按新版追加。未保存的个人素材阻止提交。切号和版本冲突见 ic-003-png-join.spec.mts。

### op50

**按来源节点追加单张 PNG 原件** · IC-003 · 待验证 · api

[`ic.canvasPng.appendPng`](ic.md#fn271) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/png?expectedVersion={expectedVersion}&sourceNodeId={sourceNodeId}&nodeId={nodeId}&x={x}&y={y}&sha256={sha256}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.savePng](routes.md#r300) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardPng.tsx) · [用例](../../apps/web/test/business-ic-png.spec.mts) · [旧表 50 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L51) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L15)

[关联断言 · 静态 L208](../../apps/web/test/business-ic-png.spec.mts#L208)

image/png 原始字节，坐标保留至多六位小数，摘要取上传内容。超限不发请求，版本冲突不追写。成功回执及实际文件见 business-ic-png-html.spec.mts 和 ic-003-png-join.spec.mts。

### op51

**以 ZIP 一次追加多张 PNG 切片** · IC-003 · 待验证 · api

[`ic.canvasPng.appendPng`](ic.md#fn271) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/png?expectedVersion={expectedVersion}&sourceNodeId={sourceNodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.savePng](routes.md#r300) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardPng.tsx) · [用例](../../apps/web/test/ic-003-png-join.spec.mts) · [旧表 51 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L52)

application/zip 中 manifest.json 的 items 记录节点、坐标及 SHA-256，图片从 0.png 开始编号。正式用例核对四块拼接像素和连线，独立解包比对见 business-ic-png-html.spec.mts。

### op52

**PNG 追加结果未知时回读画布** · IC-003 · 待验证 · api

[`ic.canvasPng.appendPng`](ic.md#fn271) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardPng.tsx) · [用例](../../apps/web/test/ic-003-png-join.spec.mts) · [旧表 52 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L53)

追加响应丢失只回读一次，不重复 POST。确认画布版本、节点摘要、存储键、素材引用与来源连线。摘要不符拒绝见 business-ic-png.spec.mts，ZIP 回读见 business-ic-png-html.spec.mts。

### op53

**项目授权前核验同版画布原件** · IC-003 · 待验证 · api

[`ic.canvasPng.verifyOriginal`](ic.md#fn274) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-001/canvas/BoardPng.tsx) · [用例](../../apps/web/test/business-ic-png.spec.mts) · [旧表 53 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L54) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L16)

[关联断言 · 静态 L48](../../apps/web/test/business-ic-png.spec.mts#L48)

verifyOriginal(canvas, node, src, signal) 核对已保存节点的存储键和素材版本。BoardArchiveMedia.tsx 用 previewBase 和节点编号构造 src。请求 Range bytes=0-11，禁止重定向，只接受 206、图片类型和 12 字节响应。共享入口实测见 business-ic-png-html.spec.mts。

### op54

**将画布图片指定版本授权给可写项目** · IC-003 · 待验证 · api

[`ic.canvasPng.grant`](ic.md#fn273) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.attachReference](routes.md#r362) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardPng.tsx) · [用例](../../apps/web/test/ic-003-png-join.spec.mts) · [旧表 54 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L55)

grant(workspace, canvas, node, project, signal) 提交 versionId 和 sourceCanvas 的 canvasId、version、nodeId。复核 active 引用所属项目、素材及版本。拒绝不降级，授权本身不调用模型。错版回执见 business-ic-png.spec.mts。

### op55

**按节点类型列出模型能力** · IC-003 · 待验证 · api

[`ic.canvasNodes.nodeProfiles`](ic.md#fn259) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose={purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-node-prompt.ts) · [用例](../../apps/web/test/qa-icwire-nodes.test.mts) · [旧表 55 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L56)

### op56

**保存本人画布节点固定版本** · IC-011 · 待验证 · api

[`ic.canvasLibrary.saveNode`](ic.md#fn252) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/canvas-library/{canvasId}/nodes/{nodeId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[CanvasLibraryController.save](routes.md#r593) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BoardLibrary.tsx) · [用例](../../apps/web/test/ic-lib-node.spec.mts) · [旧表 56 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L57)

### op57

**登记和恢复节点原单并写回固定版本** · IC-003 · 待验证 · api

[`ic.nodeWriteback.nodeOrder`](ic.md#fn369) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/node-orders` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.nodeOrders](routes.md#r302) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/ic-node-writeback.spec.mts) · [旧表 57 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L58) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L17)

### op58

**原位替换节点素材版本** · IC-003 · 待验证 · api

[`ic.nodeMediaEdit.replaceNodeMedia`](ic.md#fn362) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/node-media` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.editNodeMedia](routes.md#r301) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodeMediaReplace.tsx) · [用例](../../apps/web/test/ic-node-media-edit.spec.mts) · [旧表 58 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L59) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L18)

### op59

**生成文本节点** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/invocations` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.submitInvocation](routes.md#r342) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/ic-003-generation.test.mts) · [旧表 59 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L60)

### op60

**回查文本节点原单** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/invocations/{invocationId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.getInvocation](routes.md#r71) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/ic-003-generation.test.mts) · [旧表 60 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L61)

### op61

**合成语音节点** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/speech/syntheses` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.submitSynthesis](routes.md#r584) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/business-fields-ic-node.spec.mts) · [旧表 61 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L62) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L19)

[关联断言 · 静态 L26](../../apps/web/test/business-fields-ic-node.spec.mts#L26)

### op62

**回查语音合成** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/speech/syntheses/{synthesisId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.getSynthesis](routes.md#r202) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/business-fields-ic-node.spec.mts) · [旧表 62 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L63) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L20)

[关联断言 · 静态 L26](../../apps/web/test/business-fields-ic-node.spec.mts#L26)

### op63

**节点生图预检** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/preflight` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.preflightProjectGeneration](routes.md#r512) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/ic-003-generation.test.mts) · [旧表 63 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L64)

### op64

**提交节点生图** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/qa-icwire-nodes.test.mts) · [旧表 64 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L65)

### op65

**回查节点图片** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/{invocationId}?kind=image&count={count}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collectGeneratedArtifacts](routes.md#r157) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/qa-icwire-nodes.test.mts) · [旧表 65 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L66)

### op66

**回收草稿并核对转正凭证** · IC-003 · 待验证 · api

[`ic.canvasNodes.promotionRequest`](ic.md#fn262) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/collect` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collect](routes.md#r515) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-draft.tsx) · [用例](../../apps/web/test/ic-video-draft.spec.mts) · [旧表 66 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L67)

### op67

**按调用编号回查旧草稿** · IC-003 · 待验证 · api

[`ic.canvasNodes.promotionRequest`](ic.md#fn262) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/{invocationId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collectGeneratedArtifacts](routes.md#r157) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-draft.tsx) · [用例](../../apps/web/test/ic-video-draft.spec.mts) · [旧表 67 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L68)

### op68

**按原键恢复转正订单** · IC-003 · 待验证 · api

[`ic.canvasNodes.promoteDraft`](ic.md#fn261) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recover](routes.md#r517) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-draft.tsx) · [用例](../../apps/web/test/ic-video-draft.spec.mts) · [旧表 68 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L69)

### op69

**核对草稿转正报价** · IC-003 · 待验证 · api

[`ic.canvasNodes.promoteDraft`](ic.md#fn261) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/quote` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.quote](routes.md#r516) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-draft.tsx) · [用例](../../apps/web/test/ic-video-draft.spec.mts) · [旧表 69 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L70)

### op70

**预检草稿转正参数** · IC-003 · 待验证 · api

[`ic.canvasNodes.promoteDraft`](ic.md#fn261) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/preflight` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.preflightProjectGeneration](routes.md#r512) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-draft.tsx) · [用例](../../apps/web/test/ic-video-draft.spec.mts) · [旧表 70 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L71)

### op71

**确认提交草稿转正** · IC-003 · 待验证 · api

[`ic.canvasNodes.promoteDraft`](ic.md#fn261) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-draft.tsx) · [用例](../../apps/web/test/ic-video-draft.spec.mts) · [旧表 71 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L72)

### op72

**保存视频配置前核对模型版本** · IC-003 · 待验证 · api

[`ic.canvasNodes.saveVideoField`](ic.md#fn266) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?generation=video` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-shots.tsx) · [用例](../../apps/web/test/ic-video-shots.spec.mts) · [旧表 72 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L73)

### op73

**核对元素所属项目素材** · IC-003 · 待验证 · api

[`ic.canvasNodes.saveVideoField`](ic.md#fn266) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-shots.tsx) · [用例](../../apps/web/test/ic-video-elements.spec.mts) · [旧表 73 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L74)

### op74

**保存视频节点分镜与元素配置** · IC-003 · 待验证 · api

[`ic.canvasNodes.saveVideoField`](ic.md#fn266) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-video-shots.tsx) · [用例](../../apps/web/test/ic-video-shots.spec.mts) · [旧表 74 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L75)

### op75

**批量节点逐笔送单** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNodes`](ic.md#fn264) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/qa-icwire-nodes.test.mts) · [旧表 75 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L76)

### op76

**保存节点生成结果** · IC-003 · 待验证 · api

[`ic.canvasNodes.saveNodeText`](ic.md#fn265) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 76 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L77) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L21)

### op77

**理解连接图片** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/vision` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.visionProjectSample](routes.md#r519) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/business-ic-canvas-vision.spec.mts) · [旧表 77 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L78) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L22)

[关联断言 · 静态 L79](../../apps/web/test/business-ic-canvas-vision.spec.mts#L79)

### op78

**看图查原单和保存前复核** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/vision/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recoverVision](routes.md#r520) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/canvas/canvas-node-client.ts) · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 78 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L79) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L23)

携原请求与原键查单，保存前再次复核。预算有无两种服务端场景另见 ic-003-reverse-prompt.spec.mts。

### op79

**节点分单恢复** · IC-003 · 待验证 · api

[`ic.image.lookupImagePart`](ic.md#fn327) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recoverImage](routes.md#r513) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/canvas/canvas-node-client.ts) · [用例](../../apps/web/test/business-fields-ic-node.spec.mts) · [旧表 79 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L80) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L24)

### op80

**查询可用图片模型** · IC-003 / IC-007 · 待验证 · api

[`ic.imageProfiles.fetchImageCapabilities`](ic.md#fn337) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=media.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/CanvasMaskPanel.tsx) · [用例](../../apps/web/test/business-ic-canvas-vision.spec.mts) · [旧表 80 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L81) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L25)

### op81

**画布节点视频核价** · IC-003 · 待验证 · api

[`ic.video.confirmVideoGeneration`](ic.md#fn444) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/quote` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.quote](routes.md#r516) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/canvas/canvas-node-video.ts) · [用例](../../apps/web/test/ic-003-generation.test.mts) · [旧表 81 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L82)

### op82

**加载生成系统词** · IC-003 / IC-007 / IC-008 / IC-009 · 待验证 · api

[`ic.generationPrompt.readGenerationPrompt`](ic.md#fn295) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-ic-generation-prompt.ts) · [用例](../../apps/web/test/qa71-ic-system-prompts.spec.mts) · [旧表 82 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L83)

画布、图片和视频生成共用系统词读取，音频不发请求。

### op83

**送单前核对系统词版本** · IC-003 / IC-007 / IC-008 / IC-009 · 待验证 · api

[`ic.generationPrompt.verifyGenerationPrompt`](ic.md#fn296) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-ic-generation-prompt.ts) · [用例](../../apps/web/test/qa71-ic-system-prompts.spec.mts) · [旧表 83 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L84)

各生成入口送单前重读并比对正文。

### op84

**按看图账号读取固定系统词** · IC-003 · 待验证 · api

[`ic.canvasNodes.savedSystem`](ic.md#fn267) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/use-node-prompt.ts) · [用例](../../apps/web/test/business-ic-canvas-vision.spec.mts) · [旧表 84 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L85) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L26)

### op85

**节点执行前复核文档版本** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/ic-003-generation.test.mts) · [旧表 85 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L86)

### op86

**视觉调用前复核账号** · IC-003 · 待验证 · api

[`ic.canvasNodes.runNode`](ic.md#fn263) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-node-generation.tsx) · [用例](../../apps/web/test/business-ic-canvas-vision.spec.mts) · [旧表 86 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L87) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L27)

[关联断言 · 静态 L79](../../apps/web/test/business-ic-canvas-vision.spec.mts#L79)

### op87

**查询画布视频节点能力** · IC-003 · 待验证 · api

[`ic.video.fetchVideoCreationModels`](ic.md#fn446) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?generation=video` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/ic/canvas/canvas-node-client.ts) · [用例](../../apps/web/test/ic-008-generation.test.mts) · [旧表 87 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L88)

### op88

**提交视频节点** · IC-003 · 待验证 · api

[`ic.video.submitVideoGeneration`](ic.md#fn451) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/canvas/canvas-node-video.ts) · [用例](../../apps/web/test/ic-003-generation.test.mts) · [旧表 88 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L89)

### op89

**视频节点按键查原单** · IC-003 · 待验证 · api

[`ic.video.recoverVideoGeneration`](ic.md#fn450) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recover](routes.md#r517) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/canvas/canvas-node-video.ts) · [用例](../../apps/web/test/ic-003-parity-browser.test.mts) · [旧表 89 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L90)

### op90

**回查视频节点结果** · IC-003 · 待验证 · api

[`ic.video.collectVideoGeneration`](ic.md#fn443) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/collect` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collect](routes.md#r515) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/canvas/canvas-node-video.ts) · [用例](../../apps/web/test/business-ic-canvas-generation.spec.mts) · [旧表 90 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L91) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L28)

### op91

**画布蒙版编辑提交** · IC-003 / IC-007 · 待验证 · api

[`ic.image.submitImageGeneration`](ic.md#fn329) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-mask-task.ts) · [用例](../../apps/web/test/business-ic-canvas-generation.spec.mts) · [旧表 91 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L92) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L29)

### op92

**取回蒙版编辑结果** · IC-003 / IC-007 · 待验证 · api

[`ic.image.collectImageGeneration`](ic.md#fn324) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/{invocationId}?kind=image&count={count}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collectGeneratedArtifacts](routes.md#r157) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-mask-task.ts) · [用例](../../apps/web/test/business-ic-canvas-generation.spec.mts) · [旧表 92 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L93) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L30)

### op93

**持久化蒙版编辑子节点** · IC-003 / IC-007 · 待验证 · api

[`ic.canvas.saveCanvasDocument`](ic.md#fn245) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/canvas-mask-task.ts) · [用例](../../apps/web/test/business-ic-canvas-generation.spec.mts) · [旧表 93 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L94) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L31)

### op94

**保存节点提示词** · IC-003 · 待验证 · api

[`ic.canvas.saveCanvasDocument`](ic.md#fn245) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/NodePromptField.tsx) · [用例](../../apps/web/test/ic-003-config-prompt.spec.mts) · [旧表 94 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L95) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L32)

属性和节点两入口互改，刷新复制重映射，明确清空不回退。冲突另见 business-ic-canvas-generation.spec.mts，原键恢复和写入次数见 business-fields-ic-entry.spec.mts。

### op95

**连线和端口类型校验** · IC-003 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/board-model.ts) · [用例](../../apps/web/test/ic-003-graph.test.mts) · [旧表 95 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L96)

文档保存前本地处理。

### op96

**按归档版本及节点读取分组素材** · IC-002 / IC-003 · 待验证 · api

[`ic.canvasMedia.downloadEntry`](ic.md#fn254) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-001/canvas/board-download.ts) · [用例](../../apps/web/test/business-ic-group.spec.mts) · [旧表 96 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L97)

[关联断言 · 静态 L9](../../apps/web/test/business-ic-group.spec.mts#L9)

按同源预览地址取件，内嵌媒体复用读取逻辑。客户端测类型、字节和限额，分组入口与 ZIP 另测。本基线 board-download.ts 仍有同名本地实现，待接线后联验。

### op97

**按分组收集可读媒体并生成 ZIP** · IC-002 / IC-003 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/board-download.ts) · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 97 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L98)

按组读取并在导出前复核写权限。实测 ZIP 文件名、条目数、扩展名、字节及撤权后无第二次下载。

### op98

**蒙版绘制合成** · IC-003 · 边界 · local

[入口](../../apps/web/app/ic-003/media-lab/MaskPanel.tsx) · [用例](../../apps/web/test/ic-003-mask-browser.test.mts) · [旧表 98 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L99)

浏览器画布合成，提交复用图片客户端。

### op99

**计算本地音频波形** · IC-003 · 边界 · local

[入口](../../apps/web/app/ic-003/media-lab/WaveformPanel.tsx) · [用例](../../apps/web/test/ic-003-waveform-browser.test.mts) · [旧表 99 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L100)

使用本地媒体源，不调用业务端点。

### op100

**预览音频裁剪范围** · IC-003 · 边界 · local

[入口](../../apps/web/app/ic-003/media-lab/AudioTrimPanel.tsx) · [用例](../../apps/web/test/ic-003-audio-trim-browser.test.mts) · [旧表 100 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L101)

浏览器预览，派生回写单独登记。

### op101

**预览视频裁剪时间** · IC-003 · 边界 · local

[入口](../../apps/web/app/ic-003/media-lab/VideoTrimPanel.tsx) · [用例](../../apps/web/test/ic-003-video-timing-browser.test.mts) · [旧表 101 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L102)

时间轴换算在浏览器完成。

### op102

**载入音色选项时核对账号** · IC-003 · 待验证 · api

[`ic.voiceClone.loadChoices`](ic.md#fn463) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceClonePanel.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 102 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L103) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L33)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

加载后比对账号指纹，切号不继承旧许可。

### op103

**载入音色选项前复核项目写权限** · IC-003 · 待验证 · api

[`ic.voiceClone.loadChoices`](ic.md#fn463) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceClonePanel.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 103 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L104)

核对工作空间、IC 和目标项目，工作台和项目都须可写。

### op104

**载入音色选项前筛选原始音频** · IC-003 · 待验证 · api

[`ic.voiceClone.loadChoices`](ic.md#fn463) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceClonePanel.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 104 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L105)

仅活动、可写的音频素材。自有样本取当前 WAV 版本，跨项目另查引用。

### op105

**载入音色选项前核对跨项目样本** · IC-003 · 待验证 · api

[`ic.voiceClone.loadChoices`](ic.md#fn463) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.getAsset](routes.md#r90) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceClonePanel.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 105 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L106)

只接受有效项目引用锁定的原版 WAV，不跟随源项目新版。

### op106

**载入音色选项前核对专用档案** · IC-003 · 待验证 · api

[`ic.voiceClone.loadChoices`](ic.md#fn463) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceClonePanel.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 106 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L107)

仅授权可用的百炼 cosyvoice-v3.5-plus 专用档案，排除预置音色和混合能力。按档案键复核，接口不提交 configVersion。

### op107

**创建音色或刷新状态时核对账号** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 107 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L108) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L34)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

请求前后核对账号指纹。仅 lookup 跳过样本与档案重读。

### op108

**创建音色或刷新状态前复核项目写权限** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 108 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L109) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L35)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

核对工作空间、IC 和目标项目，工作台和项目都须可写。只查状态时不走此步骤。

### op109

**创建音色或刷新状态前筛选原始音频** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 109 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L110) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L36)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

仅活动、可写的音频素材。自有样本取当前 WAV 版本，跨项目另查引用。只查状态时不走此步骤。

### op110

**创建音色或刷新状态前核对跨项目样本** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.getAsset](routes.md#r90) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 110 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L111) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L37)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

只接受有效项目引用锁定的原版 WAV，不跟随源项目新版。只查状态时不走此步骤。

### op111

**创建音色或刷新状态前核对专用档案** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 111 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L112) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L38)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

仅授权可用的百炼 cosyvoice-v3.5-plus 专用档案，排除预置音色和混合能力。按档案键复核，接口不提交 configVersion。只查状态时不走此步骤。

### op112

**合成语音或恢复原单时核对账号** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 112 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L113) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L39)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

请求前后核对账号指纹。原单恢复也重新核验绑定。

### op113

**合成语音或恢复原单前复核项目写权限** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 113 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L114) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L40)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

核对工作空间、IC 和目标项目，工作台和项目都须可写。

### op114

**合成语音或恢复原单前筛选原始音频** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 114 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L115) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L41)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

仅活动、可写的音频素材。自有样本取当前 WAV 版本，跨项目另查引用。

### op115

**合成语音或恢复原单前核对跨项目样本** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.getAsset](routes.md#r90) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 115 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L116) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L42)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

只接受有效项目引用锁定的原版 WAV，不跟随源项目新版。

### op116

**合成语音或恢复原单前核对专用档案** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 116 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L117) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L43)

[关联断言 · 静态 L167](../../apps/web/test/business-ic-history-voice.spec.mts#L167)

仅授权可用的百炼 cosyvoice-v3.5-plus 专用档案，排除预置音色和混合能力。按档案键复核，接口不提交 configVersion。

### op117

**按原样本查询音色状态** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/speech/voice-clones/lookup` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.voiceClone](routes.md#r596) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 117 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L118)

只传 assetId、versionId、enrollmentProfileKey，不创建音色。重开按选择恢复。 静态 ic.js 的请求和只查不建见 business-ic-history-voice.spec.mts。

### op118

**确认许可后创建音色** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/speech/voice-clones/create` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.voiceClone](routes.md#r596) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 118 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L119)

绑定原样本版本和注册档案，附 consent=true。双击一次，换源、撤权或换版不沿用许可。

### op119

**按修订号刷新音色部署状态** · IC-003 · 待验证 · api

[`ic.voiceClone.voiceRequest`](ic.md#fn466) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/speech/voice-clones/refresh` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.voiceClone](routes.md#r596) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneActions.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 119 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L120)

携 expectedRevision 手动刷新，接受部署中回执。拒绝低修订号另见 business-ic-history-voice.spec.mts。

### op120

**使用复刻音色合成语音** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/speech/voice-clones/synthesize` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.voiceClone](routes.md#r596) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 120 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L121)

原样本和注册档案绑定 synthesisProfileKey、text、rate、idempotencyKey。正文或语速变化形成新单，双击仅一次。

### op121

**按原键找回复刻语音合成单** · IC-003 · 待验证 · api

[`ic.voiceClone.synthesisRequest`](ic.md#fn465) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/speech/voice-clones/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.voiceClone](routes.md#r596) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/ic-003-voice-clone.spec.mts) · [旧表 121 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L122)

按账号、项目、样本版本和注册档案隔离，原文、语速及合成档案决定原键。核对已知单号及音频版本，错单见 business-ic-history-voice.spec.mts。只验回执，不取音频字节。

### op122

**按复刻原单签发试听授权** · IC-003 · 待验证 · api

[`ic.voiceClone.previewAudio`](ic.md#fn464) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/speech/voice-clones/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[SpeechGatewayController.voiceClone](routes.md#r596) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 122 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L123) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L44)

只对已成功且绑定原单的复刻音频申请试听；绑定项目、样本原版本、专用档案、账号及原文、语速、合成档案，响应须为 200 且合成单号、语音、调用号、版本、摘要、类型与大小均与原单一致。错版、过期或错用途不取件，试听不调用 synthesize 或 recover；真实页面双击仅一次请求见 ic-003-voice-clone.spec.mts。

### op123

**取回并核对复刻试听音频** · IC-003 · 待验证 · api

[`ic.voiceClone.previewAudio`](ic.md#fn464) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/VoiceCloneSpeech.tsx) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 123 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L124)

只接受 GET、purpose=preview、同音频版本、未过期且无凭据的 HTTPS 或合法本机回环地址；禁用凭据、缓存与重定向，核对 HTTP 200、内容类型、长度与 SHA-256 摘要，取回后复核账号、项目、素材、专用档案与授权时效，失败不返回可播放音频。不新增 synthesize 或 recover 请求。

### op124

**配置摄像机参数** · IC-004 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/BoardInspector.tsx) · [用例](../../apps/web/test/ic-004-camera.test.mts) · [旧表 124 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L125)

焦距和光圈随节点元数据保存。

### op125

**全景投影和视角调整** · IC-004 · 边界 · local

[入口](../../apps/web/app/ic-004/panorama-lab/PanoramaViewer.tsx) · [用例](../../apps/web/test/ic-004-panorama-browser.test.mts) · [旧表 125 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L126)

浏览器按图源计算视角。

### op126

**导入导出视角参数** · IC-004 · 边界 · local

[入口](../../apps/web/app/ic-004/panorama-lab/PanoramaTransfer.tsx) · [用例](../../apps/web/test/ic-004-panorama.test.mts) · [旧表 126 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L127)

视角在本地序列化，导演台全景资源调用计入IC-005。

### op127

**核对导演台当前账号** · IC-005 · 待验证 · api

[`ic.director.directorUser`](ic.md#fn284) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/director-save.ts) · [用例](../../apps/web/test/ic-005-canvas-browser.test.mts) · [旧表 127 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L128)

### op128

**会话网关异常时区分退出与离线** · IC-005 · 待验证 · api

[`ic.director.directorUser`](ic.md#fn284) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/director-save.ts) · [用例](../../apps/web/test/business-ic-canvas-access.spec.mts) · [旧表 128 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L129) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L45)

[关联断言 · 静态 L6](../../apps/web/test/business-ic-canvas-access.spec.mts#L6)

### op129

**核对导演台写权限** · IC-005 · 待验证 · api

[`ic.director.checkWriter`](ic.md#fn283) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/director-save.ts) · [用例](../../apps/web/test/ic-005-canvas-browser.test.mts) · [旧表 129 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L130)

### op130

**请求并校验授权人偶** · IC-005 · 待验证 · api

[`ic.directorActor.loadActor`](ic.md#fn286) · `POST /api/ic/director/actor?workspaceId={workspaceId}&canvasId={canvasId}` · [BFF](../../apps/web/app/api/ic/director/actor/route.ts)

无直连匹配 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/use-ue-actor.ts) · [用例](../../apps/web/test/ic-005-models-browser.test.mts) · [旧表 130 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L131)

### op131

**保存本地模型包和缩略图** · IC-005 · 待验证 · api

[`ic.directorModels.saveModelBundle`](ic.md#fn289) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.createEntry](routes.md#r346) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/library-model.ts) · [用例](../../apps/web/test/business-ic-canvas-models.spec.mts) · [旧表 131 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L132) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L46)

[关联断言 · 静态 L45](../../apps/web/test/business-ic-canvas-models.spec.mts#L45)

### op132

**读取素材库模型并核对摘要** · IC-005 · 待验证 · api

[`ic.directorModels.readModel`](ic.md#fn288) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/model` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.model](routes.md#r80) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/business-ic-canvas-models.spec.mts) · [旧表 132 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L133) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L47)

### op133

**加载项目模型副本** · IC-005 · 待验证 · api

[`ic.directorModels.loadProjectModel`](ic.md#fn287) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/use-asset-runtime.ts) · [用例](../../apps/web/test/business-ic-canvas-models.spec.mts) · [旧表 133 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L134) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L48)

### op134

**读取并核验相连全景图** · IC-005 · 待验证 · api

[`ic.panorama.panoramaBytes`](ic.md#fn372) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/use-project-actions.ts) · [用例](../../apps/web/test/ic-005-panorama.test.mts) · [旧表 134 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L135)

### op135

**解码全景背景像素** · IC-005 · 待验证 · api

[`ic.panorama.loadPanoramaPixels`](ic.md#fn371) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/media/preview?version={version}&nodeId={nodeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.previewMedia](routes.md#r48) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/staged-shots.ts) · [用例](../../apps/web/test/ic-005-panorama.test.mts) · [旧表 135 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L136)

### op136

**回写前核对原画布** · IC-005 · 待验证 · api

[`ic.canvas.openCanvas`](ic.md#fn243) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/director-save.ts) · [用例](../../apps/web/test/ic-005-canvas-browser.test.mts) · [旧表 136 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L137)

### op137

**保存导演台镜头和截图来源** · IC-005 · 待验证 · api

[`ic.canvas.saveCanvasDocument`](ic.md#fn245) · `PUT /api/ic/canvas/{workspaceId}/canvases/{canvasId}/document` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.saveCanvasDocument](routes.md#r601) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/director-save.ts) · [用例](../../apps/web/test/ic-005-canvas-browser.test.mts) · [旧表 137 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L138)

### op138

**筛选个人模型** · IC-005 / IC-011 · 待验证 · api

[`shared.personalAssets.listPersonalAssets`](shared.md#fn733) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.list](routes.md#r79) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/business-ic-canvas-models.spec.mts) · [旧表 138 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L139) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L49)

[关联断言 · 静态 L67](../../apps/web/test/business-ic-canvas-models.spec.mts#L67)

验证列表保留混合条目及模型文件字段，界面筛选不在该客户端测试范围内。

### op139

**编辑模型条目** · IC-005 / IC-011 · 待验证 · api

[`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.updateEntry](routes.md#r351) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/business-ic-canvas-models.spec.mts) · [旧表 139 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L140) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L50)

### op140

**移除个人模型** · IC-005 / IC-011 · 待验证 · api

[`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.deleteEntry](routes.md#r347) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/business-ic-canvas-models.spec.mts) · [旧表 140 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L141) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L51)

### op141

**列出共享人偶** · IC-005 / IC-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/ic-glb-director.spec.mts) · [旧表 141 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L142)

### op142

**读取共享人偶详情** · IC-005 / IC-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/ic-glb-director.spec.mts) · [旧表 142 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L143)

### op143

**解析人偶文件链接** · IC-005 / IC-011 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/media/model` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/ic-005/director-lab/ModelLibrary.tsx) · [用例](../../apps/web/test/business-ic-canvas-access.spec.mts) · [旧表 143 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L144)

仅构造并校验链接，不执行下载。

### op144

**进入导演台核对画布与账号** · IC-005 · 边界 · server

[入口](../../apps/web/app/ic-005/director-lab/page.tsx) · [用例](../../apps/web/test/ic-005-canvas-browser.test.mts) · [旧表 144 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L145)

服务端校验会话和画布可访问性。

### op145

**导入模型与调整机位** · IC-005 · 边界 · local

[入口](../../apps/web/app/ic-005/director-lab/DirectorLab.tsx) · [用例](../../apps/web/test/ic-005-models-browser.test.mts) · [旧表 145 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L146)

浏览器解析模型后取景，场景与截图共用画布写回。

### op146

**列出工作流模板** · IC-006 · 待验证 · api

[`ic.imageWorkflow.fetchWorkflowTemplates`](ic.md#fn350) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/templates?kind=workflow` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TemplateController.listTemplates](routes.md#r204) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 146 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L147)

### op147

**读取模板指定版本** · IC-006 · 待验证 · api

[`ic.imageWorkflow.fetchTemplateVersion`](ic.md#fn348) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/templates/{templateId}?kind=workflow&version={version}&purpose=historical` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TemplateController.readTemplate](routes.md#r205) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 147 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L148)

### op148

**列出可绑定画布** · IC-006 · 待验证 · api

[`ic.imageWorkflow.fetchWorkflowCanvases`](ic.md#fn349) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/canvases` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[CanvasController.listCanvases](routes.md#r41) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 148 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L149)

### op149

**加载画布配置节点** · IC-006 · 待验证 · api

[`ic.imageWorkflow.openWorkflowCanvas`](ic.md#fn352) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/canvases/{canvasId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 149 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L150)

### op150

**查询模板节点绑定** · IC-006 · 待验证 · api

[`ic.imageWorkflow.fetchImageWorkflowBindings`](ic.md#fn346) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/bindings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.listBindings](routes.md#r131) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 150 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L151)

### op151

**绑定模板和配置节点** · IC-006 · 待验证 · api

[`ic.imageWorkflow.createImageWorkflowBinding`](ic.md#fn344) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/bindings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.bindConfigNode](routes.md#r440) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 151 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L152)

### op152

**查询批量运行历史** · IC-006 · 待验证 · api

[`ic.imageWorkflow.fetchImageWorkflowRuns`](ic.md#fn347) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.listRuns](routes.md#r132) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 152 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L153)

### op153

**提交普通工作流并核对绑定** · IC-006 · 待验证 · api

[`ic.imageWorkflow.createImageWorkflowRun`](ic.md#fn345) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.createRun](routes.md#r442) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/image-workflows/workflow-batch.ts) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 153 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L154)

### op154

**请求最终提示词预览** · IC-006 · 待验证 · api

[`ic.imageWorkflow.previewImageWorkflowRun`](ic.md#fn354) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.previewRun](routes.md#r447) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/image-workflows/workflow-batch.ts) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 154 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L155)

### op155

**刷新整批状态** · IC-006 · 待验证 · api

[`ic.imageWorkflow.refreshImageWorkflowRun`](ic.md#fn356) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs/{runId}/refresh` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.refreshRun](routes.md#r446) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 155 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L156)

### op156

**单项查单** · IC-006 · 待验证 · api

[`ic.imageWorkflow.checkImageWorkflowItem`](ic.md#fn343) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs/{runId}/items/{itemId}/check` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.checkItem](routes.md#r444) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 156 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L157)

### op157

**取消单项保留成功项** · IC-006 · 待验证 · api

[`ic.imageWorkflow.cancelImageWorkflowItem`](ic.md#fn342) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs/{runId}/items/{itemId}/cancel` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.cancelItem](routes.md#r443) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 157 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L158)

### op158

**重试失败项** · IC-006 · 待验证 · api

[`ic.imageWorkflow.retryImageWorkflowItem`](ic.md#fn358) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs/{runId}/items/{itemId}/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.retryItem](routes.md#r445) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/image-workflow-state.ts) · [用例](../../apps/web/test/business-ic-media-workflow.spec.mts) · [旧表 158 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L159) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L52)

[关联断言 · 静态 L7](../../apps/web/test/business-ic-media-workflow.spec.mts#L7)

### op159

**起草工作流模板** · IC-006 · 待验证 · api

[`ic.imageWorkflow.requestDesign`](ic.md#fn357) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/drafts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.draft](routes.md#r441) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/Planning.tsx) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 159 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L160)

### op160

**规划系列图片** · IC-006 · 待验证 · api

[`ic.imageWorkflow.planSeries`](ic.md#fn353) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/drafts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.draft](routes.md#r441) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/Planning.tsx) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 160 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L161)

### op161

**保存审核后的模板** · IC-006 · 待验证 · api

[`ic.imageWorkflow.saveDesign`](ic.md#fn359) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/templates` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[TemplateController.createTemplate](routes.md#r587) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/Planning.tsx) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 161 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L162)

### op162

**列出项目设计参考图** · IC-006 · 待验证 · api

[`ic.imageWorkflow.projectImages`](ic.md#fn355) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/DesignRequest.tsx) · [用例](../../apps/web/test/business-ic-media-workflow.spec.mts) · [旧表 162 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L163) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L53)

[关联断言 · 静态 L30](../../apps/web/test/business-ic-media-workflow.spec.mts#L30)

### op163

**核验最终提示词与预览指纹** · IC-006 · 待验证 · api

[`ic.workflowBatch.preview`](ic.md#fn467) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.previewRun](routes.md#r447) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/workflow-preview.ts) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 163 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L164)

### op164

**按审核指纹提交或重放批次** · IC-006 · 待验证 · api

[`ic.workflowBatch.sendBatch`](ic.md#fn468) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/image-workflows/runs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ImageWorkflowController.createRun](routes.md#r442) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/use-run-submission.ts) · [用例](../../apps/web/test/ic-006-parity.spec.mts) · [旧表 164 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L165)

### op165

**工作流项目准入** · IC-006 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/image-workflows/page.tsx) · [用例](../../apps/web/test/ic-006-image-workflows.spec.mts) · [旧表 165 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L166)

页面在服务端核验会话和项目权限。

### op166

**列出可用图片项目** · IC-007 · 实际可用（离线读取） · api

[`ic.image.fetchImageProjects`](ic.md#fn326) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 示例读回通过 · 合成探针 fetch

[入口](../../apps/web/app/ic-007/image/use-image-project-selection.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 166 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L167)

### op167

**列出项目参考图** · IC-007 · 待验证 · api

[`ic.image.fetchImageAssets`](ic.md#fn325) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-007/image/use-image-project-resources.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 167 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L168)

### op168

**提交图片生成** · IC-007 · 待验证 · api

[`ic.image.submitImageGeneration`](ic.md#fn329) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-generation-actions.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 168 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L169)

### op169

**回收并核验图片数量** · IC-007 · 待验证 · api

[`ic.image.collectImageGeneration`](ic.md#fn324) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/{invocationId}?kind=image&count={count}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collectGeneratedArtifacts](routes.md#r157) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-generation-actions.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 169 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L170)

### op170

**找回拆分图片原单** · IC-007 · 待验证 · api

[`ic.image.lookupImageTask`](ic.md#fn328) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recoverImage](routes.md#r513) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-007/image/use-image-generation-actions.ts) · [用例](../../apps/web/test/business-ic-media-split.spec.mts) · [旧表 170 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L171) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L54)

[关联断言 · 静态 L97](../../apps/web/test/business-ic-media-split.spec.mts#L97)

拆分单与 lookupOnly 单均按原快照查单，拒绝重定向、非重放或模型版本不符的回执。

### op171

**读取生成档案和单笔限制** · IC-007 · 待验证 · api

[`ic.imageProfiles.fetchImageCreationProfiles`](ic.md#fn338) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=media.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-project-resources.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 171 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L172)

图片页和画布节点共用生成档案客户端。

### op172

**申请编辑原图读取授权** · IC-007 · 待验证 · api

[`ic.imageEdit.readEditImage`](ic.md#fn334) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/image-creation-mask.tsx) · [用例](../../apps/web/test/business-ic-media-edit.spec.mts) · [旧表 172 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L173) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L55)

[关联断言 · 静态 L18](../../apps/web/test/business-ic-media-edit.spec.mts#L18)

### op173

**下载原图用于蒙版** · IC-007 · 待验证 · api

[`ic.imageEdit.readEditImage`](ic.md#fn334) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/lib/image-creation-mask.tsx) · [用例](../../apps/web/test/business-ic-media-edit.spec.mts) · [旧表 173 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L174)

[关联断言 · 静态 L18](../../apps/web/test/business-ic-media-edit.spec.mts#L18)

### op174

**核对图像编辑模型** · IC-007 · 待验证 · api

[`ic.imageEdit.prepareImageEdit`](ic.md#fn333) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=media.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-generation-actions.ts) · [用例](../../apps/web/test/business-ic-media-edit.spec.mts) · [旧表 174 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L175) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L56)

[关联断言 · 静态 L59](../../apps/web/test/business-ic-media-edit.spec.mts#L59)

### op175

**重试前复核档案和版本** · IC-007 · 待验证 · api

[`ic.imageEdit.verifyEditRetry`](ic.md#fn335) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=media.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-generation-actions.ts) · [用例](../../apps/web/test/business-ic-media-edit.spec.mts) · [旧表 175 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L176) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L57)

[关联断言 · 静态 L69](../../apps/web/test/business-ic-media-edit.spec.mts#L69)

### op176

**核对参考图上传用户** · IC-007 · 待验证 · api

[`ic.imageUpload.currentActor`](ic.md#fn339) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-reference-actions.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 176 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L177)

### op177

**创建参考图分片上传** · IC-007 · 待验证 · api

[`ic.imageUpload.uploadImageReference`](ic.md#fn340) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-reference-actions.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 177 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L178)

### op178

**续签未完成的上传** · IC-007 · 待验证 · api

[`ic.imageUpload.uploadImageReference`](ic.md#fn340) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads/{uploadId}/grant` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.renewUploadGrant](routes.md#r373) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-reference-actions.ts) · [用例](../../apps/web/test/business-ic-media-upload.spec.mts) · [旧表 178 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L179) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L58)

### op179

**完成参考图上传并登记版本** · IC-007 · 待验证 · api

[`ic.imageUpload.uploadImageReference`](ic.md#fn340) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-reference-actions.ts) · [用例](../../apps/web/test/ic-007-image.spec.mts) · [旧表 179 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L180)

### op180

**预申请分片直传** · IC-007 / IC-013 / IC-014 / IC-015 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/image-creation-upload.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 180 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L181)

图片经 image-creation-upload，改编、编排和复刻经 remake-upload 调用同一分片客户端。

### op181

**写入授权分片** · IC-007 / IC-013 / IC-014 / IC-015 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/image-creation-upload.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 181 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L182)

图片经 image-creation-upload，改编、编排和复刻经 remake-upload 调用同一分片客户端。

### op182

**核验直传分片摘要** · IC-007 / IC-013 / IC-014 / IC-015 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/image-creation-upload.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 182 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L183)

图片经 image-creation-upload，改编、编排和复刻经 remake-upload 调用同一分片客户端。

### op183

**通过授权地址上传代理分片** · IC-007 / IC-013 / IC-014 / IC-015 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/remake-upload.ts) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 183 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L184)

授权地址已有查询串时用 & 追加 partNumber。图片、改编、编排和复刻共用分片客户端。

### op184

**拆单前复核可写项目** · IC-007 · 待验证 · api

[`ic.image.fetchImageProjects`](ic.md#fn326) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 示例读回通过 · 合成探针 fetch

[入口](../../apps/web/app/ic-007/image/image-split.ts) · [用例](../../apps/web/test/business-ic-media-split.spec.mts) · [旧表 184 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L185) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L59)

[关联断言 · 静态 L18](../../apps/web/test/business-ic-media-split.spec.mts#L18)

### op185

**拆单前复核参考版本** · IC-007 · 待验证 · api

[`ic.image.fetchImageAssets`](ic.md#fn325) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-007/image/image-split.ts) · [用例](../../apps/web/test/business-ic-media-split.spec.mts) · [旧表 185 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L186) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L60)

[关联断言 · 静态 L27](../../apps/web/test/business-ic-media-split.spec.mts#L27)

### op186

**图像编辑前核对项目** · IC-007 · 待验证 · api

[`ic.image.fetchImageProjects`](ic.md#fn326) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 示例读回通过 · 合成探针 fetch

[入口](../../apps/web/lib/image-creation-edit.ts) · [用例](../../apps/web/test/business-ic-media-edit.spec.mts) · [旧表 186 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L187) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L61)

### op187

**图像编辑前核对原图版本** · IC-007 · 待验证 · api

[`ic.image.fetchImageAssets`](ic.md#fn325) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/image-creation-edit.ts) · [用例](../../apps/web/test/business-ic-media-edit.spec.mts) · [旧表 187 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L188) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L62)

### op188

**上传编辑标注图** · IC-007 · 待验证 · api

[`ic.imageUpload.uploadImageReference`](ic.md#fn340) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/image-creation-edit.ts) · [用例](../../apps/web/test/business-ic-media-upload.spec.mts) · [旧表 188 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L189) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L63)

### op189

**图片工作空间准入** · IC-007 · 边界 · server

[入口](../../apps/web/app/ic-007/image/page.tsx) · [用例](../../apps/web/test/ic-007-image-access.spec.mts) · [旧表 189 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L190)

服务端核对可用工作空间。

### op190

**加载视频创作能力** · IC-008 · 待验证 · api

[`ic.video.fetchVideoCreationModels`](ic.md#fn446) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?generation=video` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-catalog.ts) · [用例](../../apps/web/test/ic-008-generation.test.mts) · [旧表 190 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L191)

### op191

**列出视频参考素材** · IC-008 · 待验证 · api

[`ic.video.fetchVideoAssets`](ic.md#fn445) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-catalog.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 191 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L192)

### op192

**预检参数和模型版本** · IC-008 · 待验证 · api

[`ic.video.preflightVideoGeneration`](ic.md#fn449) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/preflight` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.preflightProjectGeneration](routes.md#r512) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-submit.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 192 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L193)

### op193

**携确认凭证提交视频** · IC-008 · 待验证 · api

[`ic.video.submitVideoGeneration`](ic.md#fn451) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-submit.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 193 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L194)

### op194

**按幂等键找回视频原单** · IC-008 · 待验证 · api

[`ic.video.recoverVideoGeneration`](ic.md#fn450) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recover](routes.md#r517) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-recovery.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 194 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L195)

### op195

**回收视频并核对调用编号** · IC-008 · 待验证 · api

[`ic.video.collectVideoGeneration`](ic.md#fn443) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/collect` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collect](routes.md#r515) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-collect.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 195 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L196)

### op196

**取消视频订单** · IC-003 / IC-008 / IC-013 · 待验证 · api

[`ic.video.collectVideoGeneration`](ic.md#fn443) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/cancel` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.cancel](routes.md#r514) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/VideoOrderHistory.tsx) · [用例](../../apps/web/test/business-ic-media-video.spec.mts) · [旧表 196 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L197) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L64)

画布视频节点、视频工作区和改编页共用账单组件。

### op197

**原单未找到时回查历史调用** · IC-008 · 待验证 · api

[`ic.video.collectVideoGeneration`](ic.md#fn443) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/{invocationId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collectGeneratedArtifacts](routes.md#r157) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-collect.ts) · [用例](../../apps/web/test/business-ic-media-video.spec.mts) · [旧表 197 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L198) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L65)

### op198

**读取视频账单** · IC-003 / IC-008 / IC-013 · 待验证 · api

[`ic.video.videoHistory`](ic.md#fn454) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/orders` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.ordersOf](routes.md#r158) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/VideoOrderHistory.tsx) · [用例](../../apps/web/test/ui-ux-video-structure-1229.spec.mts) · [旧表 198 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L199)

画布视频节点、视频工作区和改编页共用账单组件。

### op199

**申请视频预览授权** · IC-008 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-results.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 199 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L200)

正常预览与下载取件次数、文件内容另见 business-ic-video-grant.spec.mts，错版错用途拦截见 ui-project-video-foundation.spec.mts。

### op200

**播放任务结果授权视频** · IC-008 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/VideoTaskResultParts.tsx) L156 · [用例](../../apps/web/test/business-ic-video-grant.spec.mts) · [旧表 200 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L201)

[原生消费 · 静态 L156](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/VideoTaskResultParts.tsx#L156)

原生 video 消费 preview 回执，签发另列。实测浏览器发起媒体请求，合成响应未验证视频解码。

### op201

**申请原视频下载授权** · IC-008 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-results.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 201 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L202)

正常预览与下载取件次数、文件内容另见 business-ic-video-grant.spec.mts，错版错用途拦截见 ui-project-video-foundation.spec.mts。

### op202

**复核项目可写性和角色** · IC-008 · 待验证 · api

[`ic.videoAccess.checkVideoProject`](ic.md#fn456) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/VideoProjectAccess.tsx) · [用例](../../apps/web/test/ic-008-video-login-history.spec.mts) · [旧表 202 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L203)

### op203

**视频核价并等待确认** · IC-008 · 待验证 · api

[`ic.videoRequests.quoteAndConfirmVideo`](ic.md#fn460) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/quote` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.quote](routes.md#r516) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-submit.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 203 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L204)

### op204

**下载授权视频** · IC-008 · 待验证 · api

[`ic.videoRequests.downloadFromGrant`](ic.md#fn459) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-results.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 204 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L205)

正常预览与下载取件次数、文件内容另见 business-ic-video-grant.spec.mts，错版错用途拦截见 ui-project-video-foundation.spec.mts。

### op205

**账单页回查已受理任务** · IC-003 / IC-008 / IC-013 · 待验证 · api

[`ic.video.collectVideoGeneration`](ic.md#fn443) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/collect` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collect](routes.md#r515) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/VideoOrderHistory.tsx) · [用例](../../apps/web/test/business-ic-media-video.spec.mts) · [旧表 205 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L206) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L66)

画布视频节点、视频工作区和改编页共用账单组件。

### op206

**账单页按键恢复未拿到调用编号的原单** · IC-003 / IC-008 / IC-013 · 待验证 · api

[`ic.video.recoverVideoGeneration`](ic.md#fn450) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recover](routes.md#r517) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/VideoOrderHistory.tsx) · [用例](../../apps/web/test/business-ic-media-video.spec.mts) · [旧表 206 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L207) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L67)

画布视频节点、视频工作区和改编页共用账单组件。

### op207

**重试时重新预检** · IC-008 · 待验证 · api

[`ic.video.preflightVideoGeneration`](ic.md#fn449) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/preflight` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.preflightProjectGeneration](routes.md#r512) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-recovery.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 207 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L208)

### op208

**恢复或重试后提交** · IC-008 · 待验证 · api

[`ic.video.submitVideoGeneration`](ic.md#fn451) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-recovery.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 208 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L209)

### op209

**重试前重新核价** · IC-008 · 待验证 · api

[`ic.videoRequests.quoteAndConfirmVideo`](ic.md#fn460) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/quote` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.quote](routes.md#r516) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/use-video-recovery.ts) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 209 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L210)

### op210

**视频项目准入** · IC-008 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/page.tsx) · [用例](../../apps/web/test/ic-008-video.spec.mts) · [旧表 210 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L211)

页面在服务端核验会话和项目权限。

### op211

**读取图片生成历史** · IC-007 · 待验证 · api

[`ic.generationHistory.loadHistory`](ic.md#fn293) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history?kind=image&view={view}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.list](routes.md#r209) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-007/image/use-image-creation-workspace.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 211 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L212)

图片工作区恢复旧稿时优先完整单号，冲突隔离。通过 useGenerationHistory 读取 normal、hidden 或 trash，回收站要求 canManage。保留原单和原键，不触发生成。

### op212

**读取视频生成历史** · IC-008 · 待验证 · api

[`ic.generationHistory.loadHistory`](ic.md#fn293) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history?kind=video&view={view}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.list](routes.md#r209) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/VideoWorkspace.tsx) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 212 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L213)

仅 IC 视频工作区启用，CY 不读。通过 useGenerationHistory 读取 normal、hidden 或 trash，回收站要求 canManage。保留原单和原键，不触发生成。

### op213

**按不透明游标翻页生成历史** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.loadHistory`](ic.md#fn293) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history?kind={kind}&view={view}&cursor={cursor}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.list](routes.md#r209) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 213 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L214) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L68)

[关联断言 · 静态 L55](../../apps/web/test/business-ic-history-voice.spec.mts#L55)

按 image 或 video 编码游标，拒绝原样返回的下一页游标。翻页与撤权清屏另见 ic-generation-history.spec.mts。

### op214

**历史列表加载前后复核账号** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.loadHistory`](ic.md#fn293) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 214 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L215)

核对当前账号与 scope.accountId，切号后不回填上一账号的列表。

### op215

**分批复核本地原单和普通历史可见性** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.loadHistory`](ic.md#fn293) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history/visibility` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.visibility](routes.md#r595) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 215 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L216)

按 kind 和去重后的 ids 每批至多 100 个，排除隐藏和已回收记录，不复用他人原单。

### op216

**变更生成历史前复核账号** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.changeHistory`](ic.md#fn291) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 216 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L217)

切号阻止写入，选择上限 50 条。

### op217

**仅本人隐藏生成记录** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.changeHistory`](ic.md#fn291) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.change](routes.md#r594) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 217 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L218)

提交 kind、action=hide 和 items 中各自的 id、version。仅本人操作，隐藏不删除原单。冲突或回执丢失只回读，不自动补投。

### op218

**取消本人隐藏** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.changeHistory`](ic.md#fn291) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.change](routes.md#r594) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 218 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L219)

提交 kind、action=unhide 和 items 中各自的 id、version。仅本人操作，隐藏不删除原单。冲突或回执丢失只回读，不自动补投。

### op219

**管理员回收生成记录** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.changeHistory`](ic.md#fn291) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.change](routes.md#r594) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 219 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L220)

提交 kind、action=trash 和 items 中各自的 id、version。要求管理权限，恢复或回收使用最新行版本。冲突或回执丢失只回读，不自动补投。

### op220

**管理员恢复生成记录** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.changeHistory`](ic.md#fn291) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.change](routes.md#r594) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 220 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L221)

提交 kind、action=restore 和 items 中各自的 id、version。要求管理权限，恢复或回收使用最新行版本。冲突或回执丢失只回读，不自动补投。

### op221

**下载历史产物前和落盘前复核账号** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.downloadHistory`](ic.md#fn292) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 221 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L222)

两次可见性检查前均核对账号，失权不生成文件。

### op222

**签发前及下载完成后复核生成记录可见性** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.downloadHistory`](ic.md#fn292) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/generation-history/visibility` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[GenerationHistoryController.visibility](routes.md#r595) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/ic-generation-history.spec.mts) · [旧表 222 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L223)

按 kind 和单条记录 id 复核，已回收不申请授权，取件时撤权不落盘。

### op223

**申请历史产物的指定版本传输授权** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.downloadHistory`](ic.md#fn292) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 223 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L224) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L69)

[关联断言 · 静态 L55](../../apps/web/test/business-ic-history-voice.spec.mts#L55)

授权前复核账号和记录可见性，请求体固定 purpose=transfer；多选时按所选文件顺序逐件申请并核验用途、版本与资产，任一错版、过期或非法地址立即停止后续授权，未完成项保留，不触发重新生成或重复提交成功项。浏览器多选顺序与失败停项见 ic-generation-history-batch.spec.mts。

### op224

**取回并核对生成历史文件** · IC-007 / IC-008 · 待验证 · api

[`ic.generationHistory.downloadHistory`](ic.md#fn292) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/lib/use-generation-history.ts) · [用例](../../apps/web/test/business-ic-history-voice.spec.mts) · [旧表 224 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L225)

[关联断言 · 静态 L55](../../apps/web/test/business-ic-history-voice.spec.mts#L55)

仅接受未过期、无凭据、HTTPS 或合法回环的 transfer GET；取件时省略凭据、禁缓存和重定向，核对文件类型与长度，取回后重新核对可见性与授权时效才交给浏览器。多选逐件执行并防双击重入，当前项失败时停止且不重复已成功项。

### op225

**列出提示词分类** · IC-009 · 待验证 · api

[`ic.promptLibrary.listPromptCategories`](ic.md#fn394) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listCategories](routes.md#r198) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-categories.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 225 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L226) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L70)

### op226

**创建提示词分类** · IC-009 · 待验证 · api

[`ic.promptLibrary.createPromptCategory`](ic.md#fn390) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.createCategory](routes.md#r579) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-categories.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 226 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L227) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L71)

### op227

**更新分类** · IC-009 · 待验证 · api

[`ic.promptLibrary.updatePromptCategory`](ic.md#fn398) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories/{code}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.updateCategoryAlias](routes.md#r581) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-categories.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 227 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L228) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L72)

### op228

**按关键词分类标签分页检索** · IC-009 · 待验证 · api

[`ic.promptLibrary.listPromptEntries`](ic.md#fn395) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts?page={page}&pageSize={pageSize}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listPrompts](routes.md#r196) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 228 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L229) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L73)

关键词和分类非空时追加 keyword、category，多标签重复传 tags。

### op229

**新建提示词** · IC-009 · 待验证 · api

[`ic.promptLibrary.createPromptEntry`](ic.md#fn391) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.createPrompt](routes.md#r575) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 229 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L230) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L74)

### op230

**按版本编辑提示词** · IC-009 · 待验证 · api

[`ic.promptLibrary.updatePromptEntry`](ic.md#fn399) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/{promptId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.updatePromptAlias](routes.md#r578) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 230 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L231) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L75)

### op231

**删除指定版本提示词** · IC-009 · 待验证 · api

[`ic.promptLibrary.deletePromptEntry`](ic.md#fn393) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/{promptId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.deletePromptAlias](routes.md#r576) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-entries.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 231 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L232) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L76)

### op232

**生成引用快照** · IC-009 · 待验证 · api

[`ic.promptLibrary.createPromptReference`](ic.md#fn392) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/{promptId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.createReference](routes.md#r577) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-references.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 232 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L233) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L77)

### op233

**列出历史引用** · IC-009 · 待验证 · api

[`ic.promptLibrary.listPromptReferences`](ic.md#fn396) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listReferences](routes.md#r199) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-references.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 233 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L234) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L78)

### op234

**读回引用时正文和参数** · IC-009 · 待验证 · api

[`ic.promptLibrary.readPromptReference`](ic.md#fn397) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/references/{referenceId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.readReference](routes.md#r200) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/use-prompt-references.ts) · [用例](../../apps/web/test/ic-009-prompts.spec.mts) · [旧表 234 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L235) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L79)

### op235

**画布检索提示词候选** · IC-009 · 待验证 · api

[`ic.promptLibrary.listPromptEntries`](ic.md#fn395) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts?page={page}&pageSize=5` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listPrompts](routes.md#r196) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/PromptPicker.tsx) · [用例](../../apps/web/test/ic-009-canvas-picks.test.mts) · [旧表 235 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L236)

可选 keyword、category，选择候选只填充草稿。

### op236

**复制系统提示词到个人素材** · IC-009 / IC-011 · 待验证 · api

[`shared.personalAssets.createPersonalText`](shared.md#fn728) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.createEntry](routes.md#r346) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/prompts/PersonalPromptCopy.tsx) · [用例](../../apps/web/test/ic-009-prompt-use.spec.mts) · [旧表 236 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L237)

### op237

**选择提示词填充正文** · IC-009 · 边界 · local

[入口](../../apps/web/app/workbench/prompts/PromptPicker.tsx) · [用例](../../apps/web/test/ic-009-prompt-use.spec.mts) · [旧表 237 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L238)

选择不提交生成，快照另行登记。

### op238

**助手列出可用画布** · IC-010 · 待验证 · api

[`ic.assistant.loadCanvasList`](ic.md#fn228) · `GET /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.listCanvases](routes.md#r41) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-assistant-lab.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 238 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L239)

### op239

**助手读取选中画布** · IC-010 · 待验证 · api

[`ic.assistant.loadCanvas`](ic.md#fn227) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.openCanvas](routes.md#r42) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-assistant-lab.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 239 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L240)

### op240

**创建助手画布** · IC-010 · 待验证 · api

[`ic.assistant.createCanvas`](ic.md#fn220) · `POST /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.createCanvas](routes.md#r284) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-assistant-lab.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 240 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L241)

### op241

**读取对话模型档案** · IC-010 · 待验证 · api

[`ic.assistant.loadTextCapabilities`](ic.md#fn229) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=text.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-run-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 241 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L242)

### op242

**列出本人授权** · IC-010 · 待验证 · api

[`ic.assistant.listGrants`](ic.md#fn226) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/grants` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.listGrants](routes.md#r47) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-grant-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 242 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L243)

### op243

**授权工具和作用范围** · IC-010 · 待验证 · api

[`ic.assistant.createGrant`](ic.md#fn221) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/grants` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.createGrant](routes.md#r288) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-grant-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 243 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L244)

### op244

**撤销工具授权** · IC-010 · 待验证 · api

[`ic.assistant.revokeGrant`](ic.md#fn233) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/grants/{grantId}/revoke` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.revokeGrant](routes.md#r289) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-grant-panel.ts) · [用例](../../apps/web/test/ic-010-board-mcp.spec.mts) · [旧表 244 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L245)

### op245

**发送对话并请求提案** · IC-010 · 待验证 · api

[`ic.assistant.runAssistant`](ic.md#fn234) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/run` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.run](routes.md#r296) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-run-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 245 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L246)

### op246

**发起媒体操作提案** · IC-010 · 待验证 · api

[`ic.assistant.runAssistant`](ic.md#fn234) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/run` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.run](routes.md#r296) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-media-chat.ts) · [用例](../../apps/web/test/ic-hypit-media.spec.mts) · [旧表 246 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L247)

### op247

**列出提案** · IC-010 · 待验证 · api

[`ic.assistant.listChanges`](ic.md#fn225) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/changes` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.listChanges](routes.md#r45) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-change-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 247 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L248)

### op248

**核对变更详情** · IC-010 · 待验证 · api

[`ic.assistant.getChange`](ic.md#fn223) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/changes/{changeId}` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.getChange](routes.md#r46) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-change-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 248 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L249)

### op249

**确认写入画布** · IC-010 · 待验证 · api

[`ic.assistant.confirmChange`](ic.md#fn219) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/changes/{changeId}/confirm` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.confirmChange](routes.md#r285) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-change-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 249 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L250)

### op250

**拒绝变更** · IC-010 · 待验证 · api

[`ic.assistant.rejectChange`](ic.md#fn232) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/changes/{changeId}/reject` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.rejectChange](routes.md#r286) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-change-panel.ts) · [用例](../../apps/web/test/ic-010-parity.spec.mts) · [旧表 250 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L251)

### op251

**撤销已确认的变更** · IC-010 · 待验证 · api

[`ic.assistant.undoChange`](ic.md#fn235) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/changes/{changeId}/undo` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.undoChange](routes.md#r287) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-change-panel.ts) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 251 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L252)

### op252

**查看助手审计** · IC-010 · 待验证 · api

[`ic.assistant.listAudit`](ic.md#fn224) · `GET /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/audit` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.listAudit](routes.md#r44) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/AuditPanel.tsx) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 252 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L253)

### op253

**重开对话恢复历史** · IC-010 · 待验证 · api

[`ic.assistant.readDialog`](ic.md#fn231) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/history` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.history](routes.md#r290) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-dialog.ts) · [用例](../../apps/web/test/ic-010-parity.spec.mts) · [旧表 253 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L254)

### op254

**按工具用途加载生成档案** · IC-010 · 待验证 · api

[`ic.assistant.generationProfiles`](ic.md#fn222) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose={purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/generation-choices.ts) · [用例](../../apps/web/test/ic-010-video-analysis.spec.mts) · [旧表 254 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L255)

### op255

**恢复媒体轮次** · IC-010 · 待验证 · api

[`ic.assistant.mediaCommand`](ic.md#fn230) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/media/history` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.historyMedia](routes.md#r293) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-media-chat.ts) · [用例](../../apps/web/test/ic-hypit-media.spec.mts) · [旧表 255 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L256)

### op256

**确认媒体操作或查询原单** · IC-010 · 待验证 · api

[`ic.assistant.mediaCommand`](ic.md#fn230) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/media/confirm` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.confirmMedia](routes.md#r291) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-media-chat.ts) · [用例](../../apps/web/test/ic-010-image-count.spec.mts) · [旧表 256 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L257)

### op257

**拒绝媒体提案** · IC-010 · 待验证 · api

[`ic.assistant.mediaCommand`](ic.md#fn230) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/media/reject` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.rejectMedia](routes.md#r294) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-media-chat.ts) · [用例](../../apps/web/test/ic-hypit-media.spec.mts) · [旧表 257 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L258)

### op258

**预检画布版本和提案素材** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitBuild.prepare`](ic.md#fn314) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds/prepare` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitRunsController.prepare](routes.md#r437) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/ic-010-hypit-lifecycle.spec.mts) · [旧表 258 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L259)

### op259

**查询最近构建** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitBuild.recent`](ic.md#fn315) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds?canvasId={canvasId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitRunsController.list](routes.md#r129) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/ic-hypit-build.spec.mts) · [旧表 259 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L260)

### op260

**核对构建进度** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitBuild.refresh`](ic.md#fn316) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds/{draftId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitRunsController.get](routes.md#r130) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/ic-hypit-build.spec.mts) · [旧表 260 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L261)

### op261

**提交已校验快照** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitBuild.submit`](ic.md#fn317) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitRunsController.submit](routes.md#r434) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/ic-hypit-build.spec.mts) · [旧表 261 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L262)

### op262

**按修订号取消构建** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitBuild.cancel`](ic.md#fn311) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds/{draftId}/cancel` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitRunsController.cancel](routes.md#r435) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 262 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L263) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L80)

### op263

**申请成功构建的传输授权** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitTransfer.transfer`](ic.md#fn323) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds/{draftId}/transfer` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitRunsController.transfer](routes.md#r436) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/ic-hypit-download.spec.mts) · [旧表 263 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L264)

### op264

**校验构建文件大小和摘要后下载** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitTransfer.transfer`](ic.md#fn323) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/use-hypit-run.ts) · [用例](../../apps/web/test/ic-hypit-download.spec.mts) · [旧表 264 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L265)

### op265

**核对媒体结果分页信息** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitFile.loadFile`](ic.md#fn318) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/media/result` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.resultMedia](routes.md#r295) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/HypitResult.tsx) · [用例](../../apps/web/test/ic-hypit-media.spec.mts) · [旧表 265 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L266)

### op266

**取回剪段或宫格文件** · IC-010 / IC-013 · 待验证 · api

[`ic.hypitFile.loadFile`](ic.md#fn318) · `POST /api/ic/canvas/{workspaceId}/canvases/{canvasId}/assistant/media/file` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasAssistantController.fileMedia](routes.md#r292) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/HypitResult.tsx) · [用例](../../apps/web/test/ic-hypit-media.spec.mts) · [旧表 266 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L267)

### op267

**助手加载可选系统技能** · IC-010 · 待验证 · api

[`shared.models.fetchSkillOptions`](shared.md#fn721) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/SystemSkillField.tsx) · [用例](../../apps/web/test/ic-010-system-refs.spec.mts) · [旧表 267 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L268)

### op268

**查询助手媒体工具候选模型** · IC-010 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose={purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-010/assistant-lab/MediaChoices.tsx) · [用例](../../apps/web/test/ic-010-video-analysis.spec.mts) · [旧表 268 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L269)

### op269

**选择助手视频分析工程** · IC-010 · 待验证 · api

[`ic.remake.listRemakeProjects`](ic.md#fn404) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-010/assistant-lab/MediaChoices.tsx) · [用例](../../apps/web/test/ic-010-video-analysis.spec.mts) · [旧表 269 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L270)

### op270

**助手工作空间准入** · IC-010 · 边界 · server

[入口](../../apps/web/app/ic-010/assistant-lab/page.tsx) · [用例](../../apps/web/test/ic-010-assistant.spec.mts) · [旧表 270 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L271)

由页面服务端读取授权。

### op271

**读取个人素材目录** · IC-011 · 待验证 · api

[`shared.personalAssets.listPersonalAssets`](shared.md#fn733) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.list](routes.md#r79) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 271 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L272) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L81)

### op272

**新建文字条目** · IC-011 · 待验证 · api

[`shared.personalAssets.createPersonalText`](shared.md#fn728) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.createEntry](routes.md#r346) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 272 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L273) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L82)

### op273

**编辑分类标签和标题** · IC-011 · 待验证 · api

[`shared.personalAssets.updatePersonalEntry`](shared.md#fn737) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/update` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.updateEntry](routes.md#r351) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 273 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L274) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L83)

### op274

**删除单条素材保留其他引用** · IC-011 · 待验证 · api

[`shared.personalAssets.deletePersonalEntry`](shared.md#fn729) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.deleteEntry](routes.md#r347) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 274 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L275) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L84)

### op275

**同步素材条目** · IC-011 · 待验证 · api

[`shared.personalAssets.syncPersonalEntries`](shared.md#fn736) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/sync` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.sync](routes.md#r355) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 275 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L276) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L85)

### op276

**核对同步状态** · IC-011 · 待验证 · api

[`shared.personalAssets.reconcilePersonalAssets`](shared.md#fn735) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.reconcile](routes.md#r354) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 276 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L277)

### op277

**添加素材引用** · IC-011 · 待验证 · api

[`shared.personalAssets.addPersonalReference`](shared.md#fn727) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.createReference](routes.md#r349) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 277 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L278) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L86)

### op278

**移除素材引用** · IC-011 · 待验证 · api

[`shared.personalAssets.deletePersonalReference`](shared.md#fn730) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/references/{referenceId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.deleteReference](routes.md#r350) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 278 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L279) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L87)

### op279

**导入素材包** · IC-011 · 待验证 · api

[`shared.personalAssets.importPersonalAssets`](shared.md#fn732) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/import` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.importPackage](routes.md#r353) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 279 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L280) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L88)

### op280

**导出素材包** · IC-011 · 待验证 · api

[`shared.personalAssets.exportPersonalAssets`](shared.md#fn731) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/export` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.exportPackage](routes.md#r352) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 280 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L281) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L89)

### op281

**申请个人素材预览授权** · IC-011 · 待验证 · api

[`shared.personalAssets.readPersonalGrant`](shared.md#fn734) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.readGrant](routes.md#r348) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-previews.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 281 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L282) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L90)

### op282

**批量装载素材预览授权** · IC-011 · 待验证 · api

[`shared.personalPreviews.loadEntryPreviews`](shared.md#fn738) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.readGrant](routes.md#r348) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/personal-assets-state.ts) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 282 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L283) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L91)

### op283

**为复刻工程复制只读示例** · IC-011 / IC-015 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.copy`](shared.md#fn658) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/copy` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.copy](routes.md#r282) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/ui-ux-remake-import-state.ts) · [用例](../../apps/web/test/ui-ux-remake-import.spec.mts) · [旧表 283 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L284)

### op284

**保存复刻示例个人副本** · IC-011 / IC-015 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.save`](shared.md#fn662) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/save` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.save](routes.md#r283) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/ui-ux-remake-import-state.ts) · [用例](../../apps/web/test/ui-ux-remake-import.spec.mts) · [旧表 284 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L285)

### op285

**过滤个人素材** · IC-011 · 边界 · local

[入口](../../apps/web/app/workbench/personal-assets/PersonalAssetsPanel.tsx) · [用例](../../apps/web/test/personal-assets.spec.mts) · [旧表 285 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L286)

分类和标签筛选在浏览器完成。

### op286

**将素材插入画布** · IC-011 · 边界 · local

[入口](../../apps/web/app/ic-001/canvas/use-board.ts) · [用例](../../apps/web/test/ic-011-canvas-insert.spec.mts) · [旧表 286 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L287)

生成节点并随画布保存，复用公共素材授权。

### op287

**账号登录后进入管理后台** · IC-012 · 待验证 · api

[`shared.auth.signIn`](shared.md#fn638) · `POST /api/auth/sign-in/email` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.signIn](routes.md#r227) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/login/LoginForm.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 287 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L288)

### op288

**退出工作台** · IC-012 · 待验证 · api

[`shared.auth.signOut`](shared.md#fn639) · `POST /api/auth/sign-out` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.signOut](routes.md#r228) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/WorkbenchShell.tsx) · [用例](../../apps/web/test/business-ic-studio-access.spec.mts) · [旧表 288 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L289) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L92)

### op289

**查看用户和角色** · IC-012 · 待验证 · api

[`shared.admin.fetchAdminUsers`](shared.md#fn620) · `GET /api/workbench/workspaces/{workspaceId}/admin/users` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AdminConsoleController.listUsers](routes.md#r26) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsersSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 289 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L290)

### op290

**读取工作空间设置** · IC-012 · 待验证 · api

[`shared.admin.fetchAdminSettings`](shared.md#fn618) · `GET /api/workbench/workspaces/{workspaceId}/admin/settings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AdminConsoleController.getSettings](routes.md#r25) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSettingsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 290 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L291)

### op291

**更新工作空间名称** · IC-012 · 待验证 · api

[`shared.admin.updateAdminSettings`](shared.md#fn621) · `PUT /api/workbench/workspaces/{workspaceId}/admin/settings` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AdminConsoleController.updateSettings](routes.md#r600) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSettingsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 291 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L292)

### op292

**查看工作台扩展技能** · IC-012 · 待验证 · api

[`shared.admin.fetchAdminExtensions`](shared.md#fn616) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/extensions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ExtensionsController.discover](routes.md#r51) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSkillsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 292 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L293)

### op293

**读取工作台审计日志** · IC-012 · 待验证 · api

[`shared.admin.fetchAdminLogs`](shared.md#fn617) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/observability/records?limit={limit}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ObservabilityController.listRecords](routes.md#r77) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminLogsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 293 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L294)

### op294

**统计模型用量** · IC-012 · 待验证 · api

[`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/usage/summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.summary](routes.md#r208) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsageSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 294 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L295)

### op295

**按游标续读工作台用量** · IC-012 · 待验证 · api

[`shared.admin.fetchAdminUsageSummary`](shared.md#fn619) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/usage/summary?pageSize=20&cursor={cursor}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.summary](routes.md#r208) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsageSection.tsx) · [用例](../../apps/web/test/qa-budget-review-summary.spec.mts) · [旧表 295 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L296)

### op296

**管理页读取已授权模型档案** · IC-012 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/settings/models/model-settings-data.ts) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 296 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L297)

### op297

**读取模型选择** · IC-012 · 待验证 · api

[`shared.models.fetchModelSelections`](shared.md#fn720) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/selections` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.listSelections](routes.md#r72) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/model-settings-data.ts) · [用例](../../apps/web/test/business-ic-studio-access.spec.mts) · [旧表 297 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L298) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L93)

[关联断言 · 静态 L22](../../apps/web/test/business-ic-studio-access.spec.mts#L22)

### op298

**按用途保存默认模型** · IC-012 · 待验证 · api

[`shared.models.saveModelSelection`](shared.md#fn725) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/selections/{purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.upsertSelection](routes.md#r603) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelSelectionPanel.tsx) · [用例](../../apps/web/test/business-ic-studio-access.spec.mts) · [旧表 298 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L299) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L94)

[关联断言 · 静态 L22](../../apps/web/test/business-ic-studio-access.spec.mts#L22)

### op299

**恢复默认模型** · IC-012 · 待验证 · api

[`shared.models.resetModelSelection`](shared.md#fn723) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/selections/{purpose}/reset` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.resetSelection](routes.md#r345) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/ModelSelectionPanel.tsx) · [用例](../../apps/web/test/business-ic-studio-access.spec.mts) · [旧表 299 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L300) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L95)

[关联断言 · 静态 L45](../../apps/web/test/business-ic-studio-access.spec.mts#L45)

### op300

**读取工作台系统提示词** · IC-012 · 待验证 · api

[`shared.models.fetchIcSystemPrompts`](shared.md#fn717) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts?editSkills=1` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.readSystemPrompts](routes.md#r73) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/IcSystemPromptsPanel.tsx) · [用例](../../apps/web/test/qa71-ic-system-prompts.spec.mts) · [旧表 300 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L301)

### op301

**更新系统提示词和技能** · IC-012 · 待验证 · api

[`shared.models.saveIcSystemPrompts`](shared.md#fn724) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/system-prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ModelSelectionController.saveSystemPrompts](routes.md#r604) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/settings/models/IcSystemPromptsPanel.tsx) · [用例](../../apps/web/test/qa71-ic-system-prompts.spec.mts) · [旧表 301 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L302)

### op302

**核实用量复核权限** · IC-012 · 待验证 · api

[`shared.budgetReview.manager`](shared.md#fn646) · `GET /api/workbench/workbenches` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listWorkbenches](routes.md#r24) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminUsageSection.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 302 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L303)

### op303

**分页列出待复核账目** · IC-012 · 待验证 · api

[`shared.budgetReview.listReviews`](shared.md#fn645) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/usage/reviews` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.listReviews](routes.md#r206) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-pagination.spec.mts) · [旧表 303 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L304)

全部状态传 status=all，续页另带 cursor。

### op304

**读取复核详情** · IC-012 · 待验证 · api

[`shared.budgetReview.getReview`](shared.md#fn640) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/usage/reviews/{reviewId}?projectId={projectId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.getReview](routes.md#r207) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 304 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L305)

### op305

**提交账目复核结论** · IC-012 · 待验证 · api

[`shared.budgetReview.submitReview`](shared.md#fn648) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/usage/reviews/{reviewId}/actions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[UsageController.applyReviewAction](routes.md#r592) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/BudgetReviewPanel.tsx) · [用例](../../apps/web/test/qa-budget-review-panel.spec.mts) · [旧表 305 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L306)

### op306

**管理端查看技能分类** · IC-012 · 待验证 · api

[`ic.promptLibrary.listPromptCategories`](ic.md#fn394) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts/categories` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listCategories](routes.md#r198) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSkillsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 306 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L307)

### op307

**管理端查看技能提示词** · IC-012 · 待验证 · api

[`ic.promptLibrary.listPromptEntries`](ic.md#fn395) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/prompts?page=1&pageSize=50` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PromptController.listPrompts](routes.md#r196) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/admin/AdminSkillsSection.tsx) · [用例](../../apps/web/test/ic-012-admin.spec.mts) · [旧表 307 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L308)

### op308

**列出项目原片** · IC-013 · 待验证 · api

[`ic.hypit.catalog`](ic.md#fn297) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-draft.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 308 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L309)

### op309

**获取改编文本模型** · IC-013 · 待验证 · api

[`ic.hypit.catalog`](ic.md#fn297) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=text.generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-draft.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 309 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L310)

### op310

**获取转写档案** · IC-013 · 待验证 · api

[`ic.hypit.catalog`](ic.md#fn297) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=speech.transcribe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-draft.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 310 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L311)

### op311

**枚举可回写画布** · IC-013 · 待验证 · api

[`ic.hypit.catalog`](ic.md#fn297) · `GET /api/ic/canvas/{workspaceId}/canvases` · [BFF](../../apps/web/app/api/ic/canvas/[...path]/route.ts)

[CanvasController.listCanvases](routes.md#r41) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-draft.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 311 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L312)

### op312

**读取个人参考视频** · IC-013 · 待验证 · api

[`ic.hypit.catalog`](ic.md#fn297) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.list](routes.md#r79) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-draft.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 312 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L313)

### op313

**加载改编视频模型** · IC-013 · 待验证 · api

[`ic.video.fetchVideoModels`](ic.md#fn447) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?generation=video` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/lib/hypit.ts) · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 313 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L314) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L96)

fetchVideoModels 是 fetchVideoCreationModels 的别名。改编页实测请求视频目录，目录筛选见 ic-008-generation.test.mts。

### op314

**提交改编视频** · IC-013 · 待验证 · api

[`ic.video.submitVideoGeneration`](ic.md#fn451) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.generateProjectArtifacts](routes.md#r511) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 314 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L315)

### op315

**恢复改编原单** · IC-013 · 待验证 · api

[`ic.video.recoverVideoGeneration`](ic.md#fn450) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.recover](routes.md#r517) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 315 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L316)

### op316

**查询改编视频** · IC-013 · 待验证 · api

[`ic.video.collectVideoGeneration`](ic.md#fn443) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/collect` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.collect](routes.md#r515) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 316 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L317)

### op317

**申请改编结果下载** · IC-013 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 317 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L318) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L97)

按当前成片版本申请 transfer，校验用途、版本、GET、有效期和地址。过期不创建下载。

### op318

**按授权链接下载改编成片** · IC-013 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) L185 · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 318 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L319)

[原生消费 · 静态 L185](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts#L185)

浏览器链接消费 transfer 授权。回环服务实测 GET 一次、文件名及文件字节。

### op319

**从授权链接导入原片** · IC-013 · 待验证 · api

[`ic.hypitStudio.resolveReplacement`](ic.md#fn321) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/import` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitController.importVideo](routes.md#r439) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-source.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 319 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L320)

### op320

**申请复制个人视频** · IC-013 · 待验证 · api

[`ic.hypitStudio.resolveReplacement`](ic.md#fn321) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/personal-assets/entries/{entryId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PersonalAssetsController.readGrant](routes.md#r348) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-source.ts) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 320 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L321) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L98)

通过 lib/ic/hypit/hypit-client.ts 申请个人素材 transfer 授权。

### op321

**下载授权个人原片并校验大小** · IC-013 · 待验证 · api

[`ic.hypitStudio.resolveReplacement`](ic.md#fn321) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-source.ts) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 321 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L322)

校验声明大小和下载大小各自不超过 100 MiB，不比较两者是否相等。

### op322

**生成或恢复改编计划** · IC-013 · 待验证 · api

[`ic.hypitStudio.requestAnalysis`](ic.md#fn320) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/analyze` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitController.analyze](routes.md#r433) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-analysis.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 322 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L323)

### op323

**按版本写入改编结果** · IC-013 · 待验证 · api

[`ic.hypitStudio.writeCanvas`](ic.md#fn322) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/canvas` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[HypitController.canvas](routes.md#r438) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-studio.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 323 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L324)

### op324

**检查交接用户会话** · IC-013 / IC-014 · 待验证 · api

[`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/use-popost-workspace.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 324 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L325)

### op325

**确认交接视频仍有效** · IC-013 / IC-014 · 待验证 · api

[`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/use-popost-workspace.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 325 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L326)

### op326

**复核交接版本预览授权** · IC-013 / IC-014 · 待验证 · api

[`ic.popostHandoff.authorizeTransfer`](ic.md#fn388) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/use-popost-workspace.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 326 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L327)

### op327

**初始化复刻替换素材上传** · IC-015 · 待验证 · api

[`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 327 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L328)

### op328

**登记复刻替换素材版本** · IC-015 · 待验证 · api

[`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 328 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L329)

### op329

**改编视频生成核价** · IC-013 · 待验证 · api

[`ic.video.confirmVideoGeneration`](ic.md#fn444) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/models/generate/video/quote` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.quote](routes.md#r516) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 329 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L330)

### op330

**申请改编视频预览** · IC-013 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/HypitPreview.tsx) · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 330 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L331) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L99)

原片和成片按版本申请 preview。错版不挂载播放器，正常时原生 video 读取授权 URL，合成字节未验证解码。

### op331

**通过预览授权读取改编原片或成片** · IC-013 · 待验证 · api

[`ic.video.fetchVideoReadGrant`](ic.md#fn448) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/HypitPreview.tsx) L57 · [用例](../../apps/web/test/business-fields-ic-entry.spec.mts) · [旧表 331 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L332)

[原生消费 · 静态 L57](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/HypitPreview.tsx#L57)

原片和成片共用 PreviewVideo。签发 POST 另列，浏览器通过 video 的 src 读取 preview 授权地址。实测恢复成片 v2 后发起 GET，错版不挂载播放器且不取件。合成响应未验证视频解码。

### op332

**上传本地或个人原片** · IC-013 · 待验证 · api

[`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/hypit/hypit-client.ts) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 332 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L333) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L100)

[关联断言 · 静态 L34](../../apps/web/test/business-ic-studio-media.spec.mts#L34)

### op333

**登记改编原片版本** · IC-013 · 待验证 · api

[`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/hypit/hypit-client.ts) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 333 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L334) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L101)

[关联断言 · 静态 L34](../../apps/web/test/business-ic-studio-media.spec.mts#L34)

### op334

**检查合成视频媒体信息** · IC-013 · 边界 · local

[入口](../../apps/web/app/ic-013/hypit-lab/fixture-probe.ts) · [用例](../../apps/web/test/ic-013-hypit.test.mts) · [旧表 334 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L335)

样例探测不调用业务服务。

### op335

**编译SVML和预览导出清单** · IC-013 · 边界 · local

[入口](../../apps/web/app/ic-013/hypit-lab/use-compile-lab.ts) · [用例](../../apps/web/test/ic-013-hypit.test.mts) · [旧表 335 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L336)

仅实验入口本地编译，正式构建由助手发起。

### op336

**导出改编方案** · IC-013 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/PlanPanel.tsx) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 336 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L337)

文本由浏览器生成。

### op337

**停止查询和移除本地跟踪** · IC-013 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-generation.ts) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 337 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L338)

停止轮询不会取消服务端任务。

### op338

**在真实存储环境核对助手构建文件取回** · IC-013 · 待验证 · gap

[历史分类 · 待真实联调](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

[入口](../../apps/web/lib/ic/assistant/hypit-transfer.ts) · — · [旧表 338 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L339)

助手构建已支持受信 HTTPS 非回环签名地址。ic-hypit-download.spec.mts 使用合成响应核对授权、撤权、过期、重定向、长度和摘要。实际存储桶及正式站跨域配置未经真实联调。

### op339

**改编项目准入** · IC-013 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/page.tsx) · [用例](../../apps/web/test/ic-013-hypit.spec.mts) · [旧表 339 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L340)

页面在服务端核验会话和项目权限。

### op340

**列出编排引擎和许可** · IC-014 · 待验证 · api

[`ic.popost.fetchPopostEngines`](ic.md#fn381) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/engines` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.engines](routes.md#r159) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/use-popost-workspace.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 340 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L341)

### op341

**查询场景工程列表** · IC-014 · 待验证 · api

[`ic.popost.fetchPopostProjects`](ic.md#fn382) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.listProjects](routes.md#r160) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 341 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L342)

### op342

**读取场景和渲染记录** · IC-014 · 待验证 · api

[`ic.popost.fetchPopostDetail`](ic.md#fn380) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects/{popostId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.getProject](routes.md#r161) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 342 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L343)

### op343

**创建场景工程** · IC-014 · 待验证 · api

[`ic.popost.createPopostProject`](ic.md#fn377) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.createProject](routes.md#r521) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 343 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L344)

### op344

**更新场景编排及旁白** · IC-014 · 待验证 · api

[`ic.popost.updatePopostProject`](ic.md#fn386) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects/{popostId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.updateProject](routes.md#r216) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 344 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L345)

### op345

**生成场景预览** · IC-014 · 待验证 · api

[`ic.popost.createPopostRender`](ic.md#fn378) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects/{popostId}/previews` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.createPreview](routes.md#r522) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 345 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L346)

### op346

**请求渲染打包** · IC-014 · 待验证 · api

[`ic.popost.createPopostRender`](ic.md#fn378) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects/{popostId}/renders` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.createRender](routes.md#r523) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 346 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L347)

### op347

**重试渲染** · IC-014 · 待验证 · api

[`ic.popost.retryPopostRender`](ic.md#fn385) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects/{popostId}/renders/{renderId}/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.retryRender](routes.md#r525) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 347 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L348) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L102)

### op348

**申请成片下载** · IC-014 · 待验证 · api

[`ic.popost.createPopostDownloadGrant`](ic.md#fn376) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects/{popostId}/renders/{renderId}/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.downloadGrant](routes.md#r524) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/popost-workspace-actions.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 348 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L349)

### op349

**获取预览媒体** · IC-014 · 待验证 · api

[`ic.popost.fetchPlaybackBlob`](ic.md#fn379) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/use-popost-workspace.ts) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 349 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L350)

### op350

**选择场景素材** · IC-014 · 待验证 · api

[`ic.video.fetchVideoAssets`](ic.md#fn445) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/SceneAssets.tsx) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 350 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L351)

### op351

**查询可导入的场景模板** · IC-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/ImportProject.tsx) · [用例](../../apps/web/test/ui-ux-popost-import.spec.mts) · [旧表 351 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L352)

### op352

**读取场景源工程** · IC-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/ImportProject.tsx) · [用例](../../apps/web/test/ui-ux-popost-import.spec.mts) · [旧表 352 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L353)

### op353

**解析场景包媒体地址** · IC-014 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/ImportProject.tsx) · [用例](../../apps/web/test/ui-ux-popost-import.spec.mts) · [旧表 353 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L354)

### op354

**教程场景转为可编辑工程** · IC-014 · 待验证 · api

[`ic.popost.createPopostProject`](ic.md#fn377) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[PopostController.createProject](routes.md#r521) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BundleDraft.tsx) · [用例](../../apps/web/test/ic-data.spec.mts) · [旧表 354 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L355)

### op355

**查询配音和语音处理能力** · IC-014 / IC-015 · 待验证 · api

[`shared.models.fetchModelCapabilities`](shared.md#fn718) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose={purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/DubFields.tsx) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 355 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L356)

### op356

**上传配音参考音视频** · IC-014 / IC-015 · 待验证 · api

[`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.createUpload](routes.md#r371) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/DubFields.tsx) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 356 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L357) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L103)

[关联断言 · 静态 L34](../../apps/web/test/business-ic-studio-media.spec.mts#L34)

### op357

**登记配音参考版本** · IC-014 / IC-015 · 待验证 · api

[`ic.remakeUpload.uploadAssetMedia`](ic.md#fn419) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.completeUpload](routes.md#r372) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/DubFields.tsx) · [用例](../../apps/web/test/business-ic-studio-media.spec.mts) · [旧表 357 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L358) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L104)

[关联断言 · 静态 L34](../../apps/web/test/business-ic-studio-media.spec.mts#L34)

### op358

**通过短时授权下载成片** · IC-014 · 待验证 · api

[`ic.popost.createPopostDownloadGrant`](ic.md#fn376) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/RenderPanel.tsx) L171 · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 358 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L359)

[原生消费 · 静态 L171](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/RenderPanel.tsx#L171)

浏览器链接消费已签发的授权。用例读 href 后取回核对成片字节，未模拟用户点击下载。

### op359

**场景项目准入** · IC-014 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/popost/page.tsx) · [用例](../../apps/web/test/ic-014-popost.spec.mts) · [旧表 359 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L360)

页面在服务端核验会话和项目权限。

### op360

**查询参考片所属项目** · IC-015 · 待验证 · api

[`ic.remake.listRemakeProjects`](ic.md#fn404) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AccessController.listProjects](routes.md#r82) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/use-remake-effects.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 360 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L361)

### op361

**列出项目参考片** · IC-015 · 待验证 · api

[`ic.remake.listReferences`](ic.md#fn403) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakeController.listReferences](routes.md#r174) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/use-remake-refresh.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 361 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L362)

### op362

**以资产和版本登记参考片** · IC-015 · 待验证 · api

[`ic.remake.importReference`](ic.md#fn401) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakeController.importReference](routes.md#r541) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/remake-upload.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 362 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L363)

### op363

**列出参考片取帧** · IC-015 · 待验证 · api

[`ic.remake.listFrames`](ic.md#fn402) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-references/{referenceId}/frames` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakeController.listFrames](routes.md#r176) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/use-remake-refresh.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 363 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L364)

### op364

**按时间点发起取帧** · IC-015 · 待验证 · api

[`ic.remake.createFrame`](ic.md#fn400) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-references/{referenceId}/frames` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakeController.createFrame](routes.md#r542) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/use-remake-frame-actions.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 364 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L365)

### op365

**核对未决取帧** · IC-015 · 待验证 · api

[`ic.remake.reconcileFrame`](ic.md#fn405) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-references/{referenceId}/frames/{frameId}/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakeController.reconcileFrame](routes.md#r543) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/use-remake-frame-actions.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 365 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L366) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L105)

### op366

**上传并导入参考视频** · IC-015 · 待验证 · api

[`ic.remakeUpload.uploadReferenceVideo`](ic.md#fn420) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakeController.importReference](routes.md#r541) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/use-remake-import-actions.ts) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 366 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L367)

### op367

**枚举复刻引擎** · IC-015 · 待验证 · api

[`ic.remakePlan.listRemakeEngines`](ic.md#fn411) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/engines` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.engines](routes.md#r173) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-plan-operations.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 367 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L368)

### op368

**按参考片查询复刻方案** · IC-015 · 待验证 · api

[`ic.remakePlan.listRemakePlans`](ic.md#fn412) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans?referenceId={referenceId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.listPlans](routes.md#r169) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-plan-operations.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 368 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L369)

### op369

**打开分镜及审计详情** · IC-015 · 待验证 · api

[`ic.remakePlan.getRemakePlan`](ic.md#fn410) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.getPlan](routes.md#r170) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/remake-replica-plan-operations.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 369 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L370)

详情返回 runs 中的预览授权。触发预览后 remake-replica-run-operations.ts 按方案重新读取详情。

### op370

**复刻运行后刷新详情取得预览授权** · IC-015 · 待验证 · api

[`ic.remakePlan.getRemakePlan`](ic.md#fn410) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.getPlan](routes.md#r170) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/remake-replica-run-operations.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 370 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L371)

根据返回的 runId 选中运行，取最新 runs[].playback。图片由浏览器另行读取。

### op371

**创建复刻方案并分析参考片** · IC-015 · 待验证 · api

[`ic.remakePlan.createRemakePlan`](ic.md#fn408) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.createPlan](routes.md#r531) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 371 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L372)

### op372

**更新分镜替换素材** · IC-015 · 待验证 · api

[`ic.remakePlan.patchRemakePlan`](ic.md#fn413) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.updatePlan](routes.md#r218) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 372 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L373)

### op373

**逐镜复核** · IC-015 · 待验证 · api

[`ic.remakePlan.reviewRemakeShot`](ic.md#fn417) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/shots/{shotIndex}/review` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.reviewShot](routes.md#r540) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 373 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L374)

### op374

**查询未决分析** · IC-015 · 待验证 · api

[`ic.remakePlan.reconcileRemakeAnalysis`](ic.md#fn414) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/analysis/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.reconcileAnalysis](routes.md#r533) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 374 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L375) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L106)

### op375

**取消分析** · IC-015 · 待验证 · api

[`ic.remakePlan.cancelRemakeAnalysis`](ic.md#fn406) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/analysis/cancel` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.cancelAnalysis](routes.md#r532) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 375 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L376) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L107)

### op376

**预览复刻视频** · IC-015 · 待验证 · api

[`ic.remakePlan.runRemakePreviewOrExport`](ic.md#fn418) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/previews` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.createPreview](routes.md#r536) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 376 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L377)

POST 成功可返回 run.playback，页面随即按方案 GET 详情，以刷新后的 runs[].playback 为准。

### op377

**生成复刻导出** · IC-015 · 待验证 · api

[`ic.remakePlan.runRemakePreviewOrExport`](ic.md#fn418) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/exports` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.createExport](routes.md#r535) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 377 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L378)

### op378

**取消复刻任务** · IC-015 · 待验证 · api

[`ic.remakePlan.cancelRemakeRun`](ic.md#fn407) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/runs/{runId}/cancel` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.cancelRun](routes.md#r537) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 378 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L379) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L108)

### op379

**恢复未决复刻任务** · IC-015 · 待验证 · api

[`ic.remakePlan.recoverRemakeRun`](ic.md#fn415) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/runs/{runId}/recover` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.recoverRun](routes.md#r539) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-actions.ts) · [用例](../../apps/web/test/business-ic-studio-jobs.spec.mts) · [旧表 379 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L380) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L109)

### op380

**申请复刻下载授权** · IC-015 · 待验证 · api

[`ic.remakePlan.requestRemakeGrant`](ic.md#fn416) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/remake-plans/{planId}/runs/{runId}/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[RemakePlanController.downloadGrant](routes.md#r538) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-015/remake/remake-replica-run-operations.ts) · [用例](../../apps/web/test/ic-015-grant.spec.mts) · [旧表 380 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L381)

正式页传入当前运行的输出版本，客户端拒绝过期、错版或非传输用途的授权。

### op381

**查询可导入复刻工程** · IC-015 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.list`](shared.md#fn660) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/ui-ux-remake-import-state.ts) · [用例](../../apps/web/test/ui-ux-remake-import.spec.mts) · [旧表 381 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L382)

### op382

**读取复刻工程原始映射** · IC-015 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.detail`](shared.md#fn659) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/ui-ux-remake-import-state.ts) · [用例](../../apps/web/test/ui-ux-remake-import.spec.mts) · [旧表 382 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L383)

### op383

**解析复刻源片地址** · IC-015 · 待验证 · api

[`shared.bundles.bundleClient`](shared.md#fn657) → [`shared.bundles.bundleClient.mediaURL`](shared.md#fn661) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/bundles/{bundleId}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/ic-015/remake/ui-ux-remake-import-editor.tsx) · [用例](../../apps/web/test/ui-ux-remake-import.spec.mts) · [旧表 383 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L384)

### op384

**核对复刻工作空间** · IC-015 · 边界 · server

[入口](../../apps/web/app/ic-015/remake/page.tsx) · [用例](../../apps/web/test/ic-015-remake.spec.mts) · [旧表 384 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L385)

页面服务端读取可用工作空间。

### op385

**显示复刻预览图** · IC-015 · 待验证 · api

[`ic.remakePlan.getRemakePlan`](ic.md#fn410) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/ic-015/remake/RemakeReplicaRuns.tsx) L188 · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 385 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L386)

[原生消费 · 静态 L188](../../apps/web/app/ic-015/remake/RemakeReplicaRuns.tsx#L188)

浏览器 img 读取方案详情中预览运行的 playback 地址，用例验证实际解码后的宽度。

### op386

**下载当前复刻运行产物** · IC-015 · 待验证 · api

[`ic.remakePlan.downloadRemakeGrant`](ic.md#fn409) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/ic-015/remake/remake-replica-run-operations.ts) · [用例](../../apps/web/test/ic-015-b-remake-replica.spec.mts) · [旧表 386 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L387)

用户点击后由浏览器客户端直接读取授权地址，省略凭据并禁用重定向和缓存，校验版本、有效期、字节数、类型与 SHA-256 后以瞬时 Blob 链接触发下载。正式用例实测 ZIP 内容与一次下载，并验证过期、撤权不交付且页面 HTML 不含授权地址。

### op387

**创建深度捕捉任务** · IC-016 · 待验证 · api

[`ic.depth.submitDepthJob`](ic.md#fn279) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/depth-jobs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DepthController.submit](routes.md#r378) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/use-depth-jobs.ts) · [用例](../../apps/web/test/ic-016-depth.spec.mts) · [旧表 387 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L388)

### op388

**列出深度任务状态** · IC-016 · 待验证 · api

[`ic.depth.listDepthJobs`](ic.md#fn277) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/depth-jobs` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DepthController.list](routes.md#r96) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/use-depth-jobs.ts) · [用例](../../apps/web/test/ic-016-depth.spec.mts) · [旧表 388 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L389)

### op389

**协调异步深度任务** · IC-016 · 待验证 · api

[`ic.depth.reconcileDepthJob`](ic.md#fn278) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/depth-jobs/{jobId}/reconcile` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DepthController.reconcile](routes.md#r380) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/use-depth-jobs.ts) · [用例](../../apps/web/test/ic-016-depth.spec.mts) · [旧表 389 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L390)

### op390

**取消未回写任务** · IC-016 · 待验证 · api

[`ic.depth.cancelDepthJob`](ic.md#fn275) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/depth-jobs/{jobId}/cancel` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[DepthController.cancel](routes.md#r379) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/use-depth-jobs.ts) · [用例](../../apps/web/test/ic-016-depth.spec.mts) · [旧表 390 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L391)

### op391

**下载并校验深度视频** · IC-016 · 待验证 · api

[`ic.depth.fetchDepthVideo`](ic.md#fn276) · `GET /api/depth-video/{workspaceId}/ic/{projectId}/{jobId}` · [BFF](../../apps/web/app/api/depth-video/[...path]/route.ts)

[DepthController.video](routes.md#r98) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/use-depth-video.ts) · [用例](../../apps/web/test/w7-depth-client-stream.test.mts) · [旧表 391 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L392)

[关联断言 · 静态 L60](../../apps/web/test/w7-depth-client-stream.test.mts#L60)

### op392

**列出深度模型** · IC-016 · 待验证 · api

[`ic.depthSource.profiles`](ic.md#fn282) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/models/capabilities?purpose=vision.depth` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/DepthCalibration.tsx) · [用例](../../apps/web/test/depth-calibration.spec.mts) · [旧表 392 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L393)

### op393

**核对源片版本** · IC-016 · 待验证 · api

[`ic.depthSource.currentVersion`](ic.md#fn280) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.listAssets](routes.md#r89) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/DepthCalibration.tsx) · [用例](../../apps/web/test/depth-calibration.spec.mts) · [旧表 393 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L394)

### op394

**申请源片读取授权** · IC-016 · 待验证 · api

[`ic.depthSource.loadOriginal`](ic.md#fn281) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.issueReadGrant](routes.md#r369) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/depth/DepthCalibration.tsx) · [用例](../../apps/web/test/depth-calibration.spec.mts) · [旧表 394 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L395)

### op395

**校验源片摘要和时间轴** · IC-016 · 待验证 · api

[`ic.depthSource.loadOriginal`](ic.md#fn281) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/depth/DepthCalibration.tsx) · [用例](../../apps/web/test/depth-calibration.spec.mts) · [旧表 395 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L396)

### op396

**获取源片时间基和画面时钟** · IC-016 · 待验证 · api

[`shared.preview.ensurePreviewProxy`](shared.md#fn741) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.ensurePreviewProxy](routes.md#r365) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/depth/depth-source.ts) · [用例](../../apps/web/test/depth-calibration.spec.mts) · [旧表 396 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L397)

### op397

**释放深度校准预览租约** · IC-016 · 待验证 · api

[`shared.preview.releasePreviewLease`](shared.md#fn745) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/assets/{assetId}/versions/{versionId}/preview/lease/release` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[AssetController.releasePreviewLease](routes.md#r367) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/ic/depth/depth-source.ts) · [用例](../../apps/web/test/business-ic-studio-access.spec.mts) · [旧表 397 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L398) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L110)

### op398

**校准帧时钟和轨迹** · IC-016 · 边界 · local

[入口](../../apps/web/app/depth/DepthCalibration.tsx) · [用例](../../apps/web/test/depth-calibration.spec.mts) · [旧表 398 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L399)

浏览器按视频时间基校准，源文件读取和租约另行登记。

### op399

**列出只读示例** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptExamples`](ic.md#fn430) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/examples` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.examples](routes.md#r185) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-state-model.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 399 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L400)

### op400

**打开示例脚本** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptExample`](ic.md#fn429) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/examples/{exampleId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.example](routes.md#r186) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-state-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 400 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L401)

### op401

**预览脚本分镜** · IC-017 · 待验证 · api

[`ic.scriptVideo.previewScript`](ic.md#fn434) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.preview](routes.md#r563) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-copy-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 401 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L402)

### op402

**按用途加载生成配置** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptProfiles`](ic.md#fn431) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/model-profiles?purpose={purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.modelProfiles](routes.md#r187) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-state-model.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 402 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L403)

并行读取 script.storyboard、media.generate 和 video.generate。新旧视频目录优先级另见 business-ic-studio-video.spec.mts。

### op403

**列出个人脚本副本** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptCopies`](ic.md#fn427) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.list](routes.md#r180) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-state-model.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 403 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L404)

### op404

**从示例另存个人副本** · IC-017 · 待验证 · api

[`ic.scriptVideo.createScriptCopy`](ic.md#fn424) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.create](routes.md#r555) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-copy-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 404 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L405)

### op405

**读取脚本副本** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptCopy`](ic.md#fn428) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.getCopy](routes.md#r181) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-state-model.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 405 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L406)

### op406

**保存脚本副本和分镜** · IC-017 · 待验证 · api

[`ic.scriptVideo.updateScriptCopy`](ic.md#fn441) · `PATCH /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.update](routes.md#r219) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-copy-actions.ts) · [用例](../../apps/web/test/business-ic-studio-video.spec.mts) · [旧表 406 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L407) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L111)

[关联断言 · 静态 L132](../../apps/web/test/business-ic-studio-video.spec.mts#L132)

核对副本版本、正文、画质和关闭音频的 PATCH，分镜编辑及渲染另见 ic-017-script-video.spec.mts。

### op407

**停止分镜任务** · IC-017 · 待验证 · api

[`ic.scriptVideo.stopScriptTasks`](ic.md#fn440) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/tasks/stop` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.stopTasks](routes.md#r562) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/StopStoryboard.tsx) · [用例](../../apps/web/test/qa-icsv-stop.spec.mts) · [旧表 407 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L408)

### op408

**视频任务核价** · IC-017 · 待验证 · api

[`ic.scriptVideo.confirmScriptVideo`](ic.md#fn422) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/tasks/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.retryTasks](routes.md#r561) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-copy-actions.ts) · [用例](../../apps/web/test/business-ic-studio-video.spec.mts) · [旧表 408 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L409) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L112)

四参 confirmScriptVideo 先以 videoAction=quote 查询原任务，已恢复时直接返回。

### op409

**脚本视频确认前按原用途复核模型版本** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptProfiles`](ic.md#fn431) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/model-profiles?purpose={purpose}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.modelProfiles](routes.md#r187) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/script-video-client.ts) · [用例](../../apps/web/test/business-ic-studio-video.spec.mts) · [旧表 409 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L410) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L113)

[关联断言 · 静态 L95](../../apps/web/test/business-ic-studio-video.spec.mts#L95)

使用任务 videoPurpose，旧任务缺失时回退 media.generate。新报价才重读档案。

### op410

**确认视频核价并提交** · IC-017 · 待验证 · api

[`ic.scriptVideo.confirmScriptVideo`](ic.md#fn422) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/tasks/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.retryTasks](routes.md#r561) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-copy-actions.ts) · [用例](../../apps/web/test/business-ic-studio-video.spec.mts) · [旧表 410 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L411) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L114)

核对原用途、模型及配置版本后以 videoAction=confirm 提交一次。取消、拒绝或配置换版不追加提交。

### op411

**重试失败分镜** · IC-017 · 待验证 · api

[`ic.scriptVideo.retryScriptTasks`](ic.md#fn437) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/tasks/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.retryTasks](routes.md#r561) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-copy-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 411 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L412)

### op412

**查询渲染记录** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptRenders`](ic.md#fn432) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.listRenders](routes.md#r182) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-render-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 412 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L413)

### op413

**发起隔离渲染** · IC-017 · 待验证 · api

[`ic.scriptVideo.createScriptRender`](ic.md#fn425) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.createRender](routes.md#r556) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-render-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 413 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L414)

### op414

**重试失败渲染** · IC-017 · 待验证 · api

[`ic.scriptVideo.retryScriptRender`](ic.md#fn436) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders/{renderId}/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.retryRender](routes.md#r560) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-render-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 414 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L415)

重试成功响应可携带 playback 短时授权，重新打开也可从渲染列表取得。

### op415

**创建成片归档** · IC-017 · 待验证 · api

[`ic.scriptVideo.createScriptArchive`](ic.md#fn423) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders/{renderId}/archive` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.createArchive](routes.md#r557) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-render-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 415 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L416)

### op416

**查询归档状态** · IC-017 · 待验证 · api

[`ic.scriptVideo.fetchScriptArchive`](ic.md#fn426) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders/{renderId}/archive` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.getArchive](routes.md#r184) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-state-model.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 416 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L417)

### op417

**重试归档** · IC-017 · 待验证 · api

[`ic.scriptVideo.retryScriptArchive`](ic.md#fn435) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders/{renderId}/archive/retry` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.retryArchive](routes.md#r559) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-render-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 417 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L418)

### op418

**获取成片下载授权** · IC-017 · 待验证 · api

[`ic.scriptVideo.grantScriptDownload`](ic.md#fn433) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos/{copyId}/renders/{renderId}/archive/download-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.downloadGrant](routes.md#r558) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/use-script-video-render-actions.ts) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 418 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L419)

### op419

**用教程脚本创建个人副本** · IC-017 · 待验证 · api

[`ic.scriptVideo.createScriptCopy`](ic.md#fn424) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/script-videos` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ScriptVideoController.create](routes.md#r555) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/ic-001/canvas/BundleDraft.tsx) · [用例](../../apps/web/test/ic-data.spec.mts) · [旧表 419 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L420)

### op420

**播放脚本渲染结果** · IC-017 · 待验证 · api

[`ic.scriptVideo.retryScriptRender`](ic.md#fn436) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/RenderCard.tsx) L286 · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 420 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L421)

[原生消费 · 静态 L286](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/RenderCard.tsx#L286)

浏览器 video 读取渲染结果的 playback 地址。用例核对输出版本并独立取回字节检查摘要。

### op421

**下载脚本渲染归档** · IC-017 · 待验证 · api

[`ic.scriptVideo.grantScriptDownload`](ic.md#fn433) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/RenderCard.tsx) L131 · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 421 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L422)

[原生消费 · 静态 L131](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/RenderCard.tsx#L131)

浏览器链接消费归档授权。用例从 href 取件核对长度和 SHA-256，未模拟点击。

### op422

**脚本项目准入** · IC-017 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/script-video/page.tsx) · [用例](../../apps/web/test/ic-017-script-video.spec.mts) · [旧表 422 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L423)

页面在服务端核验会话和项目权限。

## Signatures

### fn218

[`ic.assistant.assistantPath`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, suffix: string) => string
```

### fn219

[`ic.assistant.confirmChange`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, changeId: string, adoptSuggestedTitle?: boolean, signal?: AbortSignal | undefined) => Promise<AssistantResult<{ change: AssistantChange; canvas: CanvasProject; }>>
```

### fn220

[`ic.assistant.createCanvas`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, name: string, document: CanvasDocument) => Promise<AssistantResult<CanvasProject>>
```

### fn221

[`ic.assistant.createGrant`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, input: { allowedTools: string[]; allowedNodeIds: string[]; videoAnalysisVersion?: number; }, signal?: AbortSignal | undefined) => Promise<AssistantResult<{ grant: AssistantGrant; token: string | null; }>>
```

### fn222

[`ic.assistant.generationProfiles`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, purpose: string) => Promise<AssistantResult<JsonRecord>>
```

### fn223

[`ic.assistant.getChange`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, changeId: string, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantChangeDetail>>
```

### fn224

[`ic.assistant.listAudit`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantAudit[]>>
```

### fn225

[`ic.assistant.listChanges`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantChange[]>>
```

### fn226

[`ic.assistant.listGrants`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantGrant[]>>
```

### fn227

[`ic.assistant.loadCanvas`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string) => Promise<AssistantResult<CanvasProject>>
```

### fn228

[`ic.assistant.loadCanvasList`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string) => Promise<AssistantResult<CanvasProjectSummaryLite[]>>
```

### fn229

[`ic.assistant.loadTextCapabilities`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string) => Promise<AssistantResult<ModelCapability[]>>
```

### fn230

[`ic.assistant.mediaCommand`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, action: "confirm" | "history" | "reject", body: JsonRecord, signal?: AbortSignal | undefined) => Promise<AssistantResult<JsonRecord>>
```

### fn231

[`ic.assistant.readDialog`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, body: JsonRecord, signal?: AbortSignal | undefined) => Promise<AssistantResult<JsonRecord>>
```

### fn232

[`ic.assistant.rejectChange`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, changeId: string, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantChange>>
```

### fn233

[`ic.assistant.revokeGrant`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, grantId: string, expectedRevision: number, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantGrant>>
```

### fn234

[`ic.assistant.runAssistant`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, input: RunAssistantInput, signal?: AbortSignal | undefined) => Promise<AssistantResult<AssistantRunResponse>>
```

### fn235

[`ic.assistant.undoChange`](../../apps/web/lib/ic/assistant/assistant-api.ts)

```ts
(workspaceId: string, canvasId: string, changeId: string, signal?: AbortSignal | undefined) => Promise<AssistantResult<{ change: AssistantChange; canvas: CanvasProject; }>>
```

### fn236

[`ic.canvas.captureCanvasFrame`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, canvasId: string, input: CanvasFrameCaptureInput) => Promise<CanvasResult<CanvasFrameCaptureValue>>
```

### fn237

[`ic.canvas.deriveCanvasMedia`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, canvasId: string, input: CanvasDeriveInput) => Promise<CanvasResult<Derivation>>
```

### fn238

[`ic.canvas.exportCanvasArchive`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, canvasId: string) => Promise<CanvasResult<CanvasArchiveExportValue>>
```

### fn239

[`ic.canvas.importCanvasArchive`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, file: CanvasArchiveFile) => Promise<CanvasResult<CanvasArchiveImportValue>>
```

### fn240

[`ic.canvas.isCanvasDeriveInput`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(value: unknown) => value is CanvasDeriveInput
```

### fn241

[`ic.canvas.listCanvases`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, { includeLayout }?: { includeLayout?: boolean; }) => Promise<CanvasResult<CanvasProjectSummary[]>>
```

### fn242

[`ic.canvas.manageCanvas`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, action: CanvasOperation) => Promise<Managed>
```

### fn243

[`ic.canvas.openCanvas`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, canvasId: string) => Promise<CanvasResult<CanvasProject>>
```

### fn244

[`ic.canvas.renameCanvas`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, canvasId: string, expectedVersion: number, name: string) => Promise<CanvasResult<CanvasProject>>
```

### fn245

[`ic.canvas.saveCanvasDocument`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(workspaceId: string, canvasId: string, expectedVersion: number, document: CanvasDocument, imports?: readonly CanvasPersonalImport[] | undefined) => Promise<CanvasResult<CanvasProject>>
```

### fn246

[`ic.canvas.triggerBlobDownload`](../../apps/web/lib/canvas-archive-client.ts)

```ts
(blob: Blob, fileName: string) => void
```

### fn247

[`ic.canvasAccess.checkCanvas`](../../apps/web/lib/ic/canvas/canvas-access.ts)

```ts
(workspace: CanvasWorkspaceOption, signal: AbortSignal) => Promise<"active" | "changed" | "offline">
```

### fn248

[`ic.canvasAccess.sourceActor`](../../apps/web/lib/ic/canvas/canvas-access.ts)

```ts
(detail: WorkbenchDetail, signal: AbortSignal, retained: boolean) => Promise<string | null>
```

### fn249

[`ic.canvasBundle.boardFile`](../../apps/web/lib/ic/canvas/bundle-archive.ts)

```ts
(workspace: string, row: BundleResource) => Promise<File>
```

### fn250

[`ic.canvasClipboard.copySelection`](../../apps/web/lib/ic/canvas/canvas-clipboard-client.ts)

```ts
(workspace: string, source: CanvasProject, selectedIds: string[]) => Promise<string>
```

### fn251

[`ic.canvasClipboard.pasteSelection`](../../apps/web/lib/ic/canvas/canvas-clipboard-client.ts)

```ts
(workspace: string, target: CanvasProject, token: string, viewport: { x: number; y: number; k: number; width: number; height: number; }) => Promise<{ canvas: CanvasProject; ids: string[]; pending: boolean; }>
```

### fn252

[`ic.canvasLibrary.saveNode`](../../apps/web/lib/ic/canvas/library-node-client.ts)

```ts
(scope: { workspaceId: string; workbench: "ic"; }, source: Source, signal: AbortSignal) => Promise<CanvasResult<SavedNode>>
```

### fn253

[`ic.canvasMedia.archivedImage`](../../apps/web/lib/ic/canvas/canvas-media.ts)

```ts
(url: string, file: CanvasMediaSummary, signal: AbortSignal) => Promise<Blob>
```

### fn254

[`ic.canvasMedia.downloadEntry`](../../apps/web/lib/ic/canvas/canvas-media.ts)

```ts
(url: string, limit: number) => Promise<{ ext: string; data: Uint8Array<ArrayBuffer>; }>
```

### fn255

[`ic.canvasMedia.localPreview`](../../apps/web/lib/ic/canvas/canvas-media.ts)

```ts
(src: string, signal: AbortSignal) => Promise<string>
```

### fn256

[`ic.canvasMedia.previewBase`](../../apps/web/lib/ic/canvas/canvas-media.ts)

```ts
(workspace: string, canvas: CanvasProject) => string | undefined
```

### fn257

[`ic.canvasMedia.readPeaks`](../../apps/web/lib/ic/canvas/canvas-media.ts)

```ts
(src: string, signal: AbortSignal) => Promise<number[]>
```

### fn258

[`ic.canvasNodes.nodeErrorMessage`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(error: unknown) => string
```

### fn259

[`ic.canvasNodes.nodeProfiles`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(workspaceId: string, kind: string) => Promise<ImageProfile[]>
```

### fn260

[`ic.canvasNodes.nodeScope`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(run: NodeRun, requestBody: Record<string, unknown>) => (string | number | Record<string, unknown>)[]
```

### fn261

[`ic.canvasNodes.promoteDraft`](../../apps/web/lib/ic/canvas/canvas-node-draft.ts)

```ts
(scope: DraftScope, draft: { body: VideoGenerationRequestBody; sourceDraft: { invocationId: string; platformVersionId: string; }; expiresAt: unknown; canPromote: boolean; }) => Promise<string>
```

### fn262

[`ic.canvasNodes.promotionRequest`](../../apps/web/lib/ic/canvas/canvas-node-draft.ts)

```ts
(scope: DraftScope, invocationId: string) => Promise<{ body: VideoGenerationRequestBody; sourceDraft: { invocationId: string; platformVersionId: string; }; expiresAt: unknown; canPromote: boolean; }>
```

### fn263

[`ic.canvasNodes.runNode`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(run: NodeRun, knownId?: string | undefined) => Promise<{ status: string; id: string; output: string; }>
```

### fn264

[`ic.canvasNodes.runNodes`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(run: NodeRun, previous?: { id: string; status: string; output: string; }[] | undefined) => Promise<{ id: string; status: string; output: string; }[]>
```

### fn265

[`ic.canvasNodes.saveNodeText`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(run: NodeRun, previous: { id: string; status: string; output: string; }[]) => Promise<void>
```

### fn266

[`ic.canvasNodes.saveVideoField`](../../apps/web/lib/ic/canvas/canvas-node-video.ts)

```ts
(run: EditScope, key: "elements" | "shots", value: unknown[]) => Promise<CanvasProject>
```

### fn267

[`ic.canvasNodes.savedSystem`](../../apps/web/lib/ic/canvas/canvas-node-client.ts)

```ts
(scope: string, visionProject: string) => Promise<{ value: string | null; source: string; actor: string | undefined; }>
```

### fn268

[`ic.canvasPackage.exportCanvasPackage`](../../apps/web/lib/ic/canvas/canvas-package-client.ts)

```ts
(workspaceId: string, selection?: CanvasPackageSelection) => Promise<CanvasResult<CanvasExportPackage>>
```

### fn269

[`ic.canvasPackage.exportCanvasSelectionArchive`](../../apps/web/lib/ic/canvas/canvas-package-zip.ts)

```ts
(detail: WorkbenchDetail, items: readonly Selected[], signal?: AbortSignal) => Promise<CanvasResult<CanvasArchiveExportValue>>
```

### fn270

[`ic.canvasPackage.importCanvasPackage`](../../apps/web/lib/ic/canvas/canvas-package-client.ts)

```ts
(workspaceId: string, input: CanvasPackageImport) => Promise<CanvasResult<CanvasProject[]>>
```

### fn271

[`ic.canvasPng.appendPng`](../../apps/web/lib/ic/canvas/canvas-png-client.ts)

```ts
(input: Input, pieces: Piece[], saved: (base: CanvasProject) => void) => Promise<CanvasProject>
```

### fn272

[`ic.canvasPng.asset`](../../apps/web/lib/ic/canvas/canvas-png-client.ts)

```ts
(node: CanvasNode) => { assetId: string; versionId: string; } | undefined
```

### fn273

[`ic.canvasPng.grant`](../../apps/web/lib/ic/canvas/canvas-png-client.ts)

```ts
(workspace: string, canvas: CanvasProject, node: CanvasNode, project: string, signal: AbortSignal) => Promise<void>
```

### fn274

[`ic.canvasPng.verifyOriginal`](../../apps/web/lib/ic/canvas/canvas-png-client.ts)

```ts
(canvas: CanvasProject, node: CanvasNode, src: string, signal: AbortSignal, workspace?: string | undefined) => Promise<void>
```

### fn275

[`ic.depth.cancelDepthJob`](../../apps/web/lib/depth-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string, jobId: string) => Promise<DepthResult<DepthJob>>
```

### fn276

[`ic.depth.fetchDepthVideo`](../../apps/web/lib/depth-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string, jobId: string) => Promise<DepthResult<DepthVideoDownload>>
```

### fn277

[`ic.depth.listDepthJobs`](../../apps/web/lib/depth-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string) => Promise<DepthResult<DepthJob[]>>
```

### fn278

[`ic.depth.reconcileDepthJob`](../../apps/web/lib/depth-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string, jobId: string) => Promise<DepthResult<DepthJob>>
```

### fn279

[`ic.depth.submitDepthJob`](../../apps/web/lib/depth-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string, input: DepthSubmitInput) => Promise<DepthResult<DepthSubmitOutcome>>
```

### fn280

[`ic.depthSource.currentVersion`](../../apps/web/lib/ic/depth/depth-source.ts)

```ts
(s: DepthSource) => Promise<VideoAsset>
```

### fn281

[`ic.depthSource.loadOriginal`](../../apps/web/lib/ic/depth/depth-source.ts)

```ts
(s: DepthSource, signal: AbortSignal, file?: File | undefined) => Promise<{ blob: Blob; clock: { width: number; height: number; frames: number; duration: number; sourceWidth: number; sourceHeight: number; rotation: number; displayWidth: number; displayHeight: number; }; timing: { origin: number; num: number; den: number; index: { pts: number[]; end: number; scale: number; } | undefined; }; digest: string; }>
```

### fn282

[`ic.depthSource.profiles`](../../apps/web/lib/ic/depth/depth-source.ts)

```ts
(workspaceId: string) => Promise<ModelCapability[]>
```

### fn283

[`ic.director.checkWriter`](../../apps/web/lib/ic/director/director-access.ts)

```ts
(workspaceId: string) => Promise<string | null>
```

### fn284

[`ic.director.directorUser`](../../apps/web/lib/ic/director/director-access.ts)

```ts
() => Promise<string | null>
```

### fn285

[`ic.directorActor.actorEndpoint`](../../apps/web/lib/ic/director/ue-loader.ts)

```ts
(workspaceId: string, canvasId: string) => string
```

### fn286

[`ic.directorActor.loadActor`](../../apps/web/lib/ic/director/ue-loader.ts)

```ts
(endpoint: string) => Promise<Mesh>
```

### fn287

[`ic.directorModels.loadProjectModel`](../../apps/web/lib/ic/director/director-model-client.ts)

```ts
(asset: DirectorAsset, doc: LabDocument, context: PanoramaSourceContext) => Promise<{ mesh: { scene: Group<Object3DEventMap>; vertices: never[]; triangles: never[]; }; stats: { vertices: number; triangles: number; normals: number; uvs: number; textures: number; materials: number; }; notice: string; sha256: string; bytes: number; }>
```

### fn288

[`ic.directorModels.readModel`](../../apps/web/lib/ic/director/director-model-client.ts)

```ts
(base: string, entry: PersonalAssetEntryView) => Promise<{ mesh: { scene: Group<Object3DEventMap>; vertices: never[]; triangles: never[]; }; stats: { vertices: number; triangles: number; normals: number; uvs: number; textures: number; materials: number; }; notice: string; sha256: string; bytes: number; }>
```

### fn289

[`ic.directorModels.saveModelBundle`](../../apps/web/lib/ic/director/director-model-client.ts)

```ts
(base: string, title: string, bytes: Uint8Array<ArrayBufferLike>, metadata: { files: (string | number)[][]; digest: string | undefined; thumbnail: string; }) => Promise<void>
```

### fn290

[`ic.generationHistory.HistoryFailure`](../../apps/web/lib/generation-history-client.ts)

```ts
typeof HistoryFailure
```

### fn291

[`ic.generationHistory.changeHistory`](../../apps/web/lib/generation-history-client.ts)

```ts
(scope: HistoryScope, action: HistoryAction, rows: HistoryItem[], signal: AbortSignal) => Promise<void>
```

### fn292

[`ic.generationHistory.downloadHistory`](../../apps/web/lib/generation-history-client.ts)

```ts
(scope: HistoryScope, row: HistoryItem, file: HistoryOutput, signal: AbortSignal) => Promise<void>
```

### fn293

[`ic.generationHistory.loadHistory`](../../apps/web/lib/generation-history-client.ts)

```ts
(scope: HistoryScope, view: HistoryView, cursor: string | null, localIds: string[], signal: AbortSignal) => Promise<{ canManage: boolean; nextCursor: string | null; excluded: Set<string>; foreign: Set<string>; items: HistoryItem[]; }>
```

### fn294

[`ic.generationPrompt.prefixedPrompt`](../../apps/web/lib/ic-generation-prompt.ts)

```ts
(prompt: string, system: string) => string
```

### fn295

[`ic.generationPrompt.readGenerationPrompt`](../../apps/web/lib/ic-generation-prompt.ts)

```ts
(workspaceId: string, kind: string) => Promise<string>
```

### fn296

[`ic.generationPrompt.verifyGenerationPrompt`](../../apps/web/lib/ic-generation-prompt.ts)

```ts
(workspaceId: string, kind: string, expected: string) => Promise<void>
```

### fn297

[`ic.hypit.catalog`](../../apps/web/lib/hypit.ts)

```ts
({ workspaceId, projectId }: Project) => Promise<Catalog>
```

### fn298

[`ic.hypit.defaultVideoSeconds`](../../apps/web/lib/hypit.ts)

```ts
(policy: VideoModelPolicy | undefined) => number | null
```

### fn299

[`ic.hypit.exportPlan`](../../apps/web/lib/hypit.ts)

```ts
(plan: Plan) => void
```

### fn300

[`ic.hypit.filterSourceChoices`](../../apps/web/lib/hypit.ts)

```ts
(items: Catalog, keyword: string) => { project: VideoAsset[]; personal: PersonalAssetEntryView[]; }
```

### fn301

[`ic.hypit.isAbortError`](../../apps/web/lib/hypit.ts)

```ts
(error: unknown) => boolean
```

### fn302

[`ic.hypit.isTerminalHypitFailure`](../../apps/web/lib/hypit.ts)

```ts
(error: unknown) => boolean
```

### fn303

[`ic.hypit.migrateDraft`](../../apps/web/lib/hypit.ts)

```ts
(value: unknown) => Draft
```

### fn304

[`ic.hypit.post`](../../apps/web/lib/hypit.ts)

```ts
<T>(project: Project, path: string, body: unknown, options?: HypitPostOptions) => Promise<T>
```

### fn305

[`ic.hypit.readDraft`](../../apps/web/lib/hypit.ts)

```ts
(key: string, storage?: KeyValueStorage) => Draft
```

### fn306

[`ic.hypit.requestVideo`](../../apps/web/lib/hypit.ts)

```ts
(draft: Draft, items: Catalog) => { elements?: { name: string; role: string; description?: string; references: { assetId: string; versionId: string; }[]; }[]; shots?: { prompt: string; durationSec: number; }[]; sourceDraft?: { invocationId: string; platformVersionId: string; }; purpose: "media.generate" | "video.generate"; profileKey: string; idempotencyKey: string; parameters: Record<string, unknown>; kind: "video"; aspectRatio?: string; resolution?: string; count: number; references?: VideoGenerationReference[]; expectedModel: { modelId: string; configVersion: number; }; }
```

### fn307

[`ic.hypit.saveDraft`](../../apps/web/lib/hypit.ts)

```ts
(key: string, draft: Draft, storage?: KeyValueStorage) => void
```

### fn308

[`ic.hypit.selectVideoModel`](../../apps/web/lib/hypit.ts)

```ts
(draft: Draft, items: Catalog, model: string) => Partial<Draft>
```

### fn309

[`ic.hypit.videoDurationValues`](../../apps/web/lib/hypit.ts)

```ts
(policy: VideoModelPolicy | undefined) => number[]
```

### fn310

[`ic.hypitBuild.canStart`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(d: { target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; }, version: number) => boolean
```

### fn311

[`ic.hypitBuild.cancel`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(base: string, context: Context, run: { target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; revision: number; createdAt: string; attempt: number; state: "built" | "cancel_requested" | "cancelled" | "failed" | "prepared" | "publishing" | "queued" | "reconcile_required" | "running" | "succeeded"; code: unknown; output: { versionId: string; bytes: number; sha256: string; fileName: string; } | null; }, signal: AbortSignal) => Promise<{ target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; revision: number; createdAt: string; attempt: number; state: "built" | "cancel_requested" | "cancelled" | "failed" | "prepared" | "publishing" | "queued" | "reconcile_required" | "running" | "succeeded"; code: unknown; output: { versionId: string; bytes: number; sha256: string; fileName: string; } | null; }>
```

### fn312

[`ic.hypitBuild.hypitBase`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
({ workspaceId, projectId }: Context) => string
```

### fn313

[`ic.hypitBuild.hypitPath`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(base: string, id: string) => string
```

### fn314

[`ic.hypitBuild.prepare`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(base: string, context: Context, signal: AbortSignal) => Promise<{ target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; }>
```

### fn315

[`ic.hypitBuild.recent`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(base: string, context: Context, signal: AbortSignal) => Promise<{ target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; revision: number; createdAt: string; attempt: number; state: "built" | "cancel_requested" | "cancelled" | "failed" | "prepared" | "publishing" | "queued" | "reconcile_required" | "running" | "succeeded"; code: unknown; output: { versionId: string; bytes: number; sha256: string; fileName: string; } | null; }[]>
```

### fn316

[`ic.hypitBuild.refresh`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(base: string, context: Context, id: string, signal: AbortSignal) => Promise<{ target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; revision: number; createdAt: string; attempt: number; state: "built" | "cancel_requested" | "cancelled" | "failed" | "prepared" | "publishing" | "queued" | "reconcile_required" | "running" | "succeeded"; code: unknown; output: { versionId: string; bytes: number; sha256: string; fileName: string; } | null; }>
```

### fn317

[`ic.hypitBuild.submit`](../../apps/web/lib/ic/assistant/hypit-build-client.ts)

```ts
(base: string, context: Context, item: { target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; }, signal: AbortSignal) => Promise<{ target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; revision: number; createdAt: string; attempt: number; state: "built" | "cancel_requested" | "cancelled" | "failed" | "prepared" | "publishing" | "queued" | "reconcile_required" | "running" | "succeeded"; code: unknown; output: { versionId: string; bytes: number; sha256: string; fileName: string; } | null; }>
```

### fn318

[`ic.hypitFile.loadFile`](../../apps/web/lib/ic/assistant/hypit-file.ts)

```ts
(scope: { workspaceId: string; canvasId: string; grantId: string; profileKey: string; }, turnKey: string, page: number, video: boolean, abort: AbortSignal) => Promise<{ frames: string[]; blob: Blob; }>
```

### fn319

[`ic.hypitFile.verify`](../../apps/web/lib/ic/assistant/hypit-file.ts)

```ts
(res: Response, size: number, sha: unknown) => Promise<Uint8Array<ArrayBuffer>>
```

### fn320

[`ic.hypitStudio.requestAnalysis`](../../apps/web/lib/ic/hypit/hypit-client.ts)

```ts
({ project, source, draft, run, signal }: AnalysisInput) => Promise<{ plan?: Plan; stage?: string; }>
```

### fn321

[`ic.hypitStudio.resolveReplacement`](../../apps/web/lib/ic/hypit/hypit-client.ts)

```ts
(project: Project, replacement: SourceReplacement, items: Catalog) => Promise<{ source: Source; refresh: boolean; }>
```

### fn322

[`ic.hypitStudio.writeCanvas`](../../apps/web/lib/ic/hypit/hypit-client.ts)

```ts
(project: Project, plan: Plan, source: Source, { canvasId, expectedVersion }: { canvasId: string; expectedVersion: number | undefined; }, result: VideoRegistration | undefined) => Promise<{ canvas: { name: string; }; }>
```

### fn323

[`ic.hypitTransfer.transfer`](../../apps/web/lib/ic/assistant/hypit-transfer.ts)

```ts
(path: string, run: { target: string; width: number; height: number; frameRate: number; frameCount: number; durationSeconds: number; draftId: string; canvasVersion: number; snapshotSha256: string; canSubmit: boolean; blockedCode: string | null; expiresAt: string; revision: number; createdAt: string; attempt: number; state: "built" | "cancel_requested" | "cancelled" | "failed" | "prepared" | "publishing" | "queued" | "reconcile_required" | "running" | "succeeded"; code: unknown; output: { versionId: string; bytes: number; sha256: string; fileName: string; } | null; }, abort: AbortSignal) => Promise<void>
```

### fn324

[`ic.image.collectImageGeneration`](../../apps/web/lib/image-creation-client.ts)

```ts
(input: CollectGenerationInput) => Promise<ImageRequestError | { ok: true; task: ImageCreationTask; }>
```

### fn325

[`ic.image.fetchImageAssets`](../../apps/web/lib/image-creation-client.ts)

```ts
(workspaceId: string, projectId: string) => Promise<ImageRequestError | { ok: true; assets: ImageCreationAsset[]; }>
```

### fn326

[`ic.image.fetchImageProjects`](../../apps/web/lib/image-creation-client.ts)

```ts
(workspaceId: string) => Promise<ImageRequestError | { ok: true; projects: ImageCreationProjectOption[]; }>
```

### fn327

[`ic.image.lookupImagePart`](../../apps/web/lib/image-creation-client.ts)

```ts
(workspaceId: string, projectId: string, body: Record<string, unknown>) => Promise<ParsedImageEnvelope>
```

### fn328

[`ic.image.lookupImageTask`](../../apps/web/lib/image-creation-client.ts)

```ts
(workspaceId: string, projectId: string, task: ImageCreationTask) => Promise<ImageCreationTask>
```

### fn329

[`ic.image.submitImageGeneration`](../../apps/web/lib/image-creation-client.ts)

```ts
(input: SubmitGenerationInput) => Promise<{ task: ImageCreationTask; }>
```

### fn330

[`ic.imageEdit.editPrompt`](../../apps/web/lib/image-creation-edit.ts)

```ts
(edit: ImageEdit) => string
```

### fn331

[`ic.imageEdit.editTarget`](../../apps/web/lib/image-creation-edit.ts)

```ts
(target: EditTarget) => { workspaceId: string; projectId: string; assetId: string; versionId: string; profileKey: string; modelId: string; configVersion: number; aspectRatio: string; quality?: string; resolution?: string; }
```

### fn332

[`ic.imageEdit.markedPrompt`](../../apps/web/lib/image-creation-edit.ts)

```ts
(prompt: string, system?: string) => string
```

### fn333

[`ic.imageEdit.prepareImageEdit`](../../apps/web/lib/image-creation-edit.ts)

```ts
(target: EditTarget, edit: ImageEdit, system?: string) => Promise<ImageCreationRequest>
```

### fn334

[`ic.imageEdit.readEditImage`](../../apps/web/lib/image-creation-edit.ts)

```ts
(source: EditSource) => Promise<ImageBitmap>
```

### fn335

[`ic.imageEdit.verifyEditRetry`](../../apps/web/lib/image-creation-edit.ts)

```ts
(workspaceId: string, projectId: string, snapshot: ImageCreationRequest, recovering?: boolean) => Promise<void>
```

### fn336

[`ic.imageProfiles.activeImageProfile`](../../apps/web/lib/image-creation-capabilities.ts)

```ts
(profile: ImageProfile | undefined) => profile is ImageProfile
```

### fn337

[`ic.imageProfiles.fetchImageCapabilities`](../../apps/web/lib/image-creation-capabilities.ts)

```ts
(workspaceId: string) => Promise<ImageCreationApiResult<ModelCapability[]>>
```

### fn338

[`ic.imageProfiles.fetchImageCreationProfiles`](../../apps/web/lib/image-creation-capabilities.ts)

```ts
(workspaceId: string) => Promise<ImageCreationApiResult<ImageProfile[]>>
```

### fn339

[`ic.imageUpload.currentActor`](../../apps/web/lib/image-creation-upload.ts)

```ts
() => Promise<string | undefined>
```

### fn340

[`ic.imageUpload.uploadImageReference`](../../apps/web/lib/image-creation-upload.ts)

```ts
(workspaceId: string, projectId: string, file: File, manual?: { actorId: string; taskId: string | null; signal: AbortSignal; } | undefined) => Promise<UploadResult>
```

### fn341

[`ic.imageWorkflow.ImageWorkflowClientError`](../../apps/web/lib/image-workflow-client.ts)

```ts
typeof ImageWorkflowClientError
```

### fn342

[`ic.imageWorkflow.cancelImageWorkflowItem`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, runId: string, itemId: string) => Promise<ImageWorkflowRun>
```

### fn343

[`ic.imageWorkflow.checkImageWorkflowItem`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, runId: string, itemId: string) => Promise<ImageWorkflowRun>
```

### fn344

[`ic.imageWorkflow.createImageWorkflowBinding`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, input: { templateId: string; templateVersion: number; canvasId: string; nodeId: string; expectedCanvasVersion: number; }) => Promise<ImageWorkflowBinding>
```

### fn345

[`ic.imageWorkflow.createImageWorkflowRun`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, input: RunInput, previewFingerprint?: string | undefined) => Promise<{ replayed: boolean; run: ImageWorkflowRun; }>
```

### fn346

[`ic.imageWorkflow.fetchImageWorkflowBindings`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string) => Promise<ImageWorkflowBinding[]>
```

### fn347

[`ic.imageWorkflow.fetchImageWorkflowRuns`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string) => Promise<ImageWorkflowRun[]>
```

### fn348

[`ic.imageWorkflow.fetchTemplateVersion`](../../apps/web/lib/image-workflow-client.ts)

```ts
(templatesBase: string, templateId: string, version: number) => Promise<WorkflowTemplateDetail>
```

### fn349

[`ic.imageWorkflow.fetchWorkflowCanvases`](../../apps/web/lib/image-workflow-client.ts)

```ts
(canvasesBase: string) => Promise<CanvasSummary[]>
```

### fn350

[`ic.imageWorkflow.fetchWorkflowTemplates`](../../apps/web/lib/image-workflow-client.ts)

```ts
(templatesBase: string) => Promise<WorkflowTemplateSummary[]>
```

### fn351

[`ic.imageWorkflow.imageWorkflowBasePath`](../../apps/web/lib/image-workflow-client.ts)

```ts
(workspaceId: string, workbench: string, projectId: string) => string
```

### fn352

[`ic.imageWorkflow.openWorkflowCanvas`](../../apps/web/lib/image-workflow-client.ts)

```ts
(canvasesBase: string, canvasId: string) => Promise<CanvasDetail>
```

### fn353

[`ic.imageWorkflow.planSeries`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, input: unknown) => Promise<{ title: string; prompt: string; }[]>
```

### fn354

[`ic.imageWorkflow.previewImageWorkflowRun`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, input: RunInput) => Promise<JsonRecord>
```

### fn355

[`ic.imageWorkflow.projectImages`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string) => Promise<{ assetId: string; name: string; versionId: string; }[]>
```

### fn356

[`ic.imageWorkflow.refreshImageWorkflowRun`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, runId: string) => Promise<ImageWorkflowRun>
```

### fn357

[`ic.imageWorkflow.requestDesign`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, input: unknown) => Promise<WorkflowDesign>
```

### fn358

[`ic.imageWorkflow.retryImageWorkflowItem`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, runId: string, itemId: string) => Promise<ImageWorkflowRun>
```

### fn359

[`ic.imageWorkflow.saveDesign`](../../apps/web/lib/image-workflow-client.ts)

```ts
(base: string, design: WorkflowDesign) => Promise<WorkflowTemplateDetail>
```

### fn360

[`ic.imageWorkflow.workbenchCanvasesBasePath`](../../apps/web/lib/image-workflow-client.ts)

```ts
(workspaceId: string, workbench: string) => string
```

### fn361

[`ic.imageWorkflow.workbenchTemplatesBasePath`](../../apps/web/lib/image-workflow-client.ts)

```ts
(workspaceId: string, workbench: string) => string
```

### fn362

[`ic.nodeMediaEdit.replaceNodeMedia`](../../apps/web/lib/ic/canvas/node-media-edit.ts)

```ts
({ workspaceId, projectId, canvas, nodeId, source }: Input) => Promise<CanvasProject>
```

### fn363

[`ic.nodePromptSnapshot.copyNodePrompt`](../../apps/web/lib/ic/canvas/node-prompt-snapshot.ts)

```ts
(node: CanvasNode, authorized: boolean, write?: (text: string) => Promise<void>) => Promise<"已复制原提示词" | "无法写入剪贴板，请允许浏览器复制后重试" | "没有读取这张图片的权限" | "这张图片没有原提示词快照">
```

### fn364

[`ic.nodePromptSnapshot.copySavedPrompt`](../../apps/web/lib/ic/canvas/node-prompt-snapshot.ts)

```ts
(workspaceId: string, canvasId: string, node: CanvasNode, read: (workspaceId: string, canvasId: string) => Promise<CanvasResult<CanvasProject>>) => Promise<string>
```

### fn365

[`ic.nodePromptSnapshot.promptHint`](../../apps/web/lib/ic/canvas/node-prompt-snapshot.ts)

```ts
({ type, metadata }: CanvasNode) => "描述全景场景，或连接参考图片" | "描述图片的主体、环境和风格" | "描述希望对图片做的修改" | "描述要生成的文本" | "描述视频中的动作和镜头变化" | "输入对这段文本的修改要求" | "输入朗读文本或描述音频内容"
```

### fn366

[`ic.nodeWorkflow.listNodeWorkflows`](../../apps/web/lib/ic/canvas/node-workflow.ts)

```ts
(workspaceId: string) => Promise<WorkflowChoice[]>
```

### fn367

[`ic.nodeWorkflow.runNodeWorkflow`](../../apps/web/lib/ic/canvas/node-workflow.ts)

```ts
(ctx: Context) => Promise<{ key: string; version: string; assetId?: string; versionId?: string; requestKey: string; sourceNodeId: string; projectId: string; invocationId: string; status: string; }>
```

### fn368

[`ic.nodeWorkflow.saveNodeWorkflow`](../../apps/web/lib/ic/canvas/node-workflow.ts)

```ts
(ctx: Context, choice: WorkflowChoice | null, draft: string) => Promise<CanvasProject>
```

### fn369

[`ic.nodeWriteback.nodeOrder`](../../apps/web/lib/ic/canvas/node-writeback.ts)

```ts
(workspaceId: string, canvasId: string, body: Order) => Promise<{ results: { id: string; status: string; version: number | null; outputs: { assetId: string; versionId: string; }[]; output: string; }[]; errors: string[]; }>
```

### fn370

[`ic.panorama.decodePanorama`](../../apps/web/lib/ic/director/panorama-source.ts)

```ts
(bytes: Uint8Array<ArrayBuffer>, mimeType: string) => Promise<PanoramaPixels>
```

### fn371

[`ic.panorama.loadPanoramaPixels`](../../apps/web/lib/ic/director/panorama-source.ts)

```ts
(document: LabDocument, panorama: DirectorPanorama, context?: PanoramaSourceContext | undefined) => Promise<PanoramaPixels>
```

### fn372

[`ic.panorama.panoramaBytes`](../../apps/web/lib/ic/director/panorama-source.ts)

```ts
(document: LabDocument, sourceNodeId: string, context?: PanoramaSourceContext | undefined) => Promise<{ bytes: Uint8Array<ArrayBuffer>; mimeType: "image/jpeg" | "image/png" | "image/webp"; name: string; archived: boolean; }>
```

### fn373

[`ic.panorama.panoramaCandidates`](../../apps/web/lib/ic/director/panorama-source.ts)

```ts
(document: LabDocument) => PanoramaCandidate[]
```

### fn374

[`ic.panorama.panoramaDigest`](../../apps/web/lib/ic/director/panorama-source.ts)

```ts
(bytes: Uint8Array<ArrayBuffer>) => Promise<string>
```

### fn375

[`ic.popost.PopostApiError`](../../apps/web/lib/popost-client.ts)

```ts
typeof PopostApiError
```

### fn376

[`ic.popost.createPopostDownloadGrant`](../../apps/web/lib/popost-client.ts)

```ts
(base: string, popostId: string, renderId: string) => Promise<PopostDownloadGrant>
```

### fn377

[`ic.popost.createPopostProject`](../../apps/web/lib/popost-client.ts)

```ts
(base: string, input: PopostCreateInput) => Promise<PopostCreateResult>
```

### fn378

[`ic.popost.createPopostRender`](../../apps/web/lib/popost-client.ts)

```ts
(base: string, popostId: string, kind: PopostRenderKind, input: PopostRenderInput) => Promise<PopostRenderResult>
```

### fn379

[`ic.popost.fetchPlaybackBlob`](../../apps/web/lib/popost-client.ts)

```ts
(url: string) => Promise<string>
```

### fn380

[`ic.popost.fetchPopostDetail`](../../apps/web/lib/popost-client.ts)

```ts
(base: string, popostId: string) => Promise<PopostDetail>
```

### fn381

[`ic.popost.fetchPopostEngines`](../../apps/web/lib/popost-client.ts)

```ts
(base: string) => Promise<PopostEngine[]>
```

### fn382

[`ic.popost.fetchPopostProjects`](../../apps/web/lib/popost-client.ts)

```ts
(base: string) => Promise<PopostProject[]>
```

### fn383

[`ic.popost.parseErrorText`](../../apps/web/lib/popost-client.ts)

```ts
(error: unknown) => { code: string | null; message: string; }
```

### fn384

[`ic.popost.popostBasePath`](../../apps/web/lib/popost-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn385

[`ic.popost.retryPopostRender`](../../apps/web/lib/popost-client.ts)

```ts
(base: string, popostId: string, previous: PopostRender) => Promise<PopostRender>
```

### fn386

[`ic.popost.updatePopostProject`](../../apps/web/lib/popost-client.ts)

```ts
(base: string, popostId: string, input: PopostPatchInput) => Promise<PopostDetail>
```

### fn387

[`ic.popostHandoff.TransferAccessError`](../../apps/web/lib/ic/popost/handoff-access.ts)

```ts
typeof TransferAccessError
```

### fn388

[`ic.popostHandoff.authorizeTransfer`](../../apps/web/lib/ic/popost/handoff-access.ts)

```ts
(scope: Transfer, version?: string | undefined) => Promise<string>
```

### fn389

[`ic.promptLibrary.PromptLibraryError`](../../apps/web/lib/prompt-library-client.ts)

```ts
typeof PromptLibraryError
```

### fn390

[`ic.promptLibrary.createPromptCategory`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, input: { code: string; name: string; sourceKind?: "system"; }) => Promise<PromptCategoryView>
```

### fn391

[`ic.promptLibrary.createPromptEntry`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, input: PromptEntryInput) => Promise<PromptEntryView>
```

### fn392

[`ic.promptLibrary.createPromptReference`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, promptId: string, parameters: Record<string, unknown>) => Promise<PromptReferenceView>
```

### fn393

[`ic.promptLibrary.deletePromptEntry`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, promptId: string, expectedVersion: number) => Promise<{ id: string; version: number; }>
```

### fn394

[`ic.promptLibrary.listPromptCategories`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string) => Promise<PromptCategoryView[]>
```

### fn395

[`ic.promptLibrary.listPromptEntries`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, query: PromptListQuery) => Promise<PromptListResult>
```

### fn396

[`ic.promptLibrary.listPromptReferences`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string) => Promise<PromptReferenceView[]>
```

### fn397

[`ic.promptLibrary.readPromptReference`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, referenceId: string) => Promise<PromptReferenceView>
```

### fn398

[`ic.promptLibrary.updatePromptCategory`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, code: string, input: { expectedVersion: number; enabled?: boolean; name?: string; }) => Promise<PromptCategoryView>
```

### fn399

[`ic.promptLibrary.updatePromptEntry`](../../apps/web/lib/prompt-library-client.ts)

```ts
(workspaceId: string, promptId: string, input: PromptEntryUpdateInput) => Promise<PromptEntryView>
```

### fn400

[`ic.remake.createFrame`](../../apps/web/lib/remake-api.ts)

```ts
(workspaceId: string, projectId: string, referenceId: string, input: { timeSeconds: string; requestKey?: string; }) => Promise<RemakeResult<RemakeFrame>>
```

### fn401

[`ic.remake.importReference`](../../apps/web/lib/remake-api.ts)

```ts
(workspaceId: string, projectId: string, input: { assetId: string; versionId: string; }) => Promise<RemakeResult<RemakeImportOutcome>>
```

### fn402

[`ic.remake.listFrames`](../../apps/web/lib/remake-api.ts)

```ts
(workspaceId: string, projectId: string, referenceId: string) => Promise<RemakeResult<RemakeFrame[]>>
```

### fn403

[`ic.remake.listReferences`](../../apps/web/lib/remake-api.ts)

```ts
(workspaceId: string, projectId: string) => Promise<RemakeResult<RemakeReference[]>>
```

### fn404

[`ic.remake.listRemakeProjects`](../../apps/web/lib/remake-api.ts)

```ts
(workspaceId: string) => Promise<RemakeResult<RemakeProjects>>
```

### fn405

[`ic.remake.reconcileFrame`](../../apps/web/lib/remake-api.ts)

```ts
(workspaceId: string, projectId: string, referenceId: string, frameId: string) => Promise<RemakeResult<RemakeFrame>>
```

### fn406

[`ic.remakePlan.cancelRemakeAnalysis`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string) => Promise<RemakeResult<RemakePlanDetail>>
```

### fn407

[`ic.remakePlan.cancelRemakeRun`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string, runId: string) => Promise<RemakeResult<RemakePlanRun>>
```

### fn408

[`ic.remakePlan.createRemakePlan`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, input: { requestKey: string; referenceId: string; name: string; cuts?: number[]; speechProfileKey?: string; ocrProfileKey?: string; depthJobId?: string; requireDepth?: boolean; }) => Promise<RemakeResult<RemakePlanDetail>>
```

### fn409

[`ic.remakePlan.downloadRemakeGrant`](../../apps/web/lib/remake-plan-client.ts)

```ts
(grant: RemakeDownloadGrant, expectedVersionId: string, control?: AbortSignal | RemakeDownloadControl | undefined) => Promise<RemakeResult<void>>
```

### fn410

[`ic.remakePlan.getRemakePlan`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string) => Promise<RemakeResult<RemakePlanDetail>>
```

### fn411

[`ic.remakePlan.listRemakeEngines`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string) => Promise<RemakeResult<RemakePlanEngine[]>>
```

### fn412

[`ic.remakePlan.listRemakePlans`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, referenceId?: string | undefined) => Promise<RemakeResult<RemakePlanSummary[]>>
```

### fn413

[`ic.remakePlan.patchRemakePlan`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string, input: { expectedVersion: number; name?: string; audio?: ReplicaAudio; shots?: { index: number; replacement?: RemakePlanShotReplacement | null; camera?: "down" | "fixed" | "follow" | "left" | "pull" | "push" | "right" | "up"; amount?: number; transition?: "cut" | "dissolve" | "fade" | "slide" | "wipe" | "zoom"; transitionFrames?: number; direction?: "down" | "left" | "right" | "up"; heading?: string; body?: string; hideText?: boolean; }[]; }) => Promise<RemakeResult<RemakePlanDetail>>
```

### fn414

[`ic.remakePlan.reconcileRemakeAnalysis`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string) => Promise<RemakeResult<RemakePlanDetail>>
```

### fn415

[`ic.remakePlan.recoverRemakeRun`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string, runId: string) => Promise<RemakeResult<RemakePlanRun>>
```

### fn416

[`ic.remakePlan.requestRemakeGrant`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string, runId: string, expectedVersionId?: string | undefined) => Promise<RemakeResult<RemakeDownloadGrant>>
```

### fn417

[`ic.remakePlan.reviewRemakeShot`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string, shotIndex: number, input: { expectedVersion: number; status: "approved" | "flagged" | "pending"; note: string | null; }) => Promise<RemakeResult<RemakePlanDetail>>
```

### fn418

[`ic.remakePlan.runRemakePreviewOrExport`](../../apps/web/lib/remake-plan-client.ts)

```ts
(workspaceId: string, projectId: string, planId: string, kind: "export" | "preview", input: { requestKey: string; engine: "internal-popost" | "self"; version?: number; async?: boolean; }) => Promise<RemakeResult<RemakePlanRun>>
```

### fn419

[`ic.remakeUpload.uploadAssetMedia`](../../apps/web/lib/remake-upload.ts)

```ts
<K extends DubMediaKind>(workspaceId: string, projectId: string, file: File, category: K) => Promise<RemakeResult<UploadedAssetRef<K>>>
```

### fn420

[`ic.remakeUpload.uploadReferenceVideo`](../../apps/web/lib/remake-upload.ts)

```ts
(workspaceId: string, projectId: string, file: File) => Promise<RemakeResult<RemakeImportOutcome>>
```

### fn421

[`ic.scriptVideo.ScriptVideoApiError`](../../apps/web/lib/script-video-client.ts)

```ts
typeof ScriptVideoApiError
```

### fn422

[`ic.scriptVideo.confirmScriptVideo`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, task: ScriptTaskView, profiles: ScriptModelProfile[]) => Promise<ScriptCopyDetail>
```

### fn423

[`ic.scriptVideo.createScriptArchive`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, renderId: string) => Promise<ScriptArchive>
```

### fn424

[`ic.scriptVideo.createScriptCopy`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, input: ScriptCreateInput) => Promise<ScriptCopyDetail>
```

### fn425

[`ic.scriptVideo.createScriptRender`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, requestKey: string) => Promise<ScriptRenderView>
```

### fn426

[`ic.scriptVideo.fetchScriptArchive`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, renderId: string) => Promise<ScriptArchive>
```

### fn427

[`ic.scriptVideo.fetchScriptCopies`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string) => Promise<ScriptCopySummary[]>
```

### fn428

[`ic.scriptVideo.fetchScriptCopy`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string) => Promise<ScriptCopyDetail>
```

### fn429

[`ic.scriptVideo.fetchScriptExample`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, exampleId: string) => Promise<ScriptExampleDetail>
```

### fn430

[`ic.scriptVideo.fetchScriptExamples`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string) => Promise<ScriptExampleSummary[]>
```

### fn431

[`ic.scriptVideo.fetchScriptProfiles`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, purpose: string) => Promise<ScriptModelProfile[]>
```

### fn432

[`ic.scriptVideo.fetchScriptRenders`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string) => Promise<ScriptRenderView[]>
```

### fn433

[`ic.scriptVideo.grantScriptDownload`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, renderId: string) => Promise<ScriptDownloadGrant>
```

### fn434

[`ic.scriptVideo.previewScript`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, input: ScriptPreviewInput) => Promise<ScriptPreview>
```

### fn435

[`ic.scriptVideo.retryScriptArchive`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, renderId: string) => Promise<ScriptArchive>
```

### fn436

[`ic.scriptVideo.retryScriptRender`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, renderId: string) => Promise<ScriptRenderView>
```

### fn437

[`ic.scriptVideo.retryScriptTasks`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, input: ScriptRetryInput) => Promise<ScriptCopyDetail>
```

### fn438

[`ic.scriptVideo.scriptVideoBasePath`](../../apps/web/lib/script-video-client.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn439

[`ic.scriptVideo.scriptVideoErrorText`](../../apps/web/lib/script-video-client.ts)

```ts
(cause: unknown, fallback: string) => string
```

### fn440

[`ic.scriptVideo.stopScriptTasks`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, input: { version: number; requestKey: string; }) => Promise<ScriptCopyDetail>
```

### fn441

[`ic.scriptVideo.updateScriptCopy`](../../apps/web/lib/script-video-client.ts)

```ts
(base: string, copyId: string, input: ScriptPatchInput) => Promise<ScriptCopyDetail>
```

### fn442

[`ic.video.VideoGenerationClientError`](../../apps/web/lib/video-generation-http.ts)

```ts
typeof VideoGenerationClientError
```

### fn443

[`ic.video.collectVideoGeneration`](../../apps/web/lib/video-generation-client.ts)

```ts
(workspaceId: string, projectId: string, invocationId: string, wb?: VideoWorkbench, cancel?: boolean) => Promise<VideoGenerationResult & { replayed?: boolean; }>
```

### fn444

[`ic.video.confirmVideoGeneration`](../../apps/web/lib/video-generation-client.ts)

```ts
(path: string, body: VideoGenerationRequestBody) => Promise<string>
```

### fn445

[`ic.video.fetchVideoAssets`](../../apps/web/lib/video-generation-client.ts)

```ts
(workspaceId: string, projectId: string, wb?: VideoWorkbench) => Promise<VideoAsset[]>
```

### fn446

[`ic.video.fetchVideoCreationModels`](../../apps/web/lib/video-generation-client.ts)

```ts
(workspaceId: string, wb?: VideoWorkbench) => Promise<ModelCapability[]>
```

### fn447

[`ic.video.fetchVideoModels`](../../apps/web/lib/video-generation-client.ts)

```ts
(workspaceId: string, wb?: VideoWorkbench) => Promise<ModelCapability[]>
```

### fn448

[`ic.video.fetchVideoReadGrant`](../../apps/web/lib/video-generation-client.ts)

```ts
(target: string | { workspaceId: string; workbench: VideoWorkbench; }, projectId: string, assetId: string, versionId: string, purpose: "preview" | "transfer") => Promise<VideoReadGrant>
```

### fn449

[`ic.video.preflightVideoGeneration`](../../apps/web/lib/video-generation-client.ts)

```ts
(workspaceId: string, projectId: string, body: VideoGenerationRequestBody, wb?: VideoWorkbench) => Promise<VideoPreflightPlan>
```

### fn450

[`ic.video.recoverVideoGeneration`](../../apps/web/lib/video-generation-client.ts)

```ts
(path: string, body: { purpose: string; idempotencyKey: string; }) => Promise<VideoSubmitResult>
```

### fn451

[`ic.video.submitVideoGeneration`](../../apps/web/lib/video-generation-client.ts)

```ts
(path: string, body: VideoGenerationRequestBody, confirmation: string) => Promise<VideoSubmitResult>
```

### fn452

[`ic.video.videoClientErrorOf`](../../apps/web/lib/video-generation-client.ts)

```ts
(error: unknown, fallback?: string) => VideoGenerationClientError
```

### fn453

[`ic.video.videoFailureInfoOf`](../../apps/web/lib/video-generation-client.ts)

```ts
(error: unknown) => VideoTaskError & { status?: number; }
```

### fn454

[`ic.video.videoHistory`](../../apps/web/lib/video-generation-client.ts)

```ts
(path: string) => Promise<{ taskId: string; cancellable: boolean; model: string; idempotencyKey: string; fee: VideoFee; invocationId: string | null; status: string; waitingLogin: boolean; operation: "media.generate" | "video.generate"; }[]>
```

### fn455

[`ic.video.videoPath`](../../apps/web/lib/video-generation-client.ts)

```ts
(workspaceId: string, projectId: string, wb?: VideoWorkbench) => string
```

### fn456

[`ic.videoAccess.checkVideoProject`](../../apps/web/lib/ic/video/video-access.ts)

```ts
({ workspaceId, workbench, entitlementId, projectId, canWrite, role }: VideoScope, signal: AbortSignal) => Promise<"active" | "changed" | "offline">
```

### fn457

[`ic.videoRequests.assertPreflightMatches`](../../apps/web/lib/ic/video/video-request-control.ts)

```ts
(plan: VideoPreflightPlan, body: VideoGenerationRequestBody, configVersion: number) => void
```

### fn458

[`ic.videoRequests.awaitWithSignal`](../../apps/web/lib/ic/video/video-request-control.ts)

```ts
<Value>(pending: Promise<Value>, signal: AbortSignal) => Promise<Value>
```

### fn459

[`ic.videoRequests.downloadFromGrant`](../../apps/web/lib/ic/video/video-request-control.ts)

```ts
(url: string, fileName: string, signal: AbortSignal) => Promise<void>
```

### fn460

[`ic.videoRequests.quoteAndConfirmVideo`](../../apps/web/lib/ic/video/video-request-control.ts)

```ts
(path: string, body: VideoGenerationRequestBody, signal: AbortSignal) => Promise<string>
```

### fn461

[`ic.videoRequests.throwIfAborted`](../../apps/web/lib/ic/video/video-request-control.ts)

```ts
(signal: AbortSignal) => void
```

### fn462

[`ic.voiceClone.AccessChanged`](../../apps/web/lib/voice-clone-client.ts)

```ts
typeof AccessChanged
```

### fn463

[`ic.voiceClone.loadChoices`](../../apps/web/lib/voice-clone-client.ts)

```ts
(scope: Scope, signal: AbortSignal, assetId?: string | undefined) => Promise<{ samples: Sample[]; enrollment: ModelCapability[]; synthesis: ModelCapability[]; }>
```

### fn464

[`ic.voiceClone.previewAudio`](../../apps/web/lib/voice-clone-client.ts)

```ts
(selection: Selection, order: Order, expected: { id: string; status: string; voice: unknown; invocation: unknown; audio: { versionId: string; byteSize: number; contentType: string; digest: string | null; } | null; }, signal: AbortSignal) => Promise<{ blob: Blob; expires: number; }>
```

### fn465

[`ic.voiceClone.synthesisRequest`](../../apps/web/lib/voice-clone-client.ts)

```ts
(selection: Selection, op: "recover" | "synthesize", order: Order, signal: AbortSignal, { beforeSend, previousId }: { beforeSend: () => void; previousId: string | undefined; }) => Promise<{ id: string; status: string; voice: unknown; invocation: unknown; audio: { versionId: string; byteSize: number; contentType: string; digest: string | null; } | null; }>
```

### fn466

[`ic.voiceClone.voiceRequest`](../../apps/web/lib/voice-clone-client.ts)

```ts
(selection: Selection, command: Command, signal: AbortSignal) => Promise<Voice>
```

### fn467

[`ic.workflowBatch.preview`](../../apps/web/lib/ic/image-workflows/workflow-batch.ts)

```ts
(base: string, input: Batch) => Promise<Preview>
```

### fn468

[`ic.workflowBatch.sendBatch`](../../apps/web/lib/ic/image-workflows/workflow-batch.ts)

```ts
(base: string, input: Batch, reviewed: Preview | null) => Promise<{ replayed: boolean; run: ImageWorkflowRun; }>
```
