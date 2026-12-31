# jm 操作与签名

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

[源入口](../../apps/web/lib/business-api/jm.ts) · [登记清单](../../apps/web/lib/business-api/coverage/jm.json) · [客户端参数与返回](#signatures)

## JM-001

口播任务

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [入口首次加载视频模型](#op760) | 待验证 | [`jm.narration.createNarrationApi.load`](jm.md#fn519) |
| [入口首次加载人物音色库](#op761) | 待验证 | [`jm.narration.createNarrationApi.load`](jm.md#fn519) |
| [首次列出项目任务](#op762) | 待验证 | [`jm.narration.createNarrationApi.load`](jm.md#fn519) |
| [保存或恢复后刷新任务列表](#op763) | 待验证 | [`jm.tasks.fetchNarrationTasks`](jm.md#fn584) |
| [独立入口重绑后读取新项目列表](#op764) | 待验证 | [`jm.narration.createNarrationApi.list`](jm.md#fn518) |
| [打开任务取得正式版本](#op765) | 待验证 | [`jm.tasks.fetchNarrationTask`](jm.md#fn583) |
| [独立页面套用前后回读任务版本与素材](#op766) | 待验证 | [`jm.narration.createNarrationApi.task`](jm.md#fn526) |
| [新建口播或带看草稿并校验表单](#op767) | 待验证 | [`jm.tasks.createNarrationTask`](jm.md#fn576) |
| [创建新稿按账号、项目、意图和内容生成幂等键](#op768) | 待验证 | [`jm.tasks.createNarrationTask`](jm.md#fn576) |
| [新建断回执和损坏回执后重试仍用原键](#op769) | 待验证 | [`jm.tasks.createNarrationTask`](jm.md#fn576) |
| [并发新建只提交一次，结束后允许再次新建](#op770) | 待验证 | [`jm.narration.createNarrationApi.save`](jm.md#fn522) |
| [独立前端创建断回执后按原键取回任务](#op771) | 待验证 | [`jm.narration.createNarrationApi.save`](jm.md#fn522) |
| [保存任务文案、校订稿、场景与手工编辑](#op772) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [旧稿按 expectedVersion 更新且剥离创建键](#op773) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [口播修订后重开核对模型参数及人民币预算](#op774) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [套用人物与音色模板](#op776) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [编辑器套用旧版本返回冲突并保留未保存选择](#op777) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [独立页面按任务版本套用素材模板](#op779) | 待验证 | [`jm.narration.createNarrationApi.apply`](jm.md#fn512) |
| [校验表单和金额精度](#op780) | 边界 | local |
| [旧稿重开区分人民币原文与历史预算](#op781) | 边界 | local |
| [同标签页新建草稿交接](#op782) | 边界 | local |
| [独立宿主在项目被拒后释放会话](#op809) | 边界 | local |
| [释放或重绑项目后拒绝旧实例读写](#op810) | 边界 | local |

## JM-002

人物与音色素材库

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [入口首次加载人物音色库](#op761) | 待验证 | [`jm.narration.createNarrationApi.load`](jm.md#fn519) |
| [独立页面套用前后回读任务版本与素材](#op766) | 待验证 | [`jm.narration.createNarrationApi.task`](jm.md#fn526) |
| [套用人物与音色模板](#op776) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [编辑器套用旧版本返回冲突并保留未保存选择](#op777) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [套用冲突停止后续语速测量](#op778) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [独立页面按任务版本套用素材模板](#op779) | 待验证 | [`jm.narration.createNarrationApi.apply`](jm.md#fn512) |
| [变更后重读素材库](#op783) | 待验证 | [`jm.tasks.fetchNarrationLibraries`](jm.md#fn580) |
| [读取已删除素材](#op784) | 待验证 | [`jm.library.libraryApi.trash`](jm.md#fn506) |
| [新建命名素材并声明项目和外传授权](#op785) | 待验证 | [`jm.library.libraryApi.create`](jm.md#fn500) |
| [修改素材名称](#op786) | 待验证 | [`jm.library.libraryApi.rename`](jm.md#fn503) |
| [设为默认素材](#op787) | 待验证 | [`jm.library.libraryApi.setDefault`](jm.md#fn505) |
| [取消默认素材](#op788) | 待验证 | [`jm.library.libraryApi.setDefault`](jm.md#fn505) |
| [将素材移入回收站](#op789) | 待验证 | [`jm.library.libraryApi.remove`](jm.md#fn502) |
| [恢复回收站素材](#op790) | 待验证 | [`jm.library.libraryApi.restore`](jm.md#fn504) |
| [素材库申请人物或音色预览](#op791) | 待验证 | [`jm.library.libraryApi.preview`](jm.md#fn501) |
| [素材库读取人物授权视频](#op792) | 待验证 | [`jm.library.libraryApi.preview`](jm.md#fn501) |
| [素材库读取音色授权音频](#op793) | 待验证 | [`jm.library.libraryApi.preview`](jm.md#fn501) |
| [分镜申请任务人物或音色副本预览](#op794) | 待验证 | [`jm.library.previewTaskMedia`](jm.md#fn508) |
| [分镜播放器读取人物参考授权视频](#op795) | 待验证 | [`jm.library.previewTaskMedia`](jm.md#fn508) |
| [分镜播放器读取音色参考授权音频](#op796) | 待验证 | [`jm.library.previewTaskMedia`](jm.md#fn508) |
| [新建人物或音色上传会话](#op797) | 待验证 | [`jm.library.libraryApi.upload`](jm.md#fn507) |
| [旧素材分片授权续签](#op798) | 待验证 | [`jm.library.libraryApi.upload`](jm.md#fn507) |
| [登记素材并核对角色、库及摘要](#op799) | 待验证 | [`jm.library.libraryApi.upload`](jm.md#fn507) |
| [查询单条素材详情](#op800) | 边界 | server |
| [预览挂载前回读任务快照](#op801) | 待验证 | [`jm.library.previewTaskMedia`](jm.md#fn508) |
| [素材库文件按旧授权逐片上传](#op802) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [素材库文件准备直传分片](#op803) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [素材库文件直传到签名地址](#op804) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [素材库文件确认直传分片摘要](#op805) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [素材变更后重读回收站](#op806) | 待验证 | [`jm.library.libraryApi.trash`](jm.md#fn506) |

## JM-003

平台登录与模型授权

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [入口首次加载视频模型](#op760) | 待验证 | [`jm.narration.createNarrationApi.load`](jm.md#fn519) |
| [口播修订后重开核对模型参数及人民币预算](#op774) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [重新取得可用模型与预算](#op807) | 待验证 | [`jm.tasks.fetchNarrationModels`](jm.md#fn581) |
| [工作台会话核对账号并监听失权](#op808) | 待验证 | [`jm.narration.openNarrationSession.check`](jm.md#fn528) |
| [独立宿主在项目被拒后释放会话](#op809) | 边界 | local |
| [释放或重绑项目后拒绝旧实例读写](#op810) | 边界 | local |
| [预设访问遭拒后复核当前项目](#op811) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [项目服务端核对平台身份](#op812) | 边界 | server |
| [真人授权与生产模型可用性验证](#op813) | 待验证 | pending |
| [预设加载和预览完成时核对项目](#op814) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |

## JM-004

语音转写与标点恢复

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [保存任务文案、校订稿、场景与手工编辑](#op772) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [转写完成后回读任务并回填文案](#op815) | 待验证 | [`jm.tasks.fetchNarrationTask`](jm.md#fn583) |
| [查询转写模型](#op816) | 待验证 | [`jm.models.fetchSpeechModels`](jm.md#fn510) |
| [续传前确认当前登录身份](#op817) | 待验证 | [`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) |
| [创建对标音视频上传会话](#op818) | 待验证 | [`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) |
| [对标文件续传补片或续签](#op819) | 待验证 | [`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) |
| [登记对标文件并清理续传记录](#op820) | 待验证 | [`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) |
| [打开任务读取转写原文与备份](#op821) | 待验证 | [`jm.transcription.fetchTranscriptionState`](jm.md#fn608) |
| [跟踪识别进度](#op822) | 待验证 | [`jm.transcription.fetchTranscriptionState`](jm.md#fn608) |
| [配置热词并提交转写或重新识别](#op823) | 待验证 | [`jm.transcription.startTranscription`](jm.md#fn610) |
| [仅预览标点调整](#op824) | 待验证 | [`jm.transcription.fetchPunctuationPreview`](jm.md#fn607) |
| [申请按时间区间回听对标原声](#op825) | 待验证 | [`jm.transcription.issuePreviewReadGrant`](jm.md#fn609) |
| [授权视频按转写区间回听](#op826) | 待验证 | [`jm.transcription.issuePreviewReadGrant`](jm.md#fn609) |
| [按识别时间区间定位原声](#op827) | 边界 | local |
| [逐次展示低置信度词及校订建议](#op828) | 边界 | local |
| [单独读取对标文件](#op829) | 边界 | server |
| [对标文件按旧授权逐片上传](#op830) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [对标文件准备直传分片](#op831) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [对标文件直传到签名地址](#op832) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [对标文件确认直传分片摘要](#op833) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |

## JM-005

语速校准与均衡分段

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [套用人物与音色模板](#op776) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [套用冲突停止后续语速测量](#op778) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [套用音色后只测语速](#op834) | 待验证 | [`jm.tasks.calibrateNarrationPace`](jm.md#fn573) |
| [校准并应用参考语速](#op835) | 待验证 | [`jm.tasks.calibrateNarrationPace`](jm.md#fn573) |
| [按目标时长均衡重排](#op836) | 待验证 | [`jm.tasks.planNarrationTask`](jm.md#fn590) |
| [保存手调分段和时长](#op837) | 待验证 | [`jm.tasks.saveNarrationSegments`](jm.md#fn595) |
| [编辑单段并保留未保存文本](#op838) | 边界 | local |
| [查询完整语速测量历史](#op839) | 边界 | server |

## JM-006

连续口播与镜头提示词

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开或重读拍摄提示词](#op840) | 待验证 | [`jm.tasks.fetchNarrationPrompts`](jm.md#fn582) |
| [保存镜头约束及逐段手改提示词](#op841) | 待验证 | [`jm.tasks.saveNarrationPrompts`](jm.md#fn594) |
| [恢复单段自动提示词](#op842) | 待验证 | [`jm.tasks.saveNarrationPrompts`](jm.md#fn594) |
| [创建首段视频上传会话](#op843) | 待验证 | [`jm.tasks.createFirstSegmentUpload`](jm.md#fn575) |
| [确认首段上传并更新缓存](#op844) | 待验证 | [`jm.tasks.completeFirstSegmentUpload`](jm.md#fn574) |
| [换片后绑定当前首段](#op845) | 待验证 | [`jm.tasks.completeFirstSegmentUpload`](jm.md#fn574) |
| [抽取上传首段尾帧](#op846) | 待验证 | [`jm.tasks.extractNarrationTailFrame`](jm.md#fn578) |
| [换片后重新提取当前尾帧](#op847) | 待验证 | [`jm.tasks.extractNarrationTailFrame`](jm.md#fn578) |
| [获取尾帧预览授权](#op848) | 待验证 | [`jm.tasks.fetchTailFrameReadGrant`](jm.md#fn585) |
| [显示首段授权尾帧预览图](#op849) | 待验证 | [`jm.tasks.fetchTailFrameReadGrant`](jm.md#fn585) |
| [按UTF-16计数校验提示词上限](#op850) | 边界 | local |
| [首段视频按旧授权逐片上传](#op851) | 待验证 | [`jm.uploads.uploadParts`](jm.md#fn613) |
| [首段视频准备直传分片](#op852) | 待验证 | [`jm.uploads.uploadParts`](jm.md#fn613) |
| [首段视频直传到签名地址](#op853) | 待验证 | [`jm.uploads.uploadParts`](jm.md#fn613) |
| [首段视频确认直传分片摘要](#op854) | 待验证 | [`jm.uploads.uploadParts`](jm.md#fn613) |
| [绑定首段视频后回读提示词](#op855) | 待验证 | [`jm.tasks.fetchNarrationPrompts`](jm.md#fn582) |
| [提取尾帧后回读提示词](#op856) | 待验证 | [`jm.tasks.fetchNarrationPrompts`](jm.md#fn582) |

## JM-007

场景带看与路线规划

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [新建口播或带看草稿并校验表单](#op767) | 待验证 | [`jm.tasks.createNarrationTask`](jm.md#fn576) |
| [创建新稿按账号、项目、意图和内容生成幂等键](#op768) | 待验证 | [`jm.tasks.createNarrationTask`](jm.md#fn576) |
| [新建断回执和损坏回执后重试仍用原键](#op769) | 待验证 | [`jm.tasks.createNarrationTask`](jm.md#fn576) |
| [独立前端创建断回执后按原键取回任务](#op771) | 待验证 | [`jm.narration.createNarrationApi.save`](jm.md#fn522) |
| [保存任务文案、校订稿、场景与手工编辑](#op772) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [旧稿按 expectedVersion 更新且剥离创建键](#op773) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [带看切换主题并保存预设机位与服装](#op775) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [同标签页新建草稿交接](#op782) | 边界 | local |
| [查询带看主题与路线选项](#op857) | 待验证 | [`jm.tour.fetchTourCatalog`](jm.md#fn598) |
| [切换主题时重置路线和不适用风格](#op858) | 边界 | local |
| [加载带看路线及历史摘要](#op859) | 待验证 | [`jm.tour.fetchTourDetail`](jm.md#fn599) |
| [保存逐段区域动线和动作](#op860) | 待验证 | [`jm.tour.saveTourPlan`](jm.md#fn602) |
| [保存逐段场地、动线和现场声并重开](#op861) | 待验证 | [`jm.tourActions.saveTourAndReadBack`](jm.md#fn605) |
| [仅优化待生成路线](#op862) | 待验证 | [`jm.tour.optimizeTourPending`](jm.md#fn601) |
| [回读保存或优化后的路线版本](#op863) | 待验证 | [`jm.tour.fetchTourDetail`](jm.md#fn599) |
| [回读历史核对变更与保留分段](#op864) | 待验证 | [`jm.tour.fetchTourHistory`](jm.md#fn600) |
| [展开造型预设列表](#op865) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [加载拍摄预设目录](#op866) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [查询预设详情和可用场景](#op867) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [留存当前选中的预设副本](#op868) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [展示目录预览图](#op869) | 待验证 | [`jm.presets.jmPresetClient.mediaURL`](jm.md#fn532) |
| [联动重置区域、动作和服装](#op870) | 边界 | local |
| [校验路线版本、历史及快照一致性](#op871) | 边界 | local |
| [将预设应用于当前草稿](#op872) | 边界 | local |
| [将场景、机位和服装预设应用到指定带看分段](#op873) | 边界 | local |
| [预览前重读预设详情](#op874) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [保存并核对带看版本与快照](#op875) | 待验证 | [`jm.tourActions.saveTourAndReadBack`](jm.md#fn605) |
| [优化并核对保留的带看分段](#op876) | 待验证 | [`jm.tourActions.optimizeTourAndReadBack`](jm.md#fn604) |

## JM-008

人物、服装与产品参考

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [真人授权与生产模型可用性验证](#op813) | 待验证 | pending |
| [展开造型预设列表](#op865) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [加载拍摄预设目录](#op866) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [查询预设详情和可用场景](#op867) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [留存当前选中的预设副本](#op868) | 待验证 | [`jm.presets.jmPresetClient.run`](jm.md#fn533) |
| [展示目录预览图](#op869) | 待验证 | [`jm.presets.jmPresetClient.mediaURL`](jm.md#fn532) |
| [将预设应用于当前草稿](#op872) | 边界 | local |
| [读取参考资产、版本及变更历史](#op877) | 待验证 | [`jm.references.fetchReferenceState`](jm.md#fn545) |
| [创建人物、产品、服装或场地参考上传](#op878) | 待验证 | [`jm.references.createReferenceUpload`](jm.md#fn541) |
| [并发执行参考上传只申请一次会话](#op879) | 待验证 | [`jm.references.createReferenceUploadAction`](jm.md#fn542) |
| [参考上传动作按代理授权发送文件分片](#op880) | 待验证 | [`jm.references.createReferenceUploadAction`](jm.md#fn542) |
| [参考上传动作申请分片直传签名](#op881) | 待验证 | [`jm.references.createReferenceUploadAction`](jm.md#fn542) |
| [参考上传动作向签名地址直传原始分片](#op882) | 待验证 | [`jm.references.createReferenceUploadAction`](jm.md#fn542) |
| [参考上传动作确认直传分片回执](#op883) | 待验证 | [`jm.references.createReferenceUploadAction`](jm.md#fn542) |
| [提交参考素材摘要与裁切裁短参数](#op884) | 待验证 | [`jm.references.completeReferenceUpload`](jm.md#fn539) |
| [参考上传只确认一次并绑定当前版本](#op885) | 待验证 | [`jm.references.createReferenceUploadAction`](jm.md#fn542) |
| [通过已有资产版本绑定参考](#op886) | 待验证 | [`jm.references.attachReference`](jm.md#fn538) |
| [移除指定角色参考](#op887) | 待验证 | [`jm.references.removeReference`](jm.md#fn548) |
| [重新确认受影响分段](#op888) | 待验证 | [`jm.references.reconfirmReferences`](jm.md#fn547) |
| [申请参考素材预览](#op889) | 待验证 | [`jm.references.fetchReferenceReadGrant`](jm.md#fn544) |
| [展示裁切后的参考图片](#op890) | 待验证 | [`jm.references.fetchReferenceReadGrant`](jm.md#fn544) |
| [播放裁短后的参考视频](#op891) | 待验证 | [`jm.references.fetchReferenceReadGrant`](jm.md#fn544) |
| [从首段提取服装](#op892) | 待验证 | [`jm.references.extractWardrobe`](jm.md#fn543) |
| [申请提取服装预览](#op893) | 待验证 | [`jm.references.fetchWardrobeReadGrant`](jm.md#fn546) |
| [展示首段提取上衣预览图](#op894) | 待验证 | [`jm.references.fetchWardrobeReadGrant`](jm.md#fn546) |
| [复制带看任务并按段换装](#op895) | 待验证 | [`jm.references.copyAppearance`](jm.md#fn540) |
| [检查人物裁切区域与裁短区间](#op896) | 边界 | local |
| [参考文件按旧授权逐片上传](#op897) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [参考文件准备直传分片](#op898) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [参考文件直传到签名地址](#op899) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [参考文件确认直传分片摘要](#op900) | 待验证 | [`shared.upload.sendUploadPart`](shared.md#fn784) |
| [参考变更后回读任务](#op901) | 待验证 | [`jm.tasks.fetchNarrationTask`](jm.md#fn583) |

## JM-009

API 费用估算与预算上限

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [口播修订后重开核对模型参数及人民币预算](#op774) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [旧稿重开区分人民币原文与历史预算](#op781) | 边界 | local |
| [获取逐段报价、可用余额和对账记录](#op902) | 待验证 | [`jm.tasks.fetchNarrationBudget`](jm.md#fn579) |
| [从预算面板修改任务预算上限](#op903) | 待验证 | [`jm.tasks.updateNarrationBudgetCap`](jm.md#fn596) |
| [预留和释放后调整人民币预算并核对分段准入](#op904) | 待验证 | [`jm.tasks.updateNarrationBudgetCap`](jm.md#fn596) |
| [调整积分上限并核对独立的人民币预算](#op905) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [预留指定分段预算](#op906) | 待验证 | [`jm.tasks.reserveNarrationSegmentBudget`](jm.md#fn593) |
| [释放指定预留请求](#op907) | 待验证 | [`jm.tasks.releaseNarrationSegmentBudget`](jm.md#fn591) |
| [校验人民币余额、分段准入及未知报价](#op908) | 边界 | local |
| [在提交前检查模型分辨率](#op909) | 边界 | local |
| [跨入口编辑冲突时禁用旧报价](#op910) | 边界 | local |
| [标记预算请求待核账](#op911) | 边界 | server |
| [结算预算请求](#op912) | 边界 | server |
| [冲正预算请求](#op913) | 边界 | server |
| [按已核对的任务版本与报价派单](#op925) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |
| [独立页面并发提交同段报价只发一次](#op926) | 待验证 | [`jm.narration.createNarrationApi.submit`](jm.md#fn525) |
| [拒绝过期报价，选择目标分段当前报价](#op927) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |

## JM-010

生成前检查与分段提交

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [真人授权与生产模型可用性验证](#op813) | 待验证 | pending |
| [校验人民币余额、分段准入及未知报价](#op908) | 边界 | local |
| [在提交前检查模型分辨率](#op909) | 边界 | local |
| [跨入口编辑冲突时禁用旧报价](#op910) | 边界 | local |
| [生成前核验任务、授权与参数](#op914) | 待验证 | [`jm.tasks.generateNarrationTask`](jm.md#fn586) |
| [口播和带看整单预检拦截不支持的分辨率](#op915) | 待验证 | [`jm.tasks.generateNarrationTask`](jm.md#fn586) |
| [加载任务生成状态与供应商单号](#op916) | 待验证 | [`jm.generation.fetchJmGeneration`](jm.md#fn486) |
| [按段提交新生成请求](#op917) | 待验证 | [`jm.generation.submitJmGeneration`](jm.md#fn498) |
| [替换已生成分段并保留旧版](#op918) | 待验证 | [`jm.generation.replaceJmGeneration`](jm.md#fn496) |
| [口播重开后仅提交一次首段](#op919) | 待验证 | [`jm.generation.submitJmGeneration`](jm.md#fn498) |
| [用同一幂等键重试丢回执的提交](#op920) | 待验证 | [`jm.submissions.submitNarrationGeneration`](jm.md#fn570) |
| [替换回执断线后按原范围复用幂等键](#op921) | 待验证 | [`jm.submissions.submitNarrationGeneration`](jm.md#fn570) |
| [从生成结果申请预览指定版本](#op922) | 待验证 | [`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) |
| [从生成结果读取授权成片视频](#op923) | 待验证 | [`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) |
| [生成状态变化后回读任务](#op924) | 待验证 | [`jm.tasks.fetchNarrationTask`](jm.md#fn583) |
| [按已核对的任务版本与报价派单](#op925) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |
| [独立页面并发提交同段报价只发一次](#op926) | 待验证 | [`jm.narration.createNarrationApi.submit`](jm.md#fn525) |
| [拒绝过期报价，选择目标分段当前报价](#op927) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |
| [版本变化后核对断线原单及生成产物](#op929) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |
| [旧版未绑定账号的提交键仅供查单](#op930) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |

## JM-011

中断恢复与停止

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [加载任务生成状态与供应商单号](#op916) | 待验证 | [`jm.generation.fetchJmGeneration`](jm.md#fn486) |
| [用同一幂等键重试丢回执的提交](#op920) | 待验证 | [`jm.submissions.submitNarrationGeneration`](jm.md#fn570) |
| [替换回执断线后按原范围复用幂等键](#op921) | 待验证 | [`jm.submissions.submitNarrationGeneration`](jm.md#fn570) |
| [轮询重开任务的生成进度](#op928) | 待验证 | [`jm.generation.fetchJmGeneration`](jm.md#fn486) |
| [版本变化后核对断线原单及生成产物](#op929) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |
| [旧版未绑定账号的提交键仅供查单](#op930) | 待验证 | [`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) |
| [按原授权刷新供应商在途任务](#op931) | 待验证 | [`jm.generation.refreshJmGeneration`](jm.md#fn494) |
| [停止后续分段派发](#op932) | 待验证 | [`jm.generation.stopJmGeneration`](jm.md#fn497) |
| [为完成段申请下载授权](#op933) | 待验证 | [`jm.review.issueSegmentTransferGrant`](jm.md#fn552) |
| [下载已授权片段并生成版本文件名](#op934) | 待验证 | [`jm.downloads.downloadSegmentArchive`](jm.md#fn470) |
| [展示原单号、进度与参考版本](#op935) | 边界 | local |

## JM-012

单段重做

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [换片后绑定当前首段](#op845) | 待验证 | [`jm.tasks.completeFirstSegmentUpload`](jm.md#fn574) |
| [替换已生成分段并保留旧版](#op918) | 待验证 | [`jm.generation.replaceJmGeneration`](jm.md#fn496) |
| [替换回执断线后按原范围复用幂等键](#op921) | 待验证 | [`jm.submissions.submitNarrationGeneration`](jm.md#fn570) |
| [获取单段重做影响与新增费用](#op936) | 待验证 | [`jm.generation.fetchJmRemakePreview`](jm.md#fn487) |
| [用预览签名确认重做](#op937) | 待验证 | [`jm.generation.remakeJmGeneration`](jm.md#fn495) |
| [取消重做预览](#op938) | 边界 | local |
| [对比重做费用及成片版本](#op939) | 边界 | local |
| [确认重做并管理幂等键](#op940) | 待验证 | [`jm.submissions.remakeNarrationGeneration`](jm.md#fn569) |

## JM-013

语音与片段复核

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [为完成段申请下载授权](#op933) | 待验证 | [`jm.review.issueSegmentTransferGrant`](jm.md#fn552) |
| [下载已授权片段并生成版本文件名](#op934) | 待验证 | [`jm.downloads.downloadSegmentArchive`](jm.md#fn470) |
| [查询片段复核所需语音转写能力](#op941) | 待验证 | [`jm.models.fetchSpeechModels`](jm.md#fn510) |
| [查询片段复核所需语音分析能力](#op942) | 待验证 | [`jm.models.fetchSpeechModels`](jm.md#fn510) |
| [读取复核状态、确认及版本历史](#op943) | 待验证 | [`jm.review.fetchSegmentReviews`](jm.md#fn550) |
| [按复核策略决定是否请求语音分析能力](#op944) | 待验证 | [`jm.review.fetchSegmentReviews`](jm.md#fn550) |
| [创建手动换片上传会话](#op945) | 待验证 | [`jm.review.uploadSegmentClip`](jm.md#fn556) |
| [换片旧分片授权被拒后续签](#op946) | 待验证 | [`jm.review.uploadSegmentClip`](jm.md#fn556) |
| [完成换片并重置该段复核](#op947) | 待验证 | [`jm.review.uploadSegmentClip`](jm.md#fn556) |
| [发起台词、音高及静音复核](#op948) | 待验证 | [`jm.review.startSegmentReview`](jm.md#fn555) |
| [文件转写与双路复核挂起后按原绑定查回](#op949) | 待验证 | [`jm.review.startSegmentReview`](jm.md#fn555) |
| [人工确认指定片段版本](#op950) | 待验证 | [`jm.review.confirmSegmentVersion`](jm.md#fn549) |
| [恢复片段历史版本](#op951) | 待验证 | [`jm.review.restoreSegmentVersion`](jm.md#fn553) |
| [申请试听指定片段版本](#op952) | 待验证 | [`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) |
| [试听当前复核片段](#op953) | 待验证 | [`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) |
| [播放区请求当前片段预览](#op954) | 待验证 | [`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) |
| [分镜播放器读取当前片段授权视频](#op955) | 待验证 | [`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) |
| [展示人工复核历史](#op956) | 边界 | local |
| [单独执行片段复核门禁](#op957) | 边界 | server |
| [验证真实成片与逐段复核的漏词差异](#op958) | 待验证 | pending |
| [手动换片按旧授权逐片上传](#op959) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [手动换片准备直传分片](#op960) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [手动换片直传到签名地址](#op961) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [手动换片确认直传分片摘要](#op962) | 待验证 | [`jm.parts.uploadJmParts`](jm.md#fn530) |
| [复核或换片后回读任务版本](#op963) | 待验证 | [`jm.tasks.fetchNarrationTask`](jm.md#fn583) |

## JM-014

视频合成与保存

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [验证真实成片与逐段复核的漏词差异](#op958) | 待验证 | pending |
| [获取合成状态、阻断原因和历史成片](#op964) | 待验证 | [`jm.finals.fetchFinalCompositions`](jm.md#fn474) |
| [提交按序合成或重新合成](#op965) | 待验证 | [`jm.finals.composeFinalVersion`](jm.md#fn473) |
| [申请指定成片预览](#op966) | 待验证 | [`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) |
| [播放授权合成成片](#op967) | 待验证 | [`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) |
| [成片预览撤权后关闭播放器，重新申请授权](#op968) | 待验证 | [`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) |
| [独立入口申请指定成片预览](#op969) | 待验证 | [`jm.narration.createNarrationApi.readGrant`](jm.md#fn521) |
| [申请指定成片下载](#op970) | 待验证 | [`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) |
| [独立入口申请指定成片下载](#op971) | 待验证 | [`jm.narration.createNarrationApi.readGrant`](jm.md#fn521) |
| [下载成片文件](#op972) | 待验证 | [`jm.downloads.downloadFinalComposition`](jm.md#fn469) |
| [口播换片复核后下载合成结果](#op973) | 待验证 | [`jm.downloads.downloadFinalComposition`](jm.md#fn469) |
| [浏览器下载成片并核对原文件名和摘要](#op974) | 待验证 | [`jm.downloads.downloadFinalComposition`](jm.md#fn469) |
| [按日期自动归档至本机指定目录](#op975) | 边界 | gap |

## JM-015

模板复用与剪辑草稿

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [打开任务取得正式版本](#op765) | 待验证 | [`jm.tasks.fetchNarrationTask`](jm.md#fn583) |
| [保存任务文案、校订稿、场景与手工编辑](#op772) | 待验证 | [`jm.tasks.updateNarrationTask`](jm.md#fn597) |
| [套用人物与音色模板](#op776) | 待验证 | [`jm.tasks.applyNarrationLibrary`](jm.md#fn572) |
| [旧稿重开区分人民币原文与历史预算](#op781) | 边界 | local |
| [复制带看任务并按段换装](#op895) | 待验证 | [`jm.references.copyAppearance`](jm.md#fn540) |
| [打开任务读取服务器草稿](#op976) | 待验证 | [`jm.rounds.fetchNarrationDraft`](jm.md#fn557) |
| [排队备份本轮未保存编辑](#op977) | 待验证 | [`jm.rounds.saveNarrationDraft`](jm.md#fn564) |
| [正式保存后清除服务器草稿](#op978) | 待验证 | [`jm.rounds.saveNarrationDraft`](jm.md#fn564) |
| [在原任务归档当前轮并重制](#op979) | 待验证 | [`jm.rounds.restartNarrationTask`](jm.md#fn562) |
| [查看历史轮次与预算摘要](#op980) | 待验证 | [`jm.rounds.fetchNarrationRounds`](jm.md#fn561) |
| [获取指定轮次生成记录](#op981) | 待验证 | [`jm.rounds.fetchNarrationRoundRecord`](jm.md#fn560) |
| [申请历史完整视频授权](#op982) | 待验证 | [`jm.rounds.fetchNarrationRoundReadGrant`](jm.md#fn559) |
| [申请历史分段授权](#op983) | 待验证 | [`jm.rounds.fetchNarrationRoundReadGrant`](jm.md#fn559) |
| [下载已授权的历史媒体](#op984) | 待验证 | [`jm.downloads.prepareRoundMediaDownload`](jm.md#fn471) |
| [获取并校验当前任务剪辑稿](#op985) | 待验证 | [`jm.narration.createNarrationApi.editScript`](jm.md#fn515) |
| [将当前任务另存为素材模板](#op986) | 待验证 | [`jm.rounds.saveNarrationAsTemplate`](jm.md#fn563) |
| [修订稿重开后另存模板并保留人物与音色摘要](#op987) | 待验证 | [`jm.rounds.saveNarrationAsTemplate`](jm.md#fn563) |
| [按任务和轮次备份本地编辑](#op988) | 边界 | local |
| [恢复或放弃冲突草稿](#op989) | 边界 | local |
| [导出本轮记录为JSON文件](#op990) | 边界 | local |
| [读取版本化剪辑稿](#op991) | 待验证 | [`jm.rounds.fetchNarrationEditScript`](jm.md#fn558) |

## JM-016

任务回收站

| 操作 | 状态 | 客户端或边界 |
|---|---|---|
| [读取回收站任务摘要](#op992) | 待验证 | [`jm.recycle.fetchNarrationTaskTrash`](jm.md#fn535) |
| [软删除活动任务](#op993) | 待验证 | [`jm.recycle.deleteNarrationTask`](jm.md#fn534) |
| [恢复已删除任务](#op994) | 待验证 | [`jm.recycle.restoreNarrationTask`](jm.md#fn537) |
| [确认永久清理回收站任务](#op995) | 待验证 | [`jm.recycle.purgeNarrationTask`](jm.md#fn536) |
| [永久清理前二次确认](#op996) | 边界 | local |
| [核对引用中的媒体持有关系](#op997) | 边界 | server |
| [回收站变更后刷新列表](#op998) | 待验证 | [`jm.recycle.fetchNarrationTaskTrash`](jm.md#fn535) |

## 操作明细

### op760

**入口首次加载视频模型** · JM-001 / JM-003 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.load`](jm.md#fn519) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/models` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listModels](routes.md#r65) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/jm-001-narration.spec.mts) · [旧表 759 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L760)

并行加载三项资源

### op761

**入口首次加载人物音色库** · JM-001 / JM-002 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.load`](jm.md#fn519) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listLibraries](routes.md#r62) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 760 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L761)

### op762

**首次列出项目任务** · JM-001 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.load`](jm.md#fn519) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTasks](routes.md#r134) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/jm-001-narration.spec.mts) · [旧表 761 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L762)

### op763

**保存或恢复后刷新任务列表** · JM-001 · 待验证 · api

[`jm.tasks.fetchNarrationTasks`](jm.md#fn584) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTasks](routes.md#r134) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/jm-001-narration.spec.mts) · [旧表 762 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L763)

### op764

**独立入口重绑后读取新项目列表** · JM-001 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.list`](jm.md#fn518) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTasks](routes.md#r134) · 成功 DTO 已绑定 · 示例读回通过

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-session.spec.mts) · [旧表 763 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L764) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L121)

旧实例读写均拒绝，新实例可重新取列表

### op765

**打开任务取得正式版本** · JM-001 / JM-015 · 待验证 · api

[`jm.tasks.fetchNarrationTask`](jm.md#fn583) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-draft-task-ops.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 764 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L765)

### op766

**独立页面套用前后回读任务版本与素材** · JM-001 / JM-002 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.task`](jm.md#fn526) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-jm-apply-http.spec.mts) · [旧表 765 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L766)

task(id) 与 React 打开同一版本，冲突后回读胜方素材

### op767

**新建口播或带看草稿并校验表单** · JM-001 / JM-007 · 待验证 · api

[`jm.tasks.createNarrationTask`](jm.md#fn576) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createTask](routes.md#r448) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/jm-001-narration.spec.mts) · [旧表 766 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L767)

save-narration 准备新建表单。带看与口播均从编辑器保存入口进入创建动作。另见 apps/web/test/business-jm-create-http.spec.mts 的实页联验，编辑器分别新建口播、带看稿并回读版本、默认素材库、持有次数和列表项

### op768

**创建新稿按账号、项目、意图和内容生成幂等键** · JM-001 / JM-007 · 待验证 · api

[`jm.tasks.createNarrationTask`](jm.md#fn576) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createTask](routes.md#r448) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/business-narration-create.spec.mts) · [旧表 767 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L768) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L122)

新建任务才带 idempotencyKey。同稿并发只提交一次，明文意图、设置、着装、另建及同名异稿按内容区分，键不含正文或账号原文。另见 apps/web/test/business-jm-create-http.spec.mts 的实页联验，编辑器与独立 HTML 实际生成幂等键，断回执重放请求体一致，另建更换键

### op769

**新建断回执和损坏回执后重试仍用原键** · JM-001 / JM-007 · 待验证 · api

[`jm.tasks.createNarrationTask`](jm.md#fn576) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createTask](routes.md#r448) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/business-narration-create.spec.mts) · [旧表 768 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L769) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L123)

同一意图断回执或 201 损坏回执后重开，编辑器以原键取回已创建的最新任务和版本。撤权、切号或识别到其他空间和项目时拒绝，不复用他号或他项目结果。另见 apps/web/test/business-jm-create-http.spec.mts 的实页联验，编辑器与独立 HTML 断回执重载后按原键重放同一请求体和回执，仅新增一次持有，后续 PUT 不带创建键，同键异文或删除后 409，迟回执跨号不补投

### op770

**并发新建只提交一次，结束后允许再次新建** · JM-001 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.save`](jm.md#fn522) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createTask](routes.md#r448) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-session.spec.mts) · [旧表 769 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L770) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L124)

save(null, form, models) 在同一实例合并在途意图。另见 apps/web/test/business-jm-create-http.spec.mts 的实页联验，独立 HTML 双页签同键并发两请求仅落同一任务，结束后另建更换键且只新增对应持有

### op771

**独立前端创建断回执后按原键取回任务** · JM-001 / JM-007 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.save`](jm.md#fn522) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createTask](routes.md#r448) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-narration-create.spec.mts) · [旧表 770 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L771) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L125)

createNarrationApi.save(null,…) 走同一意图键。HTML 入口切号、原键 409 后不换单，任务读取与后续更新不发生第二次新建。另见 apps/web/test/business-jm-create-http.spec.mts 的实页联验，独立 HTML 断回执重载后按原键取回同一任务和版本，切号后原调用不补投

### op772

**保存任务文案、校订稿、场景与手工编辑** · JM-001 / JM-004 / JM-007 / JM-015 · 待验证 · api

[`jm.tasks.updateNarrationTask`](jm.md#fn597) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.updateTask](routes.md#r605) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 771 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L772)

prepareNarrationSave 合并手改分段与提示词，按 expectedVersion 保存。带看与口播参数另列

### op773

**旧稿按 expectedVersion 更新且剥离创建键** · JM-001 / JM-007 · 待验证 · api

[`jm.tasks.updateNarrationTask`](jm.md#fn597) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.updateTask](routes.md#r605) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/business-narration-create.spec.mts) · [旧表 772 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L773) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L126)

旧创建不携带幂等键；已有草稿更新带 expectedVersion，客户端即使收到透传 idempotencyKey 也剥离，与新建断回执重试分开

### op774

**口播修订后重开核对模型参数及人民币预算** · JM-001 / JM-003 / JM-009 · 待验证 · api

[`jm.tasks.updateNarrationTask`](jm.md#fn597) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.updateTask](routes.md#r605) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/business-fields-jm-editor.spec.mts) · [旧表 773 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L774) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L127)

从 v2 到 v3 仅一次 PUT，人物和音色保持原版

### op775

**带看切换主题并保存预设机位与服装** · JM-007 · 待验证 · api

[`jm.tasks.updateNarrationTask`](jm.md#fn597) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.updateTask](routes.md#r605) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/qa-jm-tour-options.spec.mts) · [旧表 774 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L775)

重开核对风格、服装、路线及原人物音色

### op776

**套用人物与音色模板** · JM-001 / JM-002 / JM-005 / JM-015 · 待验证 · api

[`jm.tasks.applyNarrationLibrary`](jm.md#fn572) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/apply-library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.applyLibrary](routes.md#r449) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-005-parity.spec.mts) · [旧表 775 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L776)

套用并测量时先提交当前任务版本，成功后用新版本测量

### op777

**编辑器套用旧版本返回冲突并保留未保存选择** · JM-001 / JM-002 · 待验证 · api

[`jm.tasks.applyNarrationLibrary`](jm.md#fn572) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/apply-library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.applyLibrary](routes.md#r449) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/business-jm-apply-http.spec.mts) · [旧表 776 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L777)

提交 libraryId 与 expectedVersion，409 后不覆盖胜方人物和音色

### op778

**套用冲突停止后续语速测量** · JM-002 / JM-005 · 待验证 · api

[`jm.tasks.applyNarrationLibrary`](jm.md#fn572) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/apply-library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.applyLibrary](routes.md#r449) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/business-material.spec.mts) · [旧表 777 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L778) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L128)

保留原任务和未保存选择，不降级重试

### op779

**独立页面按任务版本套用素材模板** · JM-001 / JM-002 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.apply`](jm.md#fn512) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/apply-library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.applyLibrary](routes.md#r449) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-jm-apply-http.spec.mts) · [旧表 778 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L779)

apply(task, libraryId) 发送 task.version，核对 409、越权及持有次数

### op780

**校验表单和金额精度** · JM-001 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/jm-001-narration-form.test.mts) · [旧表 779 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L780)

prepareNarrationSave在构造请求前校验

### op781

**旧稿重开区分人民币原文与历史预算** · JM-001 / JM-009 / JM-015 · 边界 · local

[入口](../../apps/web/lib/narration-draft-parse.ts) · [用例](../../apps/web/test/jm-015-draft-model.test.mts) · [旧表 780 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L781)

优先读取 budgetCny，缺失时留空并禁止保存，不从旧 budget 猜测币种

### op782

**同标签页新建草稿交接** · JM-001 / JM-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/draft-navigation.ts) · [用例](../../apps/web/test/ui-jm-entry-draft.spec.mts) · [旧表 781 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L782)

会话存储按项目和账号隔离

### op783

**变更后重读素材库** · JM-002 · 待验证 · api

[`jm.tasks.fetchNarrationLibraries`](jm.md#fn580) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listLibraries](routes.md#r62) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 782 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L783)

### op784

**读取已删除素材** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.trash`](jm.md#fn506) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/trash` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTrash](routes.md#r64) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 783 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L784) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L129)

### op785

**新建命名素材并声明项目和外传授权** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.create`](jm.md#fn500) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createLibrary](routes.md#r324) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 784 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L785)

### op786

**修改素材名称** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.rename`](jm.md#fn503) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/rename` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.renameLibrary](routes.md#r327) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 785 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L786)

### op787

**设为默认素材** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.setDefault`](jm.md#fn505) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/default` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.setDefaultLibrary](routes.md#r332) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 786 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L787)

### op788

**取消默认素材** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.setDefault`](jm.md#fn505) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/default` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.setDefaultLibrary](routes.md#r332) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 787 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L788) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L130)

请求体libraryId为空

### op789

**将素材移入回收站** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.remove`](jm.md#fn502) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.deleteLibrary](routes.md#r325) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 788 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L789)

### op790

**恢复回收站素材** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.restore`](jm.md#fn504) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/restore` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.restoreLibrary](routes.md#r328) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 789 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L790)

### op791

**素材库申请人物或音色预览** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.preview`](jm.md#fn501) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/media/{role}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.issueLibraryReadGrant](routes.md#r326) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 790 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L791)

### op792

**素材库读取人物授权视频** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.preview`](jm.md#fn501) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) L284 · [用例](../../apps/web/test/business-fields-jm-player.spec.mts) · [旧表 791 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L792)

[原生消费 · 静态 L284](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx#L284)

人物预览由同页签发；播放器采用本次授权地址并解码合成视频，签发请求只提交一次且零派单

### op793

**素材库读取音色授权音频** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.preview`](jm.md#fn501) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) L285 · [用例](../../apps/web/test/business-fields-jm-player.spec.mts) · [旧表 792 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L793)

[原生消费 · 静态 L285](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx#L285)

音色预览由同页签发；音频播放器采用本次授权地址并解码合成 WAV，签发请求只提交一次且零派单

### op794

**分镜申请任务人物或音色副本预览** · JM-002 · 待验证 · api

[`jm.library.previewTaskMedia`](jm.md#fn508) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/media/{role}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.issueTaskReadGrant](routes.md#r473) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx) · [用例](../../apps/web/test/business-jm-task-preview.spec.mts) · [旧表 793 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L794) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L131)

按任务副本签发，不读取同名素材库，不申请传输授权

### op795

**分镜播放器读取人物参考授权视频** · JM-002 · 待验证 · api

[`jm.library.previewTaskMedia`](jm.md#fn508) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx) L221 · [用例](../../apps/web/test/business-fields-jm-player.spec.mts) · [旧表 794 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L795)

[原生消费 · 静态 L221](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx#L221)

与签发共用 StudioFilm.tsx:221；人物参考播放器解码时长为 3 秒，切换当前段后清屏

### op796

**分镜播放器读取音色参考授权音频** · JM-002 · 待验证 · api

[`jm.library.previewTaskMedia`](jm.md#fn508) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx) L219 · [用例](../../apps/web/test/business-jm-task-preview.spec.mts) · [旧表 795 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L796)

[原生消费 · 静态 L219](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx#L219)

任务音色只消费签发的预览地址，原副本 2 秒，同名替换 4 秒，拒绝时无音频

### op797

**新建人物或音色上传会话** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.upload`](jm.md#fn507) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createUpload](routes.md#r329) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 796 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L797)

### op798

**旧素材分片授权续签** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.upload`](jm.md#fn507) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/uploads/{uploadId}/grant` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.renewUploadGrant](routes.md#r331) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 797 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L798) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L132)

覆盖续签错会话时不重传、不登记

### op799

**登记素材并核对角色、库及摘要** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.upload`](jm.md#fn507) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.completeUpload](routes.md#r330) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 798 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L799)

### op800

**查询单条素材详情** · JM-002 · 边界 · server

[历史分类 · 已有等价实现](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-http.test.mts) · [旧表 799 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L800)

GET /v1/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/{libraryId}。服务端核对单条素材及跨空间拒绝，页面从列表选取

### op801

**预览挂载前回读任务快照** · JM-002 · 待验证 · api

[`jm.library.previewTaskMedia`](jm.md#fn508) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx) · [用例](../../apps/web/test/business-jm-task-preview.spec.mts) · [旧表 800 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L801) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L133)

回读任务版本、角色、来源和摘要。仅 preview，禁止 transfer。

### op802

**素材库文件按旧授权逐片上传** · JM-002 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 801 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L802)

旧通道追加partNumber参数，拒绝后仅允许同一会话续签

### op803

**素材库文件准备直传分片** · JM-002 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 802 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L803)

合成直传回执验证原始字节及摘要不符时不登记、不回退

### op804

**素材库文件直传到签名地址** · JM-002 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 803 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L804)

合成直传回执验证原始字节及摘要不符时不登记、不回退

### op805

**素材库文件确认直传分片摘要** · JM-002 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 804 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L805)

合成直传回执验证原始字节及摘要不符时不登记、不回退

### op806

**素材变更后重读回收站** · JM-002 · 待验证 · api

[`jm.library.libraryApi`](jm.md#fn499) → [`jm.library.libraryApi.trash`](jm.md#fn506) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/library/trash` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTrash](routes.md#r64) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/LibraryManager.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 805 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L806)

与当前素材列表并行刷新

### op807

**重新取得可用模型与预算** · JM-003 · 待验证 · api

[`jm.tasks.fetchNarrationModels`](jm.md#fn581) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/jm/models` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listModels](routes.md#r65) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/jm-001-narration.spec.mts) · [旧表 806 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L807)

撤权与恢复后刷新模型，核对可用状态及生成前检查

### op808

**工作台会话核对账号并监听失权** · JM-003 · 待验证 · api

[`jm.narration.openNarrationSession`](jm.md#fn527) → [`jm.narration.openNarrationSession.check`](jm.md#fn528) · `GET /api/workbench` · [BFF](../../apps/web/app/api/workbench/route.ts)

[IdentityController.workbench](routes.md#r20) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioWorkspace.tsx) · [用例](../../apps/web/test/qa-jm-preset-scope.spec.mts) · [旧表 807 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L808)

写入前后及快照读取共用账号复核

### op809

**独立宿主在项目被拒后释放会话** · JM-001 / JM-003 · 边界 · local

[入口](../../apps/web/lib/business-api/host.ts) · [用例](../../apps/web/test/business-host.spec.mts) · [旧表 808 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L809)

jm.narration.openNarrationSession.release 项目返回 403 后清空页面并恢复原 fetch

### op810

**释放或重绑项目后拒绝旧实例读写** · JM-001 / JM-003 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioWorkspace.tsx) · [用例](../../apps/web/test/business-session.spec.mts) · [旧表 809 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L810)

jm.narration.openNarrationSession.release 仅解除本地绑定，旧回执不得交付，旧实例不得借用后续会话

### op811

**预设访问遭拒后复核当前项目** · JM-003 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTasks](routes.md#r134) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/qa-jm-preset-scope.spec.mts) · [旧表 810 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L811)

回调内verify，项目复核后检查账号

### op812

**项目服务端核对平台身份** · JM-003 · 边界 · server

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/NarrationWorkspace.tsx) · [用例](../../apps/web/test/business-jm-server-identity.spec.mts) · [旧表 811 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L812)

GET /v1/workbench。服务端持 Cookie 核对账号，只传指纹。拒绝、异常和空白编号仅呈现重试入口，浏览器不另发身份请求。

### op813

**真人授权与生产模型可用性验证** · JM-003 / JM-008 / JM-010 · 待验证 · pending

[历史分类 · 待真实联调](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · — · [旧表 812 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L813)

待真实验收：尚未核对真人授权和生产模型可用性，合成账号与模拟模型仅用于开发测试

### op814

**预设加载和预览完成时核对项目** · JM-003 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTasks](routes.md#r134) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/qa-jm-preset-scope.spec.mts) · [旧表 813 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L814)

目录交付和预览解码后调用verify

### op815

**转写完成后回读任务并回填文案** · JM-004 · 待验证 · api

[`jm.tasks.fetchNarrationTask`](jm.md#fn583) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 814 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L815)

### op816

**查询转写模型** · JM-004 · 待验证 · api

[`jm.models.fetchSpeechModels`](jm.md#fn510) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/models/capabilities?purpose=speech.transcribe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-speech-transcription-model.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 815 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L816)

### op817

**续传前确认当前登录身份** · JM-004 · 待验证 · api

[`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) · `GET /api/auth/get-session` · [BFF](../../apps/web/app/api/auth/[...path]/route.ts)

[IdentityController.getSession](routes.md#r7) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 816 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L817)

### op818

**创建对标音视频上传会话** · JM-004 · 待验证 · api

[`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/benchmark/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createBenchmarkUpload](routes.md#r451) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 817 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L818)

### op819

**对标文件续传补片或续签** · JM-004 · 待验证 · api

[`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/benchmark/uploads/{uploadId}/grant` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.renewBenchmarkUpload](routes.md#r453) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 818 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L819)

### op820

**登记对标文件并清理续传记录** · JM-004 · 待验证 · api

[`jm.transcription.uploadBenchmarkFile`](jm.md#fn612) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/benchmark/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.completeBenchmarkUpload](routes.md#r452) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 819 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L820)

### op821

**打开任务读取转写原文与备份** · JM-004 · 待验证 · api

[`jm.transcription.fetchTranscriptionState`](jm.md#fn608) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/transcription` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTranscription](routes.md#r151) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-state.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 820 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L821)

### op822

**跟踪识别进度** · JM-004 · 待验证 · api

[`jm.transcription.fetchTranscriptionState`](jm.md#fn608) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/transcription` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTranscription](routes.md#r151) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-state.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 821 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L822)

### op823

**配置热词并提交转写或重新识别** · JM-004 · 待验证 · api

[`jm.transcription.startTranscription`](jm.md#fn610) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/transcribe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.transcribeTask](routes.md#r498) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-run.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 822 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L823)

### op824

**仅预览标点调整** · JM-004 · 待验证 · api

[`jm.transcription.fetchPunctuationPreview`](jm.md#fn607) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/transcription/punctuation-preview` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.previewPunctuation](routes.md#r499) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-punctuation-preview.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 823 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L824)

### op825

**申请按时间区间回听对标原声** · JM-004 · 待验证 · api

[`jm.transcription.issuePreviewReadGrant`](jm.md#fn609) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/benchmark/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.issueBenchmarkReadGrant](routes.md#r450) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-state.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 824 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L825)

### op826

**授权视频按转写区间回听** · JM-004 · 待验证 · api

[`jm.transcription.issuePreviewReadGrant`](jm.md#fn609) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/TranscriptionReview.tsx) L32 · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 825 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L826)

[原生消费 · 静态 L32](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/TranscriptionReview.tsx#L32)

播放器探针核对两段起点与暂停次数，未断言解码内容

### op827

**按识别时间区间定位原声** · JM-004 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/TranscriptionSegments.tsx) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 826 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L827)

已授权媒体由播放器定位

### op828

**逐次展示低置信度词及校订建议** · JM-004 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/TranscriptionReview.tsx) · [用例](../../apps/web/test/qa-jm-word-review.spec.mts) · [旧表 827 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L828)

沿用识别结果，无独立写请求

### op829

**单独读取对标文件** · JM-004 · 边界 · server

[历史分类 · 已有等价实现](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-transcription-http.test.mts) · [旧表 828 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L829)

GET /v1/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/benchmark。服务端验证空值与替换后回读，浏览器通过转写状态展示

### op830

**对标文件按旧授权逐片上传** · JM-004 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 829 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L830)

旧授权 PUT 被拒后仅续签一次，换会话时不再上传

### op831

**对标文件准备直传分片** · JM-004 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 830 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L831)

对标直传在第二片准备中断，刷新后仅补缺片

### op832

**对标文件直传到签名地址** · JM-004 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 831 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L832)

按准备返回的签名地址 PUT 原字节，存储替身核对已上传分片

### op833

**对标文件确认直传分片摘要** · JM-004 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-transcription-upload.ts) · [用例](../../apps/web/test/jm-004-transcription.spec.mts) · [旧表 832 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L833)

合成平台返回分片编号、字节数和摘要，完成后核对续传结果，未独立断言确认次数

### op834

**套用音色后只测语速** · JM-005 · 待验证 · api

[`jm.tasks.calibrateNarrationPace`](jm.md#fn573) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/pace-measurements` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.measurePace](routes.md#r474) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-005-parity.spec.mts) · [旧表 833 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L834)

### op835

**校准并应用参考语速** · JM-005 · 待验证 · api

[`jm.tasks.calibrateNarrationPace`](jm.md#fn573) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/calibrate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.calibratePace](routes.md#r459) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-segmentation.ts) · [用例](../../apps/web/test/jm-005-narration.spec.mts) · [旧表 834 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L835)

### op836

**按目标时长均衡重排** · JM-005 · 待验证 · api

[`jm.tasks.planNarrationTask`](jm.md#fn590) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/plan` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.planTask](routes.md#r475) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-segmentation.ts) · [用例](../../apps/web/test/jm-005-narration.spec.mts) · [旧表 835 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L836)

### op837

**保存手调分段和时长** · JM-005 · 待验证 · api

[`jm.tasks.saveNarrationSegments`](jm.md#fn595) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.saveSegments](routes.md#r608) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-segmentation.ts) · [用例](../../apps/web/test/jm-005-narration.spec.mts) · [旧表 836 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L837)

### op838

**编辑单段并保留未保存文本** · JM-005 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/NarrationSegmentsEditor.tsx) · [用例](../../apps/web/test/jm-005-narration.spec.mts) · [旧表 837 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L838)

编辑与提交分离

### op839

**查询完整语速测量历史** · JM-005 · 边界 · server

[历史分类 · 已有等价实现](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-005-segmentation-http.test.mts) · [旧表 838 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L839)

GET /v1/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/pace-measurements。服务端回读测量记录，页面使用任务内证据

### op840

**打开或重读拍摄提示词** · JM-006 · 待验证 · api

[`jm.tasks.fetchNarrationPrompts`](jm.md#fn582) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getPrompts](routes.md#r144) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-long-prompts.spec.mts) · [旧表 839 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L840)

### op841

**保存镜头约束及逐段手改提示词** · JM-006 · 待验证 · api

[`jm.tasks.saveNarrationPrompts`](jm.md#fn594) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.savePrompts](routes.md#r607) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 840 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L841)

### op842

**恢复单段自动提示词** · JM-006 · 待验证 · api

[`jm.tasks.saveNarrationPrompts`](jm.md#fn594) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.savePrompts](routes.md#r607) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 841 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L842)

以空文本重置指定段

### op843

**创建首段视频上传会话** · JM-006 · 待验证 · api

[`jm.tasks.createFirstSegmentUpload`](jm.md#fn575) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/first-segment/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.createFirstSegmentUpload](routes.md#r466) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 842 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L843)

### op844

**确认首段上传并更新缓存** · JM-006 · 待验证 · api

[`jm.tasks.completeFirstSegmentUpload`](jm.md#fn574) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/first-segment/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.completeFirstSegmentUpload](routes.md#r465) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 843 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L844)

### op845

**换片后绑定当前首段** · JM-006 / JM-012 · 待验证 · api

[`jm.tasks.completeFirstSegmentUpload`](jm.md#fn574) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/first-segment/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.completeFirstSegmentUpload](routes.md#r465) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-current-tail.ts) · [用例](../../apps/web/test/qa-jm-tail-current.test.mts) · [旧表 844 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L845)

### op846

**抽取上传首段尾帧** · JM-006 · 待验证 · api

[`jm.tasks.extractNarrationTailFrame`](jm.md#fn578) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tail-frame` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.extractTailFrame](routes.md#r495) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 845 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L846)

### op847

**换片后重新提取当前尾帧** · JM-006 · 待验证 · api

[`jm.tasks.extractNarrationTailFrame`](jm.md#fn578) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tail-frame` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.extractTailFrame](routes.md#r495) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-current-tail.ts) · [用例](../../apps/web/test/qa-jm-tail-current.test.mts) · [旧表 846 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L847)

### op848

**获取尾帧预览授权** · JM-006 · 待验证 · api

[`jm.tasks.fetchTailFrameReadGrant`](jm.md#fn585) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tail-frame/read-grant` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.issueTailFrameReadGrant](routes.md#r496) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 847 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L848)

### op849

**显示首段授权尾帧预览图** · JM-006 · 待验证 · api

[`jm.tasks.fetchTailFrameReadGrant`](jm.md#fn585) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/NarrationTailFrameSection.tsx) L41 · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 848 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L849)

[原生消费 · 静态 L41](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/NarrationTailFrameSection.tsx#L41)

提取后显示，首段替换后旧图移除

### op850

**按UTF-16计数校验提示词上限** · JM-006 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/NarrationPromptsPanel.tsx) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 849 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L850)

超限保留已保存版本

### op851

**首段视频按旧授权逐片上传** · JM-006 · 待验证 · api

[`jm.uploads.uploadParts`](jm.md#fn613) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 850 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L851)

分片地址追加partNumber参数，所列流程覆盖上传，未单独断言旧通道

### op852

**首段视频准备直传分片** · JM-006 · 待验证 · api

[`jm.uploads.uploadParts`](jm.md#fn613) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 851 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L852)

[关联断言 · 静态 L112](../../apps/web/test/eng-cos-direct.test.mts#L112)

首段调用 uploadParts，合成直传测试核对准备、原字节和摘要确认，未连真实 COS

### op853

**首段视频直传到签名地址** · JM-006 · 待验证 · api

[`jm.uploads.uploadParts`](jm.md#fn613) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 852 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L853)

[关联断言 · 静态 L112](../../apps/web/test/eng-cos-direct.test.mts#L112)

首段调用 uploadParts，合成直传测试核对准备、原字节和摘要确认，未连真实 COS

### op854

**首段视频确认直传分片摘要** · JM-006 · 待验证 · api

[`jm.uploads.uploadParts`](jm.md#fn613) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/eng-cos-direct.test.mts) · [旧表 853 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L854)

[关联断言 · 静态 L112](../../apps/web/test/eng-cos-direct.test.mts#L112)

首段调用 uploadParts，合成直传测试核对准备、原字节和摘要确认，未连真实 COS

### op855

**绑定首段视频后回读提示词** · JM-006 · 待验证 · api

[`jm.tasks.fetchNarrationPrompts`](jm.md#fn582) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getPrompts](routes.md#r144) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 854 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L855)

使用确认上传返回的任务标识

### op856

**提取尾帧后回读提示词** · JM-006 · 待验证 · api

[`jm.tasks.fetchNarrationPrompts`](jm.md#fn582) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/prompts` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getPrompts](routes.md#r144) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-prompts.ts) · [用例](../../apps/web/test/jm-006-prompts.spec.mts) · [旧表 855 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L856)

使用提取结果返回的任务标识

### op857

**查询带看主题与路线选项** · JM-007 · 待验证 · api

[`jm.tour.fetchTourCatalog`](jm.md#fn598) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tour/catalog` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.tourCatalog](routes.md#r153) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/qa-jm-tour-options.spec.mts) · [旧表 856 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L857)

页面读取目录后切换主题，核对可用区域和风格回退

### op858

**切换主题时重置路线和不适用风格** · JM-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/TourSettingsFields.tsx) · [用例](../../apps/web/test/qa-jm-tour-options.spec.mts) · [旧表 857 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L858)

目录由 fetchTourCatalog 提供，本地切换后验证可选区域和风格

### op859

**加载带看路线及历史摘要** · JM-007 · 待验证 · api

[`jm.tour.fetchTourDetail`](jm.md#fn599) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.readTour](routes.md#r149) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 858 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L859) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L134)

刷新打开任务，等待 GET /tour 成功并核对首段备注

### op860

**保存逐段区域动线和动作** · JM-007 · 待验证 · api

[`jm.tour.saveTourPlan`](jm.md#fn602) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.saveTourPlan](routes.md#r609) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 859 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L860) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L135)

saveTourAndReadBack 提交 v2 路线一次，核对新备注和重开结果

### op861

**保存逐段场地、动线和现场声并重开** · JM-007 · 待验证 · api

[`jm.tourActions.saveTourAndReadBack`](jm.md#fn605) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.saveTourPlan](routes.md#r609) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/qa-jm-tour-options.spec.mts) · [旧表 860 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L861)

核对切换后的海浪提示、第二段预设与人物音色未被覆盖

### op862

**仅优化待生成路线** · JM-007 · 待验证 · api

[`jm.tour.optimizeTourPending`](jm.md#fn601) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour/optimize?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.optimizeTourPending](routes.md#r497) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 861 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L862) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L136)

optimizeTourAndReadBack 提交 v4 一次，首段冻结且保持原路线

### op863

**回读保存或优化后的路线版本** · JM-007 · 待验证 · api

[`jm.tour.fetchTourDetail`](jm.md#fn599) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.readTour](routes.md#r149) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 862 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L863) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L137)

两种写操作共用版本核验

### op864

**回读历史核对变更与保留分段** · JM-007 · 待验证 · api

[`jm.tour.fetchTourHistory`](jm.md#fn600) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour/history?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.readTourHistory](routes.md#r150) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 863 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L864) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L138)

共享动作回读历史并校验，另向服务端查询操作中的 unchanged_segments

### op865

**展开造型预设列表** · JM-007 / JM-008 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioLooks.tsx) · [用例](../../apps/web/test/qa-jm-preset-scope.spec.mts) · [旧表 864 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L865)

run回调调用list

### op866

**加载拍摄预设目录** · JM-007 / JM-008 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/bundles` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.list](routes.md#r38) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/qa-jm-preset-revocation.spec.mts) · [旧表 865 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L866)

run回调调用directory

### op867

**查询预设详情和可用场景** · JM-007 / JM-008 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/bundles/{id}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/qa-jm-preset-revocation.spec.mts) · [旧表 866 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L867)

run回调调用detail

### op868

**留存当前选中的预设副本** · JM-007 / JM-008 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/bundles/{id}/copy` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.copy](routes.md#r282) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/jm-data.spec.mts) · [旧表 867 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L868)

选用并留存同版副本，撤回新版后仍能打开原版

### op869

**展示目录预览图** · JM-007 / JM-008 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.mediaURL`](jm.md#fn532) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/bundles/{id}/media/{key}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.media](routes.md#r40) · 成功 DTO 已绑定 · 合成探针 url

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/jm-presets.ts) · [用例](../../apps/web/test/qa-jm-preset-revocation.spec.mts) · [旧表 868 · url](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L869)

工厂生成受控地址，浏览器图片元素读取

### op870

**联动重置区域、动作和服装** · JM-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/jm-007-tour-form.test.mts) · [旧表 869 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L870)

选项变化由本地表单处理

### op871

**校验路线版本、历史及快照一致性** · JM-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/jm-007-tour-form.test.mts) · [旧表 870 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L871)

两类写入共用回读校验

### op872

**将预设应用于当前草稿** · JM-007 / JM-008 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/jm-data.spec.mts) · [旧表 871 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L872)

选择场景、机位及服装后保存重开，第二个任务的编辑不污染首个任务

### op873

**将场景、机位和服装预设应用到指定带看分段** · JM-007 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/qa-jm-tour-options.spec.mts) · [旧表 872 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L873)

重开后核对第二段的区域、机位、备注及自定义服装

### op874

**预览前重读预设详情** · JM-007 · 待验证 · api

[`jm.presets.jmPresetClient`](jm.md#fn531) → [`jm.presets.jmPresetClient.run`](jm.md#fn533) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/bundles/{id}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[BundleController.item](routes.md#r39) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-jm-presets.ts) · [用例](../../apps/web/test/qa-jm-preset-revocation.spec.mts) · [旧表 873 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L874)

run回调调用detail，解码后复核项目

### op875

**保存并核对带看版本与快照** · JM-007 · 待验证 · api

[`jm.tourActions.saveTourAndReadBack`](jm.md#fn605) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.saveTourPlan](routes.md#r609) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 874 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L875) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L139)

写入后回读详情和历史

### op876

**优化并核对保留的带看分段** · JM-007 · 待验证 · api

[`jm.tourActions.optimizeTourAndReadBack`](jm.md#fn604) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/tour/optimize?history=summary` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.optimizeTourPending](routes.md#r497) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-tour-state.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 875 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L876) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L140)

写入后回读详情和历史

### op877

**读取参考资产、版本及变更历史** · JM-008 · 待验证 · api

[`jm.references.fetchReferenceState`](jm.md#fn545) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.readReferences](routes.md#r145) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-load.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 876 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L877)

参考替换前后回读状态，核对待确认段与加工版本

### op878

**创建人物、产品、服装或场地参考上传** · JM-008 · 待验证 · api

[`jm.references.createReferenceUpload`](jm.md#fn541) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.createReferenceUpload](routes.md#r480) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-reference-upload.spec.mts) · [旧表 877 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L878) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L141)

createReferenceUploadAction 首次执行调用 createReferenceUpload，核对角色、文件大小和类型

### op879

**并发执行参考上传只申请一次会话** · JM-008 · 待验证 · api

[`jm.references.createReferenceUploadAction`](jm.md#fn542) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.createReferenceUpload](routes.md#r480) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-reference-upload.spec.mts) · [旧表 878 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L879) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L142)

[关联断言 · 静态 L81](../../apps/web/test/business-reference-upload.spec.mts#L81)

核对文件名、类型和大小，校验角色及分片数

### op880

**参考上传动作按代理授权发送文件分片** · JM-008 · 待验证 · api

[`jm.references.createReferenceUploadAction`](jm.md#fn542) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-reference-upload.spec.mts) · [旧表 879 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L880)

[关联断言 · 静态 L81](../../apps/web/test/business-reference-upload.spec.mts#L81)

选择产品参考后并发执行同一动作，代理授权按片号分别发送 ab 和 c，不携带凭据。第二片失败时不绑定，显式重试仅补第二片

### op881

**参考上传动作申请分片直传签名** · JM-008 · 待验证 · api

[`jm.references.createReferenceUploadAction`](jm.md#fn542) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-reference.spec.mts) · [旧表 880 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L881)

产品参考使用直传授权，按分片号提交类型、字节数和 SHA-256。并发执行同一动作仅申请一次签名

### op882

**参考上传动作向签名地址直传原始分片** · JM-008 · 待验证 · api

[`jm.references.createReferenceUploadAction`](jm.md#fn542) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-reference.spec.mts) · [旧表 881 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L882)

仅向 prepare 返回的签名地址发送原始字节 abc，不携带凭据，并发执行不重复上传

### op883

**参考上传动作确认直传分片回执** · JM-008 · 待验证 · api

[`jm.references.createReferenceUploadAction`](jm.md#fn542) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-reference.spec.mts) · [旧表 882 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L883)

按同一片号和摘要确认，回执不符时拒绝绑定。成功后仅一次 complete 提交 expectedVersion 11 和裁切参数，返回产品参考及任务 v12

### op884

**提交参考素材摘要与裁切裁短参数** · JM-008 · 待验证 · api

[`jm.references.completeReferenceUpload`](jm.md#fn539) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.completeReferenceUpload](routes.md#r481) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-reference-upload.spec.mts) · [旧表 883 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L884) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L143)

核对摘要、版本及空 trim。business-fields-jm-tour.spec.mts 另验人物裁短 1s + 4s、产品替换裁短 0.5s + 2.5s

### op885

**参考上传只确认一次并绑定当前版本** · JM-008 · 待验证 · api

[`jm.references.createReferenceUploadAction`](jm.md#fn542) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.completeReferenceUpload](routes.md#r481) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-reference-upload.spec.mts) · [旧表 884 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L885) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L144)

[关联断言 · 静态 L81](../../apps/web/test/business-reference-upload.spec.mts#L81)

提交 expectedVersion、sha256、crop、trim，拒绝后不重放或追加 attach

### op886

**通过已有资产版本绑定参考** · JM-008 · 待验证 · api

[`jm.references.attachReference`](jm.md#fn538) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/attach` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.attachReference](routes.md#r477) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 885 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L886) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L145)

带看绑定他人资产版本返回 403，任务保持 v13。未验证获准版本绑定成功

### op887

**移除指定角色参考** · JM-008 · 待验证 · api

[`jm.references.removeReference`](jm.md#fn548) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/remove` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.removeReference](routes.md#r479) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 886 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L887) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L146)

副本移除产品后人物仍有效，原任务参考状态不变。旧 jm-008-places 带看建稿等待隐藏场景字段，场地移除未复测

### op888

**重新确认受影响分段** · JM-008 · 待验证 · api

[`jm.references.reconfirmReferences`](jm.md#fn547) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/reconfirm` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.reconfirmReferences](routes.md#r482) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-reconfirm.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 887 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L888)

人物参考替换后仅第二段待确认，确认后列表为空

### op889

**申请参考素材预览** · JM-008 · 待验证 · api

[`jm.references.fetchReferenceReadGrant`](jm.md#fn544) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/references/{role}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.issueReferenceReadGrant](routes.md#r478) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 888 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L889) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L147)

预览授权后实际加载 200×240 产品图，替换后旧预览清空

### op890

**展示裁切后的参考图片** · JM-008 · 待验证 · api

[`jm.references.fetchReferenceReadGrant`](jm.md#fn544) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/ReferenceRoleCard.tsx) L243 · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 889 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L890)

[原生消费 · 静态 L243](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/ReferenceRoleCard.tsx#L243)

授权产品图实际尺寸 200×240，替换后旧图清空

### op891

**播放裁短后的参考视频** · JM-008 · 待验证 · api

[`jm.references.fetchReferenceReadGrant`](jm.md#fn544) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/ReferenceRoleCard.tsx) L232 · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 890 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L891)

[原生消费 · 静态 L232](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/ReferenceRoleCard.tsx#L232)

产品替换后播放器地址等于新签发地址，解码尺寸 320×320

### op892

**从首段提取服装** · JM-008 · 待验证 · api

[`jm.references.extractWardrobe`](jm.md#fn543) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/wardrobe/extract` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.extractWardrobe](routes.md#r500) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-wardrobe-actions.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 891 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L892) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L148)

核对提取、改变裁切、低质量拒绝和来源变更后重新提取

### op893

**申请提取服装预览** · JM-008 · 待验证 · api

[`jm.references.fetchWardrobeReadGrant`](jm.md#fn546) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/wardrobe/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.issueWardrobeReadGrant](routes.md#r501) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-wardrobe-actions.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 892 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L893) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L149)

申请上衣预览授权并核对预览媒体

### op894

**展示首段提取上衣预览图** · JM-008 · 待验证 · api

[`jm.references.fetchWardrobeReadGrant`](jm.md#fn546) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/ReferenceWardrobeSection.tsx) L133 · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 893 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L894)

[原生消费 · 静态 L133](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/ReferenceWardrobeSection.tsx#L133)

授权上衣图实际尺寸 400×400

### op895

**复制带看任务并按段换装** · JM-008 / JM-015 · 待验证 · api

[`jm.references.copyAppearance`](jm.md#fn540) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/copy-appearance` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmReferenceController.copyAppearance](routes.md#r460) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-copy.ts) · [用例](../../apps/web/test/business-fields-jm-tour.spec.mts) · [旧表 894 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L895) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L150)

自定义服装空值零请求，合法换装仅一次复制，核对分段提示词、源与目标预算、参考与源任务不变

### op896

**检查人物裁切区域与裁短区间** · JM-008 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/reference-panel-actions.ts) · [用例](../../apps/web/test/jm-008-reference-model.test.mts) · [旧表 895 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L896)

构造参考请求前校验输入

### op897

**参考文件按旧授权逐片上传** · JM-008 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-reference-upload.spec.mts) · [旧表 896 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L897)

createReferenceUploadAction 调用 sendUploadPart。旧授权逐片 PUT，显式重试只补失败片

### op898

**参考文件准备直传分片** · JM-008 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-reference.spec.mts) · [旧表 897 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L898)

createReferenceUploadAction 调用 sendUploadPart。执行函数经 sendUploadPart 按片提交类型、长度和摘要

### op899

**参考文件直传到签名地址** · JM-008 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-reference.spec.mts) · [旧表 898 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L899)

createReferenceUploadAction 调用 sendUploadPart。仅向准备返回的签名地址发送原字节，不带凭据

### op900

**参考文件确认直传分片摘要** · JM-008 · 待验证 · api

[`shared.upload.sendUploadPart`](shared.md#fn784) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-reference-role-actions.ts) · [用例](../../apps/web/test/business-fields-jm-reference.spec.mts) · [旧表 899 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L900)

createReferenceUploadAction 调用 sendUploadPart。摘要冲突时不绑定，成功后另行提交一次素材确认

### op901

**参考变更后回读任务** · JM-008 · 待验证 · api

[`jm.tasks.fetchNarrationTask`](jm.md#fn583) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 900 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L901)

重新确认前后核对版本及受影响分段，生成时检查实际参考版本

### op902

**获取逐段报价、可用余额和对账记录** · JM-009 · 待验证 · api

[`jm.tasks.fetchNarrationBudget`](jm.md#fn579) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmBudgetController.getTaskBudget](routes.md#r137) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-budget.ts) · [用例](../../apps/web/test/jm-009-budget.spec.mts) · [旧表 901 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L902)

### op903

**从预算面板修改任务预算上限** · JM-009 · 待验证 · api

[`jm.tasks.updateNarrationBudgetCap`](jm.md#fn596) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmBudgetController.updateTaskBudget](routes.md#r606) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-budget.ts) · [用例](../../apps/web/test/jm-009-budget.spec.mts) · [旧表 902 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L903)

校验人民币金额精度与单次写入，任务表单修改积分另列

### op904

**预留和释放后调整人民币预算并核对分段准入** · JM-009 · 待验证 · api

[`jm.tasks.updateNarrationBudgetCap`](jm.md#fn596) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmBudgetController.updateTaskBudget](routes.md#r606) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-budget.ts) · [用例](../../apps/web/test/jm-009-credit-budget.spec.mts) · [旧表 903 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L904)

按当前任务版本 PUT 预算，首段可提交时整单积分预估仍可有差额

### op905

**调整积分上限并核对独立的人民币预算** · JM-009 · 待验证 · api

[`jm.tasks.updateNarrationTask`](jm.md#fn597) · `PUT /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.updateTask](routes.md#r605) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts) · [用例](../../apps/web/test/jm-009-credit-budget.spec.mts) · [旧表 904 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L905)

任务编辑器将积分从 600 改为 731 再改为 320，重开核对人民币上限仍为 100 元

### op906

**预留指定分段预算** · JM-009 · 待验证 · api

[`jm.tasks.reserveNarrationSegmentBudget`](jm.md#fn593) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget/reserve` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmBudgetController.reserveBudget](routes.md#r458) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-budget.ts) · [用例](../../apps/web/test/jm-009-budget.spec.mts) · [旧表 905 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L906)

### op907

**释放指定预留请求** · JM-009 · 待验证 · api

[`jm.tasks.releaseNarrationSegmentBudget`](jm.md#fn591) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget/requests/{requestId}/release` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmBudgetController.releaseBudget](routes.md#r455) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-budget.ts) · [用例](../../apps/web/test/jm-009-budget.spec.mts) · [旧表 906 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L907)

### op908

**校验人民币余额、分段准入及未知报价** · JM-009 / JM-010 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationPricing.tsx) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 907 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L908)

共用segmentIssue，待对账或无许可时禁止提交

### op909

**在提交前检查模型分辨率** · JM-009 / JM-010 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationPricing.tsx) · [用例](../../apps/web/test/ui-p0-jm-channel.spec.mts) · [旧表 908 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L909)

口播第二段和带看第一段需要 480p，模型不支持时禁用该段，预检 409 且无预留或派单

### op910

**跨入口编辑冲突时禁用旧报价** · JM-009 / JM-010 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationPricing.tsx) · [用例](../../apps/web/test/ui-006-jm.spec.mts) · [旧表 909 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L910)

等待当前版本报价，主动同步后重新核对

### op911

**标记预算请求待核账** · JM-009 · 边界 · server

[历史分类 · 合理内部接口](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-009-budget-http.test.mts) · [旧表 910 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L911)

POST /v1/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget/requests/{requestId}/mark-review。服务端拒绝对已结算请求重复标记，浏览器无此操作

### op912

**结算预算请求** · JM-009 · 边界 · server

[历史分类 · 合理内部接口](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-009-budget-http.test.mts) · [旧表 911 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L912)

POST /v1/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget/requests/{requestId}/settle。服务端核实用量，伪造输入不替代实际结算依据

### op913

**冲正预算请求** · JM-009 · 边界 · server

[历史分类 · 合理内部接口](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-009-budget-http.test.mts) · [旧表 912 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L913)

POST /v1/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/budget/requests/{requestId}/reverse。服务端按请求冲正与对账，浏览器无此操作

### op914

**生成前核验任务、授权与参数** · JM-010 · 待验证 · api

[`jm.tasks.generateNarrationTask`](jm.md#fn586) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.generateTask](routes.md#r467) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-001-narration.spec.mts) · [旧表 913 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L914)

### op915

**口播和带看整单预检拦截不支持的分辨率** · JM-010 · 待验证 · api

[`jm.tasks.generateNarrationTask`](jm.md#fn586) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generate` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.generateTask](routes.md#r467) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/ui-p0-jm-channel.spec.mts) · [旧表 914 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L915)

一次预检，返回 409 时不派单、不计费

### op916

**加载任务生成状态与供应商单号** · JM-010 / JM-011 · 待验证 · api

[`jm.generation.fetchJmGeneration`](jm.md#fn486) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.readGeneration](routes.md#r141) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-generation.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 915 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L916)

### op917

**按段提交新生成请求** · JM-010 · 待验证 · api

[`jm.generation.submitJmGeneration`](jm.md#fn498) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/submit` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.submitGeneration](routes.md#r472) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 916 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L917)

submitNarrationGeneration 选择 generate，核对实际生成参数和产物，报价版本另列

### op918

**替换已生成分段并保留旧版** · JM-010 / JM-012 · 待验证 · api

[`jm.generation.replaceJmGeneration`](jm.md#fn496) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/replace` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.replaceGeneration](routes.md#r470) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 917 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L918)

submitNarrationGeneration的替换模式

### op919

**口播重开后仅提交一次首段** · JM-010 · 待验证 · api

[`jm.generation.submitJmGeneration`](jm.md#fn498) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/submit` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.submitGeneration](routes.md#r472) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/ui-p0-jm-delivery.spec.mts) · [旧表 918 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L919)

口播首段 720p，核对调用编号及提交次数。带看用例等待已隐藏的场景输入，未进入生成

### op920

**用同一幂等键重试丢回执的提交** · JM-010 / JM-011 · 待验证 · api

[`jm.submissions.submitNarrationGeneration`](jm.md#fn570) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/submit` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.submitGeneration](routes.md#r472) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/business-retry.spec.mts) · [旧表 919 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L920) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L151)

[关联断言 · 静态 L176](../../apps/web/test/business-retry.spec.mts#L176)

同版回执异常后显式重试沿用幂等键，账号、工作空间、项目、轮次、段号、模式和报价隔离

### op921

**替换回执断线后按原范围复用幂等键** · JM-010 / JM-011 / JM-012 · 待验证 · api

[`jm.submissions.submitNarrationGeneration`](jm.md#fn570) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/replace` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.replaceGeneration](routes.md#r470) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/business-retry.spec.mts) · [旧表 920 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L921) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L152)

[关联断言 · 静态 L176](../../apps/web/test/business-retry.spec.mts#L176)

replace 与 generate 分开记录，换段或换轮不复用

### op922

**从生成结果申请预览指定版本** · JM-010 · 待验证 · api

[`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.issueSegmentReadGrant](routes.md#r489) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationResult.tsx) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 921 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L922)

核对返回的平台资产版本

### op923

**从生成结果读取授权成片视频** · JM-010 · 待验证 · api

[`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationResult.tsx) L66 · [用例](../../apps/web/test/business-fields-jm-player.spec.mts) · [旧表 922 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L923)

[原生消费 · 静态 L66](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationResult.tsx#L66)

与同页签发共用 generation-result-player；核对签发版本及预览用途后，浏览器实际读取返回的 grant URL

### op924

**生成状态变化后回读任务** · JM-010 · 待验证 · api

[`jm.tasks.fetchNarrationTask`](jm.md#fn583) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-010-generation.spec.mts) · [旧表 923 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L924)

只接受当前编辑上下文的回执

### op925

**按已核对的任务版本与报价派单** · JM-009 / JM-010 · 待验证 · api

[`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/submit` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.submitGeneration](routes.md#r472) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 924 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L925) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L153)

独立入口 submit 调用 submitQuotedNarrationGeneration，按段核对准入与 price_version

### op926

**独立页面并发提交同段报价只发一次** · JM-009 / JM-010 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.submit`](jm.md#fn525) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/submit` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.submitGeneration](routes.md#r472) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-session.spec.mts) · [旧表 925 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L926) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L154)

按任务和段号拦截并发提交，异常回执不自动重试

### op927

**拒绝过期报价，选择目标分段当前报价** · JM-009 / JM-010 · 待验证 · api

[`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/submit` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.submitGeneration](routes.md#r472) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-fields-jm-orders.spec.mts) · [旧表 926 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L927) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L155)

第二段禁止预留，第一段按任务版本和本段报价提交一次

### op928

**轮询重开任务的生成进度** · JM-011 · 待验证 · api

[`jm.generation.fetchJmGeneration`](jm.md#fn486) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.readGeneration](routes.md#r141) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-generation-progress.ts) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 927 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L928)

### op929

**版本变化后核对断线原单及生成产物** · JM-010 / JM-011 · 待验证 · api

[`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.readGeneration](routes.md#r141) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-generation-api.ts) · [用例](../../apps/web/test/business-fields-jm-orders.spec.mts) · [旧表 928 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L929) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L156)

按原键找回供应商单号和产物版本，不再 POST

### op930

**旧版未绑定账号的提交键仅供查单** · JM-010 / JM-011 · 待验证 · api

[`jm.submissions.submitQuotedNarrationGeneration`](jm.md#fn571) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.readGeneration](routes.md#r141) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-generation-api.ts) · [用例](../../apps/web/test/business-retry.spec.mts) · [旧表 929 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L930) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L157)

命中旧单先提示核对，重新确认时不得复用旧键

### op931

**按原授权刷新供应商在途任务** · JM-011 · 待验证 · api

[`jm.generation.refreshJmGeneration`](jm.md#fn494) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/refresh` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.refreshGeneration](routes.md#r468) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-generation-progress.ts) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 930 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L931)

### op932

**停止后续分段派发** · JM-011 · 待验证 · api

[`jm.generation.stopJmGeneration`](jm.md#fn497) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/stop` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.stopGeneration](routes.md#r471) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 931 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L932)

### op933

**为完成段申请下载授权** · JM-011 / JM-013 · 待验证 · api

[`jm.review.issueSegmentTransferGrant`](jm.md#fn552) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.issueSegmentReadGrant](routes.md#r489) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 932 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L933) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L158)

序号从一开始，授权接口下标从零开始

### op934

**下载已授权片段并生成版本文件名** · JM-011 / JM-013 · 待验证 · api

[`jm.downloads.downloadSegmentArchive`](jm.md#fn470) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 933 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L934)

[关联断言 · 静态 L226](../../apps/web/test/jm-business-api.spec.mts#L226)

序号从一开始，授权接口下标从零开始

### op935

**展示原单号、进度与参考版本** · JM-011 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationSegmentCard.tsx) · [用例](../../apps/web/test/jm-010-generation-model.test.mts) · [旧表 934 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L935)

状态来自生成记录

### op936

**获取单段重做影响与新增费用** · JM-012 · 待验证 · api

[`jm.generation.fetchJmRemakePreview`](jm.md#fn487) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/remake-preview?segmentIndex={segmentIndex}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.previewRemake](routes.md#r142) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 935 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L936)

### op937

**用预览签名确认重做** · JM-012 · 待验证 · api

[`jm.generation.remakeJmGeneration`](jm.md#fn495) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/remake` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.remakeGeneration](routes.md#r469) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 936 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L937)

remakeNarrationGeneration保留请求幂等键

### op938

**取消重做预览** · JM-012 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/business-retry.spec.mts) · [旧表 937 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L938)

jm.submissions.cancelNarrationRemake 取消时清除本地重做键，重新确认时使用新键，不向供应商发停单请求

### op939

**对比重做费用及成片版本** · JM-012 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/GenerationRemakePreview.tsx) · [用例](../../apps/web/test/jm-011-remake-model.test.mts) · [旧表 938 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L939)

预览不发起付费提交

### op940

**确认重做并管理幂等键** · JM-012 · 待验证 · api

[`jm.submissions.remakeNarrationGeneration`](jm.md#fn569) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/generation/remake` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmGenerationController.remakeGeneration](routes.md#r469) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts) · [用例](../../apps/web/test/jm-011-recovery-remake.spec.mts) · [旧表 939 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L940)

调用remakeJmGeneration提交预览签名

### op941

**查询片段复核所需语音转写能力** · JM-013 · 待验证 · api

[`jm.models.fetchSpeechModels`](jm.md#fn510) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/models/capabilities?purpose=speech.transcribe` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-segment-review.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 940 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L941)

收到复核策略后查询 speech.transcribe，文件转写与双路均需要

### op942

**查询片段复核所需语音分析能力** · JM-013 · 待验证 · api

[`jm.models.fetchSpeechModels`](jm.md#fn510) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/models/capabilities?purpose=speech.analyze` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[ProjectGenerationController.capabilities](routes.md#r70) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-segment-review.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 941 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L942) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L159)

[关联断言 · 静态 L269](../../apps/web/test/jm-business-api.spec.mts#L269)

仅未指定 fileAsrProfileKey 时查询 speech.analyze，客户端测试核对完整路径

### op943

**读取复核状态、确认及版本历史** · JM-013 · 待验证 · api

[`jm.review.fetchSegmentReviews`](jm.md#fn550) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segment-reviews` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.readSegmentReviews](routes.md#r148) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-segment-review.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 942 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L943)

### op944

**按复核策略决定是否请求语音分析能力** · JM-013 · 待验证 · api

[`jm.review.fetchSegmentReviews`](jm.md#fn550) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segment-reviews` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.readSegmentReviews](routes.md#r148) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-segment-review.ts) · [用例](../../apps/web/test/jm-013-asr-web.spec.mts) · [旧表 943 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L944)

指定文件转写时不查 speech.analyze，双路策略才查询

### op945

**创建手动换片上传会话** · JM-013 · 待验证 · api

[`jm.review.uploadSegmentClip`](jm.md#fn556) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/uploads` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.createSegmentUpload](routes.md#r492) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 944 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L945)

### op946

**换片旧分片授权被拒后续签** · JM-013 · 待验证 · api

[`jm.review.uploadSegmentClip`](jm.md#fn556) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/uploads/{uploadId}/grant` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.renewSegmentUpload](routes.md#r494) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 945 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L946) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L160)

[关联断言 · 静态 L73](../../apps/web/test/jm-business-api.spec.mts#L73)

覆盖续签错会话时不重传、不登记

### op947

**完成换片并重置该段复核** · JM-013 · 待验证 · api

[`jm.review.uploadSegmentClip`](jm.md#fn556) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/uploads/{uploadId}/complete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.completeSegmentUpload](routes.md#r493) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 946 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L947)

### op948

**发起台词、音高及静音复核** · JM-013 · 待验证 · api

[`jm.review.startSegmentReview`](jm.md#fn555) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/review` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.startSegmentReview](routes.md#r491) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 947 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L948)

### op949

**文件转写与双路复核挂起后按原绑定查回** · JM-013 · 待验证 · api

[`jm.review.startSegmentReview`](jm.md#fn555) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/review` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.startSegmentReview](routes.md#r491) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-asr-web.spec.mts) · [旧表 948 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L949)

核对模型参数、转写及分析原单，撤权后不切档、不补投

### op950

**人工确认指定片段版本** · JM-013 · 待验证 · api

[`jm.review.confirmSegmentVersion`](jm.md#fn549) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/confirm` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.confirmSegment](routes.md#r488) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 949 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L950)

### op951

**恢复片段历史版本** · JM-013 · 待验证 · api

[`jm.review.restoreSegmentVersion`](jm.md#fn553) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/restore` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.restoreSegmentVersion](routes.md#r490) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 950 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L951)

### op952

**申请试听指定片段版本** · JM-013 · 待验证 · api

[`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.issueSegmentReadGrant](routes.md#r489) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 951 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L952)

### op953

**试听当前复核片段** · JM-013 · 待验证 · api

[`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/SegmentReviewSegment.tsx) L326 · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 952 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L953)

[原生消费 · 静态 L326](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/SegmentReviewSegment.tsx#L326)

核对授权请求与播放器片段版本一致，未断言实际听感

### op954

**播放区请求当前片段预览** · JM-013 · 待验证 · api

[`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segments/{index}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmSegmentReviewController.issueSegmentReadGrant](routes.md#r489) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx) · [用例](../../apps/web/test/ui-jm-visual-player.spec.mts) · [旧表 953 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L954)

按来源选择预览授权

### op955

**分镜播放器读取当前片段授权视频** · JM-013 · 待验证 · api

[`jm.review.issueSegmentPreviewGrant`](jm.md#fn551) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx) L221 · [用例](../../apps/web/test/business-fields-jm-player.spec.mts) · [旧表 954 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L955)

[原生消费 · 静态 L221](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/StudioFilm.tsx#L221)

与片段签发共用同一 video；切换至第二段后只申请一次，播放器采用本次授权地址并解码 4 秒蓝色片段，零派单

### op956

**展示人工复核历史** · JM-013 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/SegmentReviewHistory.tsx) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 955 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L956)

从复核响应读取

### op957

**单独执行片段复核门禁** · JM-013 · 边界 · server

[历史分类 · 合理内部接口](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-segment-review-http.test.mts) · [旧表 956 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L957)

POST /v1/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/segment-reviews/gate。服务端核对复核阻断和放行，当前页面读取复核状态及确认

### op958

**验证真实成片与逐段复核的漏词差异** · JM-013 / JM-014 · 待验证 · pending

[历史分类 · 待真实联调](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · — · [旧表 957 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L958)

待真实验收：尚未按业务样片核对成片与逐段复核漏词差异，合成片段不能替代

### op959

**手动换片按旧授权逐片上传** · JM-013 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `PUT {grantUrl}?partNumber={partNumber}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 958 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L959)

旧通道追加partNumber参数，拒绝后仅允许同一会话续签

### op960

**手动换片准备直传分片** · JM-013 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `POST {grantUrl}&partNumber={partNumber}&action=prepare` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 959 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L960)

合成直传回执验证原始字节及摘要不符时不登记、不回退

### op961

**手动换片直传到签名地址** · JM-013 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `PUT {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 960 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L961)

合成直传回执验证原始字节及摘要不符时不登记、不回退

### op962

**手动换片确认直传分片摘要** · JM-013 · 待验证 · api

[`jm.parts.uploadJmParts`](jm.md#fn530) · `POST {grantUrl}&partNumber={partNumber}&action=confirm` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/segment-review-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 961 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L962)

合成直传回执验证原始字节及摘要不符时不登记、不回退

### op963

**复核或换片后回读任务版本** · JM-013 · 待验证 · api

[`jm.tasks.fetchNarrationTask`](jm.md#fn583) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.getTask](routes.md#r135) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts) · [用例](../../apps/web/test/jm-013-segment-review.spec.mts) · [旧表 962 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L963)

只接受当前编辑上下文的回执

### op964

**获取合成状态、阻断原因和历史成片** · JM-014 · 待验证 · api

[`jm.finals.fetchFinalCompositions`](jm.md#fn474) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.listFinalCompositions](routes.md#r140) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-final-composition.ts) · [用例](../../apps/web/test/jm-014-final-composition.spec.mts) · [旧表 963 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L964)

### op965

**提交按序合成或重新合成** · JM-014 · 待验证 · api

[`jm.finals.composeFinalVersion`](jm.md#fn473) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.composeFinalVideo](routes.md#r463) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/jm-014-final-composition.spec.mts) · [旧表 964 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L965)

### op966

**申请指定成片预览** · JM-014 · 待验证 · api

[`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions/{compositionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.issueFinalCompositionReadGrant](routes.md#r464) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/jm-014-final-composition.spec.mts) · [旧表 965 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L966)

purpose为preview

### op967

**播放授权合成成片** · JM-014 · 待验证 · api

[`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) · `GET {grantUrl}` · 授权传输

无直连匹配 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/FinalCompositionCard.tsx) L179 · [用例](../../apps/web/test/jm-014-final-composition.spec.mts) · [旧表 966 · native-media-static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L967)

[原生消费 · 静态 L179](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/FinalCompositionCard.tsx#L179)

核对播放器中的成片版本和时长

### op968

**成片预览撤权后关闭播放器，重新申请授权** · JM-014 · 待验证 · api

[`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions/{compositionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.issueFinalCompositionReadGrant](routes.md#r464) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/ui-ux-jm-final-composition.spec.mts) · [旧表 967 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L968)

核对授权请求次数及 403 后清除旧播放器，不触发重新合成

### op969

**独立入口申请指定成片预览** · JM-014 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.readGrant`](jm.md#fn521) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions/{compositionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.issueFinalCompositionReadGrant](routes.md#r464) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-fields-jm-orders.spec.mts) · [旧表 968 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L969) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L161)

readGrant(id, compositionId, 'preview') 仅申请 preview

### op970

**申请指定成片下载** · JM-014 · 待验证 · api

[`jm.finals.issueFinalCompositionReadGrant`](jm.md#fn476) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions/{compositionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.issueFinalCompositionReadGrant](routes.md#r464) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 969 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L970) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L162)

downloadFinalComposition 内部申请 transfer，403 不读取媒体

### op971

**独立入口申请指定成片下载** · JM-014 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.readGrant`](jm.md#fn521) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/final-compositions/{compositionId}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmFinalCompositionController.issueFinalCompositionReadGrant](routes.md#r464) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/lib/narration-api.ts) · [用例](../../apps/web/test/business-fields-jm-orders.spec.mts) · [旧表 970 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L971) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L163)

readGrant(id, compositionId, 'download') 转为 transfer，授权与下载分开

### op972

**下载成片文件** · JM-014 · 待验证 · api

[`jm.downloads.downloadFinalComposition`](jm.md#fn469) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/jm-business-api.spec.mts) · [旧表 971 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L972)

[关联断言 · 静态 L226](../../apps/web/test/jm-business-api.spec.mts#L226)

仅凭有效 transfer 授权读取文件，错误用途或过期时不下载

### op973

**口播换片复核后下载合成结果** · JM-014 · 待验证 · api

[`jm.downloads.downloadFinalComposition`](jm.md#fn469) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/ui-p0-jm-delivery.spec.mts) · [旧表 972 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L973)

核对合成只提交一次，下载文件摘要、时长和画面颜色符合换片结果。带看用例等待已隐藏的场景输入，未进入生成

### op974

**浏览器下载成片并核对原文件名和摘要** · JM-014 · 待验证 · api

[`jm.downloads.downloadFinalComposition`](jm.md#fn469) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/final-composition-actions.ts) · [用例](../../apps/web/test/jm-014-final-composition.spec.mts) · [旧表 973 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L974)

核对下载字节、预览字节及合成产物摘要一致

### op975

**按日期自动归档至本机指定目录** · JM-014 · 边界 · gap

[历史分类 · 明确不做](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · — · [旧表 974 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L975)

原版与 Web 范围差异：成片保存至项目资产，浏览器支持授权下载，不提供按日期静默写入本机指定目录的能力

### op976

**打开任务读取服务器草稿** · JM-015 · 待验证 · api

[`jm.rounds.fetchNarrationDraft`](jm.md#fn557) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/draft` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.readDraft](routes.md#r138) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-draft-task-ops.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 975 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L976)

### op977

**排队备份本轮未保存编辑** · JM-015 · 待验证 · api

[`jm.rounds.saveNarrationDraft`](jm.md#fn564) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/draft` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.saveDraft](routes.md#r462) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-draft-runtime.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 976 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L977)

### op978

**正式保存后清除服务器草稿** · JM-015 · 待验证 · api

[`jm.rounds.saveNarrationDraft`](jm.md#fn564) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/draft` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.saveDraft](routes.md#r462) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-draft-runtime.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 977 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L978)

### op979

**在原任务归档当前轮并重制** · JM-015 · 待验证 · api

[`jm.rounds.restartNarrationTask`](jm.md#fn562) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/restart` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.restart](routes.md#r483) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 978 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L979)

### op980

**查看历史轮次与预算摘要** · JM-015 · 待验证 · api

[`jm.rounds.fetchNarrationRounds`](jm.md#fn561) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/rounds` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.listRounds](routes.md#r146) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/TaskRoundPanel.tsx) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 979 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L980)

### op981

**获取指定轮次生成记录** · JM-015 · 待验证 · api

[`jm.rounds.fetchNarrationRoundRecord`](jm.md#fn560) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/rounds/{roundKey}/record` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.readRoundRecord](routes.md#r147) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-model.test.mts) · [旧表 980 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L981)

prepareRoundRecordDownload将回执转换为JSON文件

### op982

**申请历史完整视频授权** · JM-015 · 待验证 · api

[`jm.rounds.fetchNarrationRoundReadGrant`](jm.md#fn559) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/rounds/{roundKey}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.issueRoundReadGrant](routes.md#r485) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 981 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L982)

kind为full_video

### op983

**申请历史分段授权** · JM-015 · 待验证 · api

[`jm.rounds.fetchNarrationRoundReadGrant`](jm.md#fn559) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/rounds/{roundKey}/read-grants` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.issueRoundReadGrant](routes.md#r485) · 成功 DTO 已绑定 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 982 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L983)

kind为segment并携带segment_index

### op984

**下载已授权的历史媒体** · JM-015 · 待验证 · api

[`jm.downloads.prepareRoundMediaDownload`](jm.md#fn471) · `GET {grantUrl}` · 授权传输

无直连匹配 · 合成探针 fetch

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 983 · synthetic-fetch](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L984)

### op985

**获取并校验当前任务剪辑稿** · JM-015 · 待验证 · api

[`jm.narration.createNarrationApi`](jm.md#fn511) → [`jm.narration.createNarrationApi.editScript`](jm.md#fn515) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/edit-script` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.exportEditScript](routes.md#r139) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-model.test.mts) · [旧表 984 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L985)

调用rounds.fetchNarrationEditScript并核对任务版本

### op986

**将当前任务另存为素材模板** · JM-015 · 待验证 · api

[`jm.rounds.saveNarrationAsTemplate`](jm.md#fn563) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/save-as-template` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.saveAsTemplate](routes.md#r486) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 985 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L986)

### op987

**修订稿重开后另存模板并保留人物与音色摘要** · JM-015 · 待验证 · api

[`jm.rounds.saveNarrationAsTemplate`](jm.md#fn563) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/save-as-template` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.saveAsTemplate](routes.md#r486) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/business-fields-jm-editor.spec.mts) · [旧表 986 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L987) · [旧用例请求](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv#L164)

确认只写一次、素材库编号变化、修订后的模型参数和预算保持

### op988

**按任务和轮次备份本地编辑** · JM-015 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-draft-runtime.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 987 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L988)

切换任务和重开恢复各自草稿，正式保存后不再恢复旧编辑

### op989

**恢复或放弃冲突草稿** · JM-015 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/narration-draft-task-ops.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 988 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L989)

恢复到编辑器不直接改写正式任务

### op990

**导出本轮记录为JSON文件** · JM-015 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 989 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L990)

服务返回记录后由浏览器创建文件

### op991

**读取版本化剪辑稿** · JM-015 · 待验证 · api

[`jm.rounds.fetchNarrationEditScript`](jm.md#fn558) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/edit-script` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmRoundController.exportEditScript](routes.md#r139) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/task-round-actions.ts) · [用例](../../apps/web/test/jm-015-draft-reuse.spec.mts) · [旧表 990 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L991)

由editScript调用，先核对任务标识

### op992

**读取回收站任务摘要** · JM-016 · 待验证 · api

[`jm.recycle.fetchNarrationTaskTrash`](jm.md#fn535) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/trash` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTaskTrash](routes.md#r152) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/jm-016-recycle.spec.mts) · [旧表 991 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L992)

### op993

**软删除活动任务** · JM-016 · 待验证 · api

[`jm.recycle.deleteNarrationTask`](jm.md#fn534) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/delete` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.deleteTask](routes.md#r461) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-recycle.ts) · [用例](../../apps/web/test/jm-016-recycle.spec.mts) · [旧表 992 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L993)

### op994

**恢复已删除任务** · JM-016 · 待验证 · api

[`jm.recycle.restoreNarrationTask`](jm.md#fn537) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/restore` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.restoreTask](routes.md#r484) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-recycle.ts) · [用例](../../apps/web/test/jm-016-recycle.spec.mts) · [旧表 993 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L994)

### op995

**确认永久清理回收站任务** · JM-016 · 待验证 · api

[`jm.recycle.purgeNarrationTask`](jm.md#fn536) · `POST /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/{taskId}/purge` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.purgeTask](routes.md#r476) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-recycle.ts) · [用例](../../apps/web/test/jm-016-recycle.spec.mts) · [旧表 994 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L995)

### op996

**永久清理前二次确认** · JM-016 · 边界 · local

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-recycle.ts) · [用例](../../apps/web/test/jm-016-recycle.spec.mts) · [旧表 995 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L996)

切换任务后不得沿用原确认

### op997

**核对引用中的媒体持有关系** · JM-016 · 边界 · server

[历史分类 · 合理内部接口](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv)

— · [用例](../../apps/api/test/jm-016-recycle-http.test.mts) · [旧表 996 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L997)

服务端验证持有与释放、重复清理幂等，浏览器只提交清理意图，无独立持有请求

### op998

**回收站变更后刷新列表** · JM-016 · 待验证 · api

[`jm.recycle.fetchNarrationTaskTrash`](jm.md#fn535) · `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks/trash` · [BFF](../../apps/web/app/api/workbench/[...path]/route.ts)

[JmController.listTaskTrash](routes.md#r152) · 成功 DTO 已绑定 · 仅静态

[入口](../../apps/web/app/workbench/[workbench]/projects/[projectId]/narration/use-narration-data.ts) · [用例](../../apps/web/test/jm-016-recycle.spec.mts) · [旧表 997 · static](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv#L998)

刷新时忽略过期回执

## Signatures

### fn469

[`jm.downloads.downloadFinalComposition`](../../apps/web/lib/jm-downloads.ts)

```ts
(target: DownloadTarget, compositionId: string, expected?: ExpectedMedia | undefined) => Promise<Blob>
```

### fn470

[`jm.downloads.downloadSegmentArchive`](../../apps/web/lib/jm-downloads.ts)

```ts
(target: SegmentTarget, segmentIndex: number, versionNumber: number | null) => Promise<{ blob: Blob; fileName: string; }>
```

### fn471

[`jm.downloads.prepareRoundMediaDownload`](../../apps/web/lib/jm-downloads.ts)

```ts
(input: { workspaceId: string; projectId: string; taskId: string; round: JmRoundHistory; download: JmRoundDownload; }) => Promise<PreparedRoundDownload>
```

### fn472

[`jm.downloads.prepareRoundRecordDownload`](../../apps/web/lib/jm-downloads.ts)

```ts
(input: { workspaceId: string; projectId: string; taskId: string; round: JmRoundHistory; }) => Promise<PreparedRoundDownload>
```

### fn473

[`jm.finals.composeFinalVersion`](../../apps/web/lib/jm-final-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: JmFinalComposeInput) => Promise<JmFinalComposeResult>
```

### fn474

[`jm.finals.fetchFinalCompositions`](../../apps/web/lib/jm-final-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmFinalCompositionsState>
```

### fn475

[`jm.finals.finalErrorInfo`](../../apps/web/lib/jm-final-client.ts)

```ts
(error: unknown) => { code: string | null; message: string; }
```

### fn476

[`jm.finals.issueFinalCompositionReadGrant`](../../apps/web/lib/jm-final-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, compositionId: string, purpose: "preview" | "transfer") => Promise<{ url: string; versionId: string; purpose: string; }>
```

### fn477

[`jm.form.budgetFields`](../../apps/web/lib/narration-form.ts)

```ts
(task: JmTask | null) => BudgetFields
```

### fn478

[`jm.form.buildNarrationPayload`](../../apps/web/lib/narration-form.ts)

```ts
(form: NarrationForm, model: ModelCapability | undefined, snapshot?: NarrationSnapshot | undefined) => NarrationFormResult<BudgetInput & { name: string; script: string; scene: string; speed: number; modelProfileKey: string | null; modelParameters: Record<string, unknown>; } & NarrationTimingFields>
```

### fn479

[`jm.form.emptyNarrationForm`](../../apps/web/lib/narration-form.ts)

```ts
() => NarrationForm
```

### fn480

[`jm.form.formFromTask`](../../apps/web/lib/narration-form.ts)

```ts
(task: JmTask, models: readonly ModelCapability[]) => NarrationForm
```

### fn481

[`jm.form.parseBudgetFields`](../../apps/web/lib/narration-form.ts)

```ts
(fields: BudgetFields, existing?: number | null | undefined) => NarrationFormResult<BudgetInput>
```

### fn482

[`jm.form.samePaceForm`](../../apps/web/lib/narration-form.ts)

```ts
(form: NarrationForm, saved: NarrationForm) => boolean
```

### fn483

[`jm.form.selectModelInForm`](../../apps/web/lib/narration-form.ts)

```ts
(form: NarrationForm, profileKey: string, models: readonly ModelCapability[]) => NarrationForm
```

### fn484

[`jm.form.selectedModelOf`](../../apps/web/lib/narration-form.ts)

```ts
(models: readonly ModelCapability[], profileKey: string) => ModelCapability | undefined
```

### fn485

[`jm.form.snapshotOfTask`](../../apps/web/lib/narration-form.ts)

```ts
(task: JmTask | null) => NarrationSnapshot | undefined
```

### fn486

[`jm.generation.fetchJmGeneration`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmGenerationView>
```

### fn487

[`jm.generation.fetchJmRemakePreview`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, segmentIndex: number) => Promise<JmRemakePreview>
```

### fn488

[`jm.generation.generationConflict`](../../apps/web/lib/jm-generation-client.ts)

```ts
(message: string) => JmGenerationClientError
```

### fn489

[`jm.generation.generationRejected`](../../apps/web/lib/jm-generation-client.ts)

```ts
(error: unknown) => boolean
```

### fn490

[`jm.generation.jmGenerationErrorInfo`](../../apps/web/lib/jm-generation-client.ts)

```ts
(error: unknown) => { code: string | null; message: string; status: number; }
```

### fn491

[`jm.generation.jmGenerationPath`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => string
```

### fn492

[`jm.generation.jmRemakePath`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => string
```

### fn493

[`jm.generation.jmRemakePreviewPath`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, segmentIndex: number) => string
```

### fn494

[`jm.generation.refreshJmGeneration`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { attemptId?: string; expectedVersion?: number; }) => Promise<JmGenerationRefreshResult>
```

### fn495

[`jm.generation.remakeJmGeneration`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: GenerationRemakeInput) => Promise<JmGenerationSubmitResult>
```

### fn496

[`jm.generation.replaceJmGeneration`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: GenerationSubmitInput) => Promise<JmGenerationSubmitResult>
```

### fn497

[`jm.generation.stopJmGeneration`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { reason?: string; expectedVersion?: number; }) => Promise<JmGenerationStopResult>
```

### fn498

[`jm.generation.submitJmGeneration`](../../apps/web/lib/jm-generation-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: GenerationSubmitInput) => Promise<JmGenerationSubmitResult>
```

### fn499

[`jm.library.libraryApi`](../../apps/web/lib/jm-library-client.ts)

```ts
(workspaceId: string) => { trash: () => Promise<{ id: string; name: string; }[]>; create: (name: string, purpose: string, projectId: string, externalTransmission: boolean) => Promise<string>; rename: (id: string, name: string) => Promise<string>; restore: (id: string) => Promise<string>; remove: (id: string) => Promise<string>; setDefault: (libraryId: string | null) => Promise<true>; preview: (id: string, role: JmRole) => Promise<string>; upload: (id: string, role: JmRole, file: File) => Promise<string>; }
```

### fn500

[`jm.library.libraryApi.create`](../../apps/web/lib/jm-library-client.ts)

```ts
(name: string, purpose: string, projectId: string, externalTransmission: boolean) => Promise<string>
```

### fn501

[`jm.library.libraryApi.preview`](../../apps/web/lib/jm-library-client.ts)

```ts
(id: string, role: JmRole) => Promise<string>
```

### fn502

[`jm.library.libraryApi.remove`](../../apps/web/lib/jm-library-client.ts)

```ts
(id: string) => Promise<string>
```

### fn503

[`jm.library.libraryApi.rename`](../../apps/web/lib/jm-library-client.ts)

```ts
(id: string, name: string) => Promise<string>
```

### fn504

[`jm.library.libraryApi.restore`](../../apps/web/lib/jm-library-client.ts)

```ts
(id: string) => Promise<string>
```

### fn505

[`jm.library.libraryApi.setDefault`](../../apps/web/lib/jm-library-client.ts)

```ts
(libraryId: string | null) => Promise<true>
```

### fn506

[`jm.library.libraryApi.trash`](../../apps/web/lib/jm-library-client.ts)

```ts
() => Promise<{ id: string; name: string; }[]>
```

### fn507

[`jm.library.libraryApi.upload`](../../apps/web/lib/jm-library-client.ts)

```ts
(id: string, role: JmRole, file: File) => Promise<string>
```

### fn508

[`jm.library.previewTaskMedia`](../../apps/web/lib/jm-library-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, role: JmRole, snapshot: string) => Promise<string>
```

### fn509

[`jm.library.taskMediaSnapshot`](../../apps/web/lib/jm-library-client.ts)

```ts
(task: JmTask | null, role: JmRole) => string | undefined
```

### fn510

[`jm.models.fetchSpeechModels`](../../apps/web/lib/jm-speech-models.ts)

```ts
(workspaceId: string, purpose: "speech.analyze" | "speech.transcribe") => Promise<ModelCapability[]>
```

### fn511

[`jm.narration.createNarrationApi`](../../apps/web/lib/narration-api.ts)

```ts
(workspaceId: string, projectId: string) => { load: () => Promise<{ defaultLibraryId: string | null; libraries: JmLibrary[]; models: JmModels; tasks: JmTaskSummary[]; }>; list: () => Promise<JmTaskSummary[]>; task: (id: string) => Promise<JmTask>; save: (task: JmTask | null, form: NarrationForm, models: readonly JmVideoModel[], intent?: string | undefined) => Promise<JmTask>; segments: (task: JmTask, rows: NarrationSegmentInput[]) => Promise<JmTask>; plan: (task: JmTask) => Promise<JmTask>; apply: (task: JmTask, libraryId: string) => Promise<JmTask>; budget: (id: string) => Promise<JmTaskBudgetMutationResult>; generation: (id: string) => Promise<JmGenerationView>; check: (task: JmTask) => Promise<JmGenerateResult>; segmentIssue: (budget: JmTaskBudget, row: JmTaskBudgetRow) => string | null; submit: (task: JmTask, segmentIndex: number, quote: JmTaskBudgetMutationResult) => Promise<JmGenerationSubmitResult>; finals: (id: string) => Promise<JmFinalCompositionsState>; readGrant: (id: string, compositionId: string, purpose: "download" | "preview") => Promise<{ url: string; versionId: string; purpose: string; }>; editScript: (task: JmTask) => Promise<JmEditScript>; }
```

### fn512

[`jm.narration.createNarrationApi.apply`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask, libraryId: string) => Promise<JmTask>
```

### fn513

[`jm.narration.createNarrationApi.budget`](../../apps/web/lib/narration-api.ts)

```ts
(id: string) => Promise<JmTaskBudgetMutationResult>
```

### fn514

[`jm.narration.createNarrationApi.check`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask) => Promise<JmGenerateResult>
```

### fn515

[`jm.narration.createNarrationApi.editScript`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask) => Promise<JmEditScript>
```

### fn516

[`jm.narration.createNarrationApi.finals`](../../apps/web/lib/narration-api.ts)

```ts
(id: string) => Promise<JmFinalCompositionsState>
```

### fn517

[`jm.narration.createNarrationApi.generation`](../../apps/web/lib/narration-api.ts)

```ts
(id: string) => Promise<JmGenerationView>
```

### fn518

[`jm.narration.createNarrationApi.list`](../../apps/web/lib/narration-api.ts)

```ts
() => Promise<JmTaskSummary[]>
```

### fn519

[`jm.narration.createNarrationApi.load`](../../apps/web/lib/narration-api.ts)

```ts
() => Promise<{ defaultLibraryId: string | null; libraries: JmLibrary[]; models: JmModels; tasks: JmTaskSummary[]; }>
```

### fn520

[`jm.narration.createNarrationApi.plan`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask) => Promise<JmTask>
```

### fn521

[`jm.narration.createNarrationApi.readGrant`](../../apps/web/lib/narration-api.ts)

```ts
(id: string, compositionId: string, purpose: "download" | "preview") => Promise<{ url: string; versionId: string; purpose: string; }>
```

### fn522

[`jm.narration.createNarrationApi.save`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask | null, form: NarrationForm, models: readonly JmVideoModel[], intent?: string | undefined) => Promise<JmTask>
```

### fn523

[`jm.narration.createNarrationApi.segmentIssue`](../../apps/web/lib/narration-api.ts)

```ts
(budget: JmTaskBudget, row: JmTaskBudgetRow) => string | null
```

### fn524

[`jm.narration.createNarrationApi.segments`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask, rows: NarrationSegmentInput[]) => Promise<JmTask>
```

### fn525

[`jm.narration.createNarrationApi.submit`](../../apps/web/lib/narration-api.ts)

```ts
(task: JmTask, segmentIndex: number, quote: JmTaskBudgetMutationResult) => Promise<JmGenerationSubmitResult>
```

### fn526

[`jm.narration.createNarrationApi.task`](../../apps/web/lib/narration-api.ts)

```ts
(id: string) => Promise<JmTask>
```

### fn527

[`jm.narration.openNarrationSession`](../../apps/web/lib/narration-api.ts)

```ts
(workspaceId: string, projectId: string, actor: string, onLoss: (reason: AccessLoss) => void) => { check: () => Promise<void>; release: () => void; }
```

### fn528

[`jm.narration.openNarrationSession.check`](../../apps/web/lib/narration-api.ts)

```ts
() => Promise<void>
```

### fn529

[`jm.narration.openNarrationSession.release`](../../apps/web/lib/narration-api.ts)

```ts
() => void
```

### fn530

[`jm.parts.uploadJmParts`](../../apps/web/lib/jm-upload-part.ts)

```ts
(file: File, ticket: JmBenchmarkUploadTicket, renew: () => Promise<JmBenchmarkUploadTicket>, onProgress?: ((completed: number, total: number) => void) | undefined, options?: { verified: ReadonlySet<number> | undefined; signal: AbortSignal | undefined; } | undefined) => Promise<void>
```

### fn531

[`jm.presets.jmPresetClient`](../../apps/web/lib/jm-preset-requests.ts)

```ts
(workspaceId: string, projectId: string) => { run: <T>(action: (requests: PresetRequests) => Promise<T>) => Promise<T>; mediaURL: (id: string, key: string) => string; }
```

### fn532

[`jm.presets.jmPresetClient.mediaURL`](../../apps/web/lib/jm-preset-requests.ts)

```ts
(id: string, key: string) => string
```

### fn533

[`jm.presets.jmPresetClient.run`](../../apps/web/lib/jm-preset-requests.ts)

```ts
<T>(action: (requests: PresetRequests) => Promise<T>) => Promise<T>
```

### fn534

[`jm.recycle.deleteNarrationTask`](../../apps/web/lib/narration-recycle-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<JmTaskTrashEntry>
```

### fn535

[`jm.recycle.fetchNarrationTaskTrash`](../../apps/web/lib/narration-recycle-client.ts)

```ts
(workspaceId: string, projectId: string) => Promise<JmTaskTrashEntry[]>
```

### fn536

[`jm.recycle.purgeNarrationTask`](../../apps/web/lib/narration-recycle-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<JmPurgeResult>
```

### fn537

[`jm.recycle.restoreNarrationTask`](../../apps/web/lib/narration-recycle-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<JmTask>
```

### fn538

[`jm.references.attachReference`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, role: ReferenceRole, input: { expectedVersion: number; platformVersionId: string; crop: ReferenceCrop | null; trim: ReferenceTrim | null; }) => Promise<ReferenceMutationResult>
```

### fn539

[`jm.references.completeReferenceUpload`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, role: ReferenceRole, uploadId: string, input: CompleteReferenceUploadInput) => Promise<ReferenceMutationResult>
```

### fn540

[`jm.references.copyAppearance`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { expectedVersion: number; name?: string | null; segmentOutfits: { index: number; outfitMode: "base" | "custom" | "pool"; outfitCustom: string; }[]; }) => Promise<JmTask>
```

### fn541

[`jm.references.createReferenceUpload`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, role: ReferenceRole, input: { fileName: string; contentType: string; byteSize: number; }) => Promise<ReferenceUploadTicket>
```

### fn542

[`jm.references.createReferenceUploadAction`](../../apps/web/lib/jm-reference-client.ts)

```ts
(options: ReferenceUploadActionOptions) => () => Promise<ReferenceMutationResult>
```

### fn543

[`jm.references.extractWardrobe`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { expectedVersion: number; crop: ReferenceCrop | null; }) => Promise<WardrobeExtractionResult>
```

### fn544

[`jm.references.fetchReferenceReadGrant`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, role: ReferenceRole) => Promise<JmReadGrant>
```

### fn545

[`jm.references.fetchReferenceState`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<ReferenceState>
```

### fn546

[`jm.references.fetchWardrobeReadGrant`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmReadGrant>
```

### fn547

[`jm.references.reconfirmReferences`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { expectedVersion: number; }) => Promise<ReferenceReconfirmResult>
```

### fn548

[`jm.references.removeReference`](../../apps/web/lib/jm-reference-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, role: ReferenceRole, input: { expectedVersion: number; }) => Promise<ReferenceMutationResult>
```

### fn549

[`jm.review.confirmSegmentVersion`](../../apps/web/lib/jm-review-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, index: number, versionId: string) => Promise<JmSegmentReviewsState>
```

### fn550

[`jm.review.fetchSegmentReviews`](../../apps/web/lib/jm-review-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmSegmentReviewsState>
```

### fn551

[`jm.review.issueSegmentPreviewGrant`](../../apps/web/lib/jm-review-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, index: number, versionId: string) => Promise<JmReadGrant>
```

### fn552

[`jm.review.issueSegmentTransferGrant`](../../apps/web/lib/jm-review-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, index: number, versionId?: string | undefined) => Promise<JmReadGrant>
```

### fn553

[`jm.review.restoreSegmentVersion`](../../apps/web/lib/jm-review-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, index: number, versionId: string) => Promise<JmSegmentReviewsState>
```

### fn554

[`jm.review.reviewErrorInfo`](../../apps/web/lib/jm-review-client.ts)

```ts
(error: unknown) => { code: string | null; message: string; }
```

### fn555

[`jm.review.startSegmentReview`](../../apps/web/lib/jm-review-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, index: number, payload: JmSegmentReviewPayload) => Promise<JmSegmentReviewStartResult>
```

### fn556

[`jm.review.uploadSegmentClip`](../../apps/web/lib/jm-review-client.ts)

```ts
(upload: JmSegmentClipUpload) => Promise<JmSegmentReviewsState>
```

### fn557

[`jm.rounds.fetchNarrationDraft`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<ParsedNarrationDraft | null>
```

### fn558

[`jm.rounds.fetchNarrationEditScript`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmEditScript>
```

### fn559

[`jm.rounds.fetchNarrationRoundReadGrant`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, roundKey: string, input: { kind: "full_video" | "segment"; segment_index?: number; purpose?: "preview" | "transfer"; }) => Promise<JmReadGrant>
```

### fn560

[`jm.rounds.fetchNarrationRoundRecord`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, roundKey: string) => Promise<JmRoundRecord>
```

### fn561

[`jm.rounds.fetchNarrationRounds`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmRoundsView>
```

### fn562

[`jm.rounds.restartNarrationTask`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: Record<string, unknown>) => Promise<JmRestartResult>
```

### fn563

[`jm.rounds.saveNarrationAsTemplate`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, name?: string | undefined) => Promise<JmSaveTemplateResult>
```

### fn564

[`jm.rounds.saveNarrationDraft`](../../apps/web/lib/narration-round-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: NarrationDraftSaveInput) => Promise<ParsedNarrationDraft>
```

### fn565

[`jm.save.prepareNarrationSave`](../../apps/web/lib/narration-save-api.ts)

```ts
(scope: { workspaceId: string; projectId: string; actor?: string; }, task: JmTask | null, form: NarrationForm, models: readonly JmVideoModel[], changes?: EditorChanges) => NarrationFormResult<NarrationUpdate | { task: null; save: () => Promise<JmTask>; }>
```

### fn566

[`jm.save.saveNarrationForm`](../../apps/web/lib/narration-save-api.ts)

```ts
(workspaceId: string, projectId: string, task: JmTask | null, form: NarrationForm, models: readonly JmVideoModel[], intent?: string | undefined) => Promise<JmTask>
```

### fn567

[`jm.submissions.cancelNarrationRemake`](../../apps/web/lib/narration-generation-api.ts)

```ts
(target: GenerationTarget, segmentIndex: number) => void
```

### fn568

[`jm.submissions.generationKeys`](../../apps/web/lib/narration-generation-retry.ts)

```ts
(storage: Storage) => GenerationKeys
```

### fn569

[`jm.submissions.remakeNarrationGeneration`](../../apps/web/lib/narration-generation-api.ts)

```ts
(target: GenerationTarget, preview: JmRemakePreview) => Promise<JmGenerationSubmitResult>
```

### fn570

[`jm.submissions.submitNarrationGeneration`](../../apps/web/lib/narration-generation-api.ts)

```ts
(target: GenerationTarget, mode: JmGenerationMode, segmentIndex: number, priceVersion?: string | number | null | undefined) => Promise<JmGenerationSubmitResult>
```

### fn571

[`jm.submissions.submitQuotedNarrationGeneration`](../../apps/web/lib/narration-generation-api.ts)

```ts
({ workspaceId, projectId }: { workspaceId: string; projectId: string; }, task: JmTask, segmentIndex: number, quote: JmTaskBudgetMutationResult | undefined, storage?: Storage) => Promise<JmGenerationSubmitResult>
```

### fn572

[`jm.tasks.applyNarrationLibrary`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, libraryId: string, expectedVersion: number) => Promise<JmTask>
```

### fn573

[`jm.tasks.calibrateNarrationPace`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number, mode?: "apply" | "measure") => Promise<JmTask>
```

### fn574

[`jm.tasks.completeFirstSegmentUpload`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { expectedVersion: number; sha256: string; } & ({ uploadId: string; } | { segmentVersionId: string; })) => Promise<JmFirstSegmentCompleteResult>
```

### fn575

[`jm.tasks.createFirstSegmentUpload`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { fileName: string; contentType: string; byteSize: number; }) => Promise<JmFirstSegmentUpload>
```

### fn576

[`jm.tasks.createNarrationTask`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, input: BudgetInput & { name: string; script: string; scene: string; speed: number; modelProfileKey: string | null; modelParameters: Record<string, unknown>; } & NarrationTimingFields & { kind: "narration" | "tour"; tour_settings?: TourSettings; } & { idempotencyKey?: string; }) => Promise<JmTask>
```

### fn577

[`jm.tasks.errorMessageOf`](../../apps/web/lib/narration-request.ts)

```ts
(error: unknown) => string
```

### fn578

[`jm.tasks.extractNarrationTailFrame`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<JmTailFrameResult>
```

### fn579

[`jm.tasks.fetchNarrationBudget`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmTaskBudgetMutationResult>
```

### fn580

[`jm.tasks.fetchNarrationLibraries`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string) => Promise<JmLibraries>
```

### fn581

[`jm.tasks.fetchNarrationModels`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string) => Promise<JmModels>
```

### fn582

[`jm.tasks.fetchNarrationPrompts`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmTaskPrompts>
```

### fn583

[`jm.tasks.fetchNarrationTask`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmTask>
```

### fn584

[`jm.tasks.fetchNarrationTasks`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string) => Promise<JmTaskSummary[]>
```

### fn585

[`jm.tasks.fetchTailFrameReadGrant`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmReadGrant>
```

### fn586

[`jm.tasks.generateNarrationTask`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<JmGenerateResult>
```

### fn587

[`jm.tasks.narrationProjectPath`](../../apps/web/lib/narration-request.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn588

[`jm.tasks.narrationRequestTimeoutMs`](../../apps/web/lib/narration-request.ts)

```ts
(path: string) => number
```

### fn589

[`jm.tasks.narrationTasksPath`](../../apps/web/lib/narration-request.ts)

```ts
(workspaceId: string, projectId: string) => string
```

### fn590

[`jm.tasks.planNarrationTask`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<JmTask>
```

### fn591

[`jm.tasks.releaseNarrationSegmentBudget`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, requestId: string, input: { reason: string; kind?: "cancelled" | "released"; confirmedNotCharged?: boolean; }) => Promise<JmTaskBudgetMutationResult>
```

### fn592

[`jm.tasks.requestNarration`](../../apps/web/lib/narration-request.ts)

```ts
<T>(path: string, method: string, body: unknown, parse: Parser<T>, invalidMessage: string) => Promise<T>
```

### fn593

[`jm.tasks.reserveNarrationSegmentBudget`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { segmentIndex: number; idempotencyKey: string; expectedQuoteSignature?: string; }) => Promise<JmTaskBudgetMutationResult>
```

### fn594

[`jm.tasks.saveNarrationPrompts`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { expectedVersion: number; shooting_mode?: JmShootingMode; wardrobe?: string; edits: { index: number; text: string; }[]; }) => Promise<JmTaskPrompts>
```

### fn595

[`jm.tasks.saveNarrationSegments`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number, segments: readonly NarrationSegmentInput[]) => Promise<JmTask>
```

### fn596

[`jm.tasks.updateNarrationBudgetCap`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: { expectedVersion: number; } & BudgetInput) => Promise<JmTaskBudgetMutationResult>
```

### fn597

[`jm.tasks.updateNarrationTask`](../../apps/web/lib/narration-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: NarrationUpdatePayload) => Promise<JmTask>
```

### fn598

[`jm.tour.fetchTourCatalog`](../../apps/web/lib/narration-tour-client.ts)

```ts
(workspaceId: string, projectId: string) => Promise<TourCatalog>
```

### fn599

[`jm.tour.fetchTourDetail`](../../apps/web/lib/narration-tour-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<TourReadResult>
```

### fn600

[`jm.tour.fetchTourHistory`](../../apps/web/lib/narration-tour-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmTourHistory>
```

### fn601

[`jm.tour.optimizeTourPending`](../../apps/web/lib/narration-tour-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<TourWriteResult>
```

### fn602

[`jm.tour.saveTourPlan`](../../apps/web/lib/narration-tour-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: SaveTourPlanInput) => Promise<TourWriteResult>
```

### fn603

[`jm.tourActions.assertTourReadBack`](../../apps/web/lib/narration-tour-actions.ts)

```ts
(expected: TourWriteResult, detail: JmTourDetail, history: JmTourHistory) => void
```

### fn604

[`jm.tourActions.optimizeTourAndReadBack`](../../apps/web/lib/narration-tour-actions.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, expectedVersion: number) => Promise<TourWriteResult>
```

### fn605

[`jm.tourActions.saveTourAndReadBack`](../../apps/web/lib/narration-tour-actions.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, input: SaveTourPlanInput) => Promise<TourWriteResult>
```

### fn606

[`jm.tourActions.tourSuccessNotice`](../../apps/web/lib/narration-tour-actions.ts)

```ts
(kind: TourNoticeKind, result: TourWriteResult, pacing?: TourPacingSummary | null) => string
```

### fn607

[`jm.transcription.fetchPunctuationPreview`](../../apps/web/lib/jm-transcription-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, script: string) => Promise<JmPunctuationPreview>
```

### fn608

[`jm.transcription.fetchTranscriptionState`](../../apps/web/lib/jm-transcription-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmTranscriptionState>
```

### fn609

[`jm.transcription.issuePreviewReadGrant`](../../apps/web/lib/jm-transcription-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string) => Promise<JmReadGrant>
```

### fn610

[`jm.transcription.startTranscription`](../../apps/web/lib/jm-transcription-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, payload: JmTranscribePayload) => Promise<JmTranscriptionView>
```

### fn611

[`jm.transcription.transcriptionErrorMessage`](../../apps/web/lib/jm-transcription-client.ts)

```ts
(error: unknown) => string
```

### fn612

[`jm.transcription.uploadBenchmarkFile`](../../apps/web/lib/jm-transcription-client.ts)

```ts
(workspaceId: string, projectId: string, taskId: string, file: File, options?: BenchmarkOptions | Progress | undefined) => Promise<JmBenchmark>
```

### fn613

[`jm.uploads.uploadParts`](../../apps/web/lib/narration-upload.ts)

```ts
(source: Blob | Uint8Array<ArrayBufferLike>, ticket: UploadPartTicket, label?: string) => Promise<void>
```
