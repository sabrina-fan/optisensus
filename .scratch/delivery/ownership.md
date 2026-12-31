<!-- 由 python3 docs/check_tickets.py --write 生成，请修改 issues 中的执行票。 -->
# 唯一归属与依赖

[全量排期](ticket-plan.md) · [功能覆盖](coverage.md)

## 首条链路

| 原任务 | 唯一执行票 | 交付 | 开工前置 | 追加签收前置 |
|---|---|---|---|---|
| BASE-001、ENG-REL | [BASE-001](issues/BASE-001.md) | 两仓独立构建、启动与回退 | 无 | 无 |
| CY-007/01、CY-007/02 | [FRAME-01](issues/FRAME-01.md) | 【CY·Studio】回执与独立帧表基线 | 无 | 无 |
| BASE-002 | [BASE-002](issues/BASE-002.md) | 重建隔离的测试库 | BASE-001 | 无 |
| CY-007/04 | [FRAME-02](issues/FRAME-02.md) | 【CY·Studio】播放器定位与所见帧 | BASE-001、FRAME-01 | 无 |
| BASE-003 | [BASE-003](issues/BASE-003.md) | 分配账号并恢复登录 | BASE-002 | 无 |
| BASE-004、PL-001、MP-001 | [BASE-004](issues/BASE-004.md) | 成员授权与服务端隔离 | BASE-003 | 无 |
| BASE-005、MP-002、SH-002 | [BASE-005](issues/BASE-005.md) | 对象授权、素材版本与引用保护 | BASE-004 | 无 |
| BASE-006、MP-004、SH-003 | [BASE-006](issues/BASE-006.md) | 契约、持久执行与业务任务恢复 | BASE-005、FRAME-01 | 无 |
| BASE-007、MP-010、PL-002 | [BASE-007](issues/BASE-007.md) | 平台实耗、用户预算与结算 | BASE-006 | 无 |
| MP-003、MP-003-B | [MP-003](issues/MP-003.md) | 【平台新增】通用探测、精确解码与媒体处理 | BASE-006 | 无 |
| MP-009、PL-003 | [MP-009](issues/MP-009.md) | 【平台新增】共享和专属队列容量隔离 | BASE-006 | 无 |
| MP-012、PL-005 | [MP-012](issues/MP-012.md) | 【平台新增】跨仓追踪与业务审计 | BASE-006 | 无 |
| BASE-008、ENG-CLI | [BASE-008](issues/BASE-008.md) | 可重复的测试环境与联调命令 | BASE-007 | 无 |
| CY-007/03、CY-007/06 | [FRAME-03](issues/FRAME-03.md) | 【CY·Studio】版本探测、精确取帧与附图 | MP-003@取帧 | 无 |
| CY-007/05、CY-007/07 | [FRAME-04](issues/FRAME-04.md) | 【CY·Studio】提交、断线查单与幂等恢复 | BASE-007 | 无 |
| ENG-ENV | [ENG-ENV](issues/ENG-ENV.md) | 【平台新增】验证远端测试入口 | BASE-008、MP-012 | 无 |
| CY-007/08、CY-007/10、CY-007/09 | [FRAME-05](issues/FRAME-05.md) | 【CY·Studio】续签、取消与撤权 | FRAME-03、FRAME-04 | 无 |
| CY-007/11 | [QA-FRAME](issues/QA-FRAME.md) | 【CY·Studio】取帧跨机验收 | ENG-ENV、FRAME-02、FRAME-05、MP-009 | 无 |

## 其余工单

| 原任务 | 唯一执行票 | 交付 | 开工前置 | 追加签收前置 |
|---|---|---|---|---|
| ENG-API-INTEGRATION | [ENG-API-INTEGRATION](issues/ENG-API-INTEGRATION.md) | 工作树成果合入与四域共享业务 API 全量核查修复 | 无 | 无 |
| ENG-RIGHTS | [ENG-RIGHTS](issues/ENG-RIGHTS.md) | 【平台新增】核对内部许可与授权范围 | 无 | 无 |
| QA-PARITY | [QA-PARITY](issues/QA-PARITY.md) | 【三个工作台】49 项后端行为一致性与差异关闭 | 无 | MP-DEPTH、MP-VAD、QA-AI、QA-JM、QA-RUNTIME、QA-SHARED、ENG-COS |
| QA-UX | [QA-UX](issues/QA-UX.md) | 全角色页面、原版操作体验与创作闭环审查 | 无 | SH-ROLES |
| SH-ROLES | [SH-ROLES](issues/SH-ROLES.md) | 四角色权限与工作台独立授权 | BASE-003 | 无 |
| PL-004 | [PL-004](issues/PL-004.md) | 【平台新增】扩展注册与版本兼容 · 按权限发现兼容扩展 | BASE-004 | 无 |
| SH-001 | [SH-001](issues/SH-001.md) | 【无限画布＋CY·Studio＋即梦自动生成工作台】创作项目 · 独立创建与恢复项目 | BASE-004 | 无 |
| UI-001 | [UI-001](issues/UI-001.md) | 【平台新增】跨工作台 UI 基础、主题与视觉回归 | BASE-004 | 无 |
| CY-002 | [CY-002](issues/CY-002.md) | 【CY·Studio】本地素材与自动选镜 · 目录重选与自动选镜 | BASE-005 | 无 |
| CY-010 | [CY-010](issues/CY-010.md) | 【CY·Studio】书架与 PDF 导入 · 书架与 PDF 页面 | BASE-005 | 无 |
| IC-001 | [IC-001](issues/IC-001.md) | 【无限画布】画布项目管理 · 建立与管理画布 | SH-001 | 无 |
| PL-006 | [PL-006](issues/PL-006.md) | 【平台新增】历史工程导入 · 预检并导入历史工程 | BASE-005、SH-001 | 无 |
| SH-006 | [SH-006](issues/SH-006.md) | 【无限画布＋CY·Studio＋即梦自动生成工作台】模板与版本 · 保存不可变模板快照 | SH-001 | 无 |
| SH-007 | [SH-007](issues/SH-007.md) | 【无限画布＋CY·Studio＋即梦自动生成工作台】作品交付 · 归档、下载与重试 | BASE-005 | 无 |
| UI-002 | [UI-002](issues/UI-002.md) | 【三工作台】原版布局对照与高保真交互原型 | UI-001 | 无 |
| CY-009 | [CY-009](issues/CY-009.md) | 【CY·Studio】风格图鉴与模板 · 风格图鉴与授权模板 | BASE-005、SH-006 | 无 |
| CY-BOOK-SETTINGS | [CY-BOOK-SETTINGS](issues/CY-BOOK-SETTINGS.md) | 书架编辑图书资料与每日设置 | CY-010 | 无 |
| CY-FOLDER-PICK | [CY-FOLDER-PICK](issues/CY-FOLDER-PICK.md) | 本地目录预览与按需上传 | CY-002 | 无 |
| DATA-001 | [DATA-001](issues/DATA-001.md) | 【平台新增】原包清点、归属预检和导入记录 | PL-006、SH-006 | 无 |
| ENG-OFF | [ENG-OFF](issues/ENG-OFF.md) | 【平台新增】中台中断时保存草稿 | BASE-006、SH-001 | 无 |
| IC-002 | [IC-002](issues/IC-002.md) | 【无限画布】画布视图与编辑 · 视图、分组与撤销 | IC-001 | 无 |
| IC-003 | [IC-003](issues/IC-003.md) | 【无限画布】媒体节点与连线 · 节点、端口与媒体引用 | BASE-005、IC-001 | 无 |
| IC-009 | [IC-009](issues/IC-009.md) | 【无限画布】提示词库 · 分类、搜索与提示词快照 | SH-006 | 无 |
| JM-002 | [JM-002](issues/JM-002.md) | 【即梦自动生成工作台】人物与音色素材库 · 人物与音色库 | BASE-005、SH-006 | 无 |
| PL-HISTORY-IMPORT | [PL-HISTORY-IMPORT](issues/PL-HISTORY-IMPORT.md) | 从三个工作台预检并导入历史工程 | PL-006 | 无 |
| SH-005 | [SH-005](issues/SH-005.md) | 【无限画布＋CY·Studio＋即梦自动生成工作台】创作工作流 · 按依赖推进业务流程 | BASE-006 | 无 |
| SH-MEDIA-SAVE | [SH-MEDIA-SAVE](issues/SH-MEDIA-SAVE.md) | 临时媒体保存为项目版本 | BASE-005、SH-007 | 无 |
| UI-003 | [UI-003](issues/UI-003.md) | 【平台新增】创作首页与公共交互 | UI-002 | 无 |
| ENG-CACHE | [ENG-CACHE](issues/ENG-CACHE.md) | 【平台新增】执行节点只读缓存 | MP-003、MP-009 | 无 |
| IC-001-B | [IC-001-B](issues/IC-001-B.md) | 【无限画布】画布项目管理 · 画布往返导入导出 | IC-003、PL-006、SH-007 | 无 |
| IC-004 | [IC-004](issues/IC-004.md) | 【无限画布】摄像机与全景图 · 全景视角 | IC-003 | 无 |
| IC-005 | [IC-005](issues/IC-005.md) | 【无限画布】三维导演台 · 导演台取景 | IC-003 | 无 |
| IC-011 | [IC-011](issues/IC-011.md) | 【无限画布】我的素材与素材库 · 个人素材库与同步 | IC-003、SH-007 | 无 |
| IC-013、IC-013-B | [IC-013](issues/IC-013.md) | 【无限画布】Hypit 导入、媒体检查与编译导出 | MP-003、MP-009、SH-007 | 无 |
| IC-015 | [IC-015](issues/IC-015.md) | 【无限画布】视频复刻 · 独立导入参考片并取帧 | MP-003 | 无 |
| IC-BOARD-CLEAR | [IC-BOARD-CLEAR](issues/IC-BOARD-CLEAR.md) | 清空当前画布并恢复 | IC-002 | 无 |
| IC-BOARD-QUICKADD | [IC-BOARD-QUICKADD](issues/IC-BOARD-QUICKADD.md) | 双击画布空白处创建节点 | IC-003 | 无 |
| IC-NODE-MEDIA-EDIT | [IC-NODE-MEDIA-EDIT](issues/IC-NODE-MEDIA-EDIT.md) | 原位替换节点素材 | IC-002、IC-003 | 无 |
| MP-005 | [MP-005](issues/MP-005.md) | 【平台新增】AI 模型 · 发布模型配置与统一路由 | BASE-007、MP-009、MP-012 | 无 |
| MP-007 | [MP-007](issues/MP-007.md) | 【CY·Studio＋无限画布】视频渲染 · 隔离 Linux 渲染与 Remotion | MP-003、MP-009 | 无 |
| SH-002-P | [SH-002-P](issues/SH-002-P.md) | 【无限画布＋CY·Studio＋即梦自动生成工作台】素材中心 · 浏览器预览与代理视频 | MP-003 | 无 |
| UI-004 | [UI-004](issues/UI-004.md) | 【无限画布】从空白画布到节点创作 | UI-002、IC-001、IC-002、IC-003 | 无 |
| CY-001 | [CY-001](issues/CY-001.md) | 【CY·Studio】工程剪辑 · 时间线与工程修订 | SH-001、SH-002-P | 无 |
| CY-007、CY-007-B | [CY-007](issues/CY-007.md) | 【CY·Studio】取帧批注、版本化改片与撤销 | FRAME-03 | CY-006 |
| CY-REMOTION | [CY-REMOTION](issues/CY-REMOTION.md) | 【CY·Studio】Remotion 受控预览与自动渲染 | MP-007、ENG-RIGHTS | 无 |
| IC-003-B、IC-003-C | [IC-003-B](issues/IC-003-B.md) | 【无限画布】波形、蒙版、裁剪与取帧生成节点 | IC-003、SH-002-P | 无 |
| IC-017 | [IC-017](issues/IC-017.md) | 【无限画布】脚本视频与示例工程 · 脚本视频与示例副本 | MP-007、SH-006、SH-007 | 无 |
| IC-ARCHIVE-MULTI | [IC-ARCHIVE-MULTI](issues/IC-ARCHIVE-MULTI.md) | 多选画布导出 ZIP 并导回 | IC-001-B | 无 |
| IC-CLIPBOARD | [IC-CLIPBOARD](issues/IC-CLIPBOARD.md) | 【无限画布】同一画布成组复制粘贴 | UI-004 | 无 |
| IC-DIR/09 | [IC-DIR-ASSET](issues/IC-DIR-ASSET.md) | 【无限画布】个人三维模型跨项目复用 | IC-005、IC-011 | 无 |
| IC-DIR/06、IC-DIR/07 | [IC-DIR-OBJECT](issues/IC-DIR-OBJECT.md) | 【无限画布】几何体占位和场景对象管理 | IC-005 | 无 |
| IC-DIR/14 | [IC-DIR-SAVE](issues/IC-DIR-SAVE.md) | 【无限画布】导演台自动保存与断网恢复 | IC-005、ENG-OFF | 无 |
| IC-DIR/04、IC-DIR/08 | [IC-DIR-SCENE](issues/IC-DIR-SCENE.md) | 【无限画布】全景背景和干净取景 | IC-004、IC-005 | 无 |
| IC-DIR/01、IC-DIR/02、IC-DIR/15 | [IC-DIR-VIEW](issues/IC-DIR-VIEW.md) | 【无限画布】直接操控视角、机位注视与构图辅助 | IC-005 | 无 |
| IC-GLB | [IC-GLB](issues/IC-GLB.md) | 【无限画布】公司内部网站多人使用原版骨骼人偶 | IC-005 | 无 |
| IC-HYPIT-DOWNLOAD | [IC-HYPIT-DOWNLOAD](issues/IC-HYPIT-DOWNLOAD.md) | 通过正式网站下载助手生成的 Hypit 成片 | IC-013、SH-007 | 无 |
| IC-PANORAMA-FULLSCREEN | [IC-PANORAMA-FULLSCREEN](issues/IC-PANORAMA-FULLSCREEN.md) | 全景沉浸查看与退出 | IC-004 | 无 |
| MP-005-D | [MP-005-D](issues/MP-005-D.md) | 【平台新增】AI 模型 · 云深度请求与回片 | MP-005 | 无 |
| MP-005-I | [MP-005-I](issues/MP-005-I.md) | 【平台新增】AI 模型 · 图片、视频与工作流任务 | MP-005 | 无 |
| MP-005-L、MP-005-O | [MP-005-L](issues/MP-005-L.md) | 【平台新增】百炼文本、视觉、工具与字幕识别 | MP-005 | 无 |
| MP-005-S | [MP-005-S](issues/MP-005-S.md) | 【平台新增】AI 模型 · 火山 Seedance 直连接口 | MP-005 | 无 |
| MP-006 | [MP-006](issues/MP-006.md) | 【平台新增】语音处理 · 文件转写与时间轴 | MP-003、MP-005 | 无 |
| MP-006-R | [MP-006-R](issues/MP-006-R.md) | 【平台新增】语音处理 · 实时转写 | MP-005 | 无 |
| MP-006-T | [MP-006-T](issues/MP-006-T.md) | 【平台新增】语音处理 · 百炼语音合成 | MP-005 | 无 |
| MP-006-V | [MP-006-V](issues/MP-006-V.md) | 【平台新增】语音处理 · 人声区间、静音与语速 | MP-003、MP-005 | 无 |
| MP-CNY | [MP-CNY](issues/MP-CNY.md) | 双仓人民币金额契约与历史账本迁移 | MP-005 | 无 |
| SH-004 | [SH-004](issues/SH-004.md) | 【无限画布＋CY·Studio＋即梦自动生成工作台】模型接入 · 网页配置模型与回退 | MP-005 | 无 |
| SH-LIB-FOUNDATION | [SH-LIB-FOUNDATION](issues/SH-LIB-FOUNDATION.md) | 统一素材目录与旧资产兼容迁移 | BASE-005、IC-011 | 无 |
| CY-001-B | [CY-001-B](issues/CY-001-B.md) | 【CY·Studio】工程剪辑 · 按停顿剪辑口播 | CY-001、MP-006-V | 无 |
| CY-003 | [CY-003](issues/CY-003.md) | 【CY·Studio】代码动画 · 动画配方预览与渲染 | CY-001、MP-007、SH-006 | 无 |
| CY-004、CY-004-B | [CY-004](issues/CY-004.md) | 【CY·Studio】原片配稿与缺稿转写 | MP-006、SH-004 | 无 |
| CY-005 | [CY-005](issues/CY-005.md) | 【CY·Studio】参考片研究与风格提案 · 参考片分析与无参考提案 | MP-003、MP-005-L、SH-004 | 无 |
| CY-013 | [CY-013](issues/CY-013.md) | 【CY·Studio】原稿校对与截图插入 · 原稿校对与定时插图 | CY-001 | 无 |
| CY-014 | [CY-014](issues/CY-014.md) | 【CY·Studio】动作音效与配乐 · 动作音效与配乐混音 | CY-001 | 无 |
| CY-016 | [CY-016](issues/CY-016.md) | 【CY·Studio】成片、字幕与工程交接 · 成片、字幕与工程交接 | CY-001、SH-007 | 无 |
| CY-PREVIEW-NAV | [CY-PREVIEW-NAV](issues/CY-PREVIEW-NAV.md) | 镜头定位和全屏预览 | CY-001 | 无 |
| ENG-COS | [ENG-COS](issues/ENG-COS.md) | 【平台新增】腾讯云 COS 适配与双仓隔离联调 | BASE-005、ENG-ENV | 无 |
| IC-006 | [IC-006](issues/IC-006.md) | 【无限画布】图片工作流 · 批量运行图片工作流 | IC-003、MP-005-I、SH-004、SH-005、SH-006 | 无 |
| IC-007 | [IC-007](issues/IC-007.md) | 【无限画布】AI 图片创作 · 按提示与参考图生成 | MP-005-I、SH-004 | 无 |
| IC-008 | [IC-008](issues/IC-008.md) | 【无限画布】AI 视频创作 · 按能力生成视频 | MP-005-I、SH-004 | 无 |
| IC-010 | [IC-010](issues/IC-010.md) | 【无限画布】画布助手与工具调用 · 助手受控操作画布 | IC-003、MP-005-L、SH-004 | 无 |
| IC-012 | [IC-012](issues/IC-012.md) | 【无限画布】账号与管理后台 · 管理画布账号和设置 | PL-004、SH-004 | 无 |
| MP-007-P、IC-014 | [IC-014](issues/IC-014.md) | 【无限画布】Popost 场景渲染与打包 | MP-006-T、MP-007、SH-004、SH-007 | 无 |
| MP-008、IC-016 | [IC-016](issues/IC-016.md) | 【无限画布】云深度结果、轨迹与画布回写 | IC-003、IC-015、MP-005-D、SH-004 | 无 |
| IC-CLIPBOARD-CROSS | [IC-CLIPBOARD-CROSS](issues/IC-CLIPBOARD-CROSS.md) | 【无限画布】跨画布节点复制粘贴 | IC-CLIPBOARD | 无 |
| IC-DELETE-SCOPE | [IC-DELETE-SCOPE](issues/IC-DELETE-SCOPE.md) | 确认后删除选中或全部画布 | IC-001、IC-ARCHIVE-MULTI | 无 |
| IC-DIR/05 | [IC-DIR-CROWD](issues/IC-DIR-CROWD.md) | 【无限画布】群众阵列与单人调整 | IC-DIR-OBJECT | IC-GLB |
| IC-DIR/11、IC-DIR/12 | [IC-DIR-MOTION](issues/IC-DIR-MOTION.md) | 【无限画布】动态分镜时间轴与关键帧 | IC-DIR-VIEW、IC-DIR-OBJECT | 无 |
| IC-DIR/03、IC-DIR/10 | [IC-DIR-SHOT](issues/IC-DIR-SHOT.md) | 【无限画布】环绕取景与截图暂存筛选 | IC-DIR-VIEW | 无 |
| IC-MANIFEST-IMPORT | [IC-MANIFEST-IMPORT](issues/IC-MANIFEST-IMPORT.md) | 正式画布列表回导 JSON 清单 | IC-ARCHIVE-MULTI | 无 |
| IC-NODE-CONFIG | [IC-NODE-CONFIG](issues/IC-NODE-CONFIG.md) | 节点生成模式与音频参数 | IC-003、SH-004 | 无 |
| JM-003、JM-001 | [JM-001](issues/JM-001.md) | 【即梦自动生成工作台】授权模型选择与建立口播任务 | JM-002、SH-004 | 无 |
| JM-004 | [JM-004](issues/JM-004.md) | 【即梦自动生成工作台】语音转写与标点恢复 · 转写、校订与回听 | MP-006、SH-004 | 无 |
| MP-005-C | [MP-005-C](issues/MP-005-C.md) | 【平台新增】AI 模型 · 共享模型目录与作用域隔离 | MP-005、SH-004 | 无 |
| MP-COST | [MP-COST](issues/MP-COST.md) | 模型用量计费与供应商账单对账 | MP-CNY | 无 |
| QA-AI、QA-SPEECH | [QA-AI](issues/QA-AI.md) | 【三个工作台】模型调用、提示词与语音流程一致性 | ENG-ENV、MP-005-I、MP-005-S、MP-006-R | CY-004、IC-015-B、IC-016、JM-013、SH-AI-MODE |
| QA-HOST | [QA-HOST](issues/QA-HOST.md) | 【平台新增】业务服务器切换 | ENG-ENV、SH-007 | 无 |
| QA-RUNTIME、QA-RENDER | [QA-RUNTIME](issues/QA-RUNTIME.md) | 【平台新增】跨仓契约与执行器验收 | ENG-ENV | CY-006、CY-012、IC-013、IC-014、IC-016、JM-010、MP-005-C、MP-005-I、MP-006-R |
| SH-LIB-PRIVATE | [SH-LIB-PRIVATE](issues/SH-LIB-PRIVATE.md) | 个人库保存与跨项目重用 | SH-LIB-FOUNDATION | 无 |
| CY-006 | [CY-006](issues/CY-006.md) | 【CY·Studio】截图与样片审批 · 画面与样片分步审批 | CY-003、CY-005@区间提案、SH-005 | 无 |
| CY-011、CY-011-B | [CY-011](issues/CY-011.md) | 【CY·Studio】图书选稿、对齐与一键或分步出片 | CY-002、CY-003、CY-010、MP-005-L、MP-006、MP-006-T、SH-004、SH-005 | 无 |
| CY-CC0-CATALOG | [CY-CC0-CATALOG](issues/CY-CC0-CATALOG.md) | 【CY·Studio】动作音效 · CC0 联网检索与目录同步 | CY-014 | 无 |
| CY-DATA | [CY-DATA](issues/CY-DATA.md) | 【CY·Studio】发布风格图鉴、模板与声音资源 | DATA-001、CY-009、CY-014 | 无 |
| CY-LAYER-REPLACE | [CY-LAYER-REPLACE](issues/CY-LAYER-REPLACE.md) | 【CY·Studio】工程剪辑 · 按节点与实例分层替换 | CY-001、CY-003 | 无 |
| ENG-EVAL | [ENG-EVAL](issues/ENG-EVAL.md) | 【平台新增】按批次评测 Agent | IC-010@授权工具 | 无 |
| IC-015-B | [IC-015-B](issues/IC-015-B.md) | 【无限画布】视频复刻 · 分镜、替换与复刻导出 | IC-014、IC-015、MP-005-L、MP-006-V | 无 |
| IC-BOARD-PANELS | [IC-BOARD-PANELS](issues/IC-BOARD-PANELS.md) | 侧栏偏好与画布信息显示 | IC-002、IC-012 | 无 |
| IC-DATA | [IC-DATA](issues/IC-DATA.md) | 【无限画布】共享随包画布、创作工程与示例资源 | DATA-001、IC-001-B、IC-014、IC-017 | 无 |
| IC-DIR/13 | [IC-DIR-VIDEO](issues/IC-DIR-VIDEO.md) | 【无限画布】动态分镜 MP4 导出与画布回写 | IC-DIR-MOTION | IC-DIR-SCENE |
| IC-LIB-NODE | [IC-LIB-NODE](issues/IC-LIB-NODE.md) | 画布节点与个人库双向选用 | SH-LIB-PRIVATE、IC-003、SH-MEDIA-SAVE | 无 |
| IC-NODE-PROMPT | [IC-NODE-PROMPT](issues/IC-NODE-PROMPT.md) | 原提示词复制与放大编辑 | IC-003、IC-007 | 无 |
| IC-NODE-WORKFLOW | [IC-NODE-WORKFLOW](issues/IC-NODE-WORKFLOW.md) | 节点绑定已授权工作流 | IC-006、SH-005、IC-NODE-CONFIG | 无 |
| IC-NODE-WRITEBACK | [IC-NODE-WRITEBACK](issues/IC-NODE-WRITEBACK.md) | 生成结果自动写回画布 | IC-003、IC-007、IC-008 | 无 |
| IC-POPOST-SCENES | [IC-POPOST-SCENES](issues/IC-POPOST-SCENES.md) | Popost 文案分镜与镜头排序 | IC-014 | 无 |
| IC-PROMPT-START | [IC-PROMPT-START](issues/IC-PROMPT-START.md) | 首页一句话创建画布并发送给助手 | IC-001、IC-010 | 无 |
| IC-SKILL-SELECT | [IC-SKILL-SELECT](issues/IC-SKILL-SELECT.md) | 助手选择并使用创作技能 | IC-010、SH-004 | 无 |
| IC-VIDEO-DRAFT | [IC-VIDEO-DRAFT](issues/IC-VIDEO-DRAFT.md) | 视频草稿转高清正片 | IC-008、IC-NODE-CONFIG | 无 |
| IC-VIDEO-ELEMENTS | [IC-VIDEO-ELEMENTS](issues/IC-VIDEO-ELEMENTS.md) | 视频元素引用与角色绑定 | IC-008、IC-NODE-CONFIG | 无 |
| IC-VIDEO-FRAMES | [IC-VIDEO-FRAMES](issues/IC-VIDEO-FRAMES.md) | 首尾帧控制与复验 | IC-003、IC-008 | 无 |
| IC-VIDEO-SHOTS | [IC-VIDEO-SHOTS](issues/IC-VIDEO-SHOTS.md) | 多镜头分镜编排 | IC-008、IC-NODE-CONFIG | 无 |
| JM-005 | [JM-005](issues/JM-005.md) | 【即梦自动生成工作台】语速校准与均衡分段 · 语速校准与均衡分段 | JM-001、MP-006-V | 无 |
| JM-013 | [JM-013](issues/JM-013.md) | 【即梦自动生成工作台】语音与片段复核 · 台词、音高和静音复核 | JM-004、MP-006-V | 无 |
| JM-016 | [JM-016](issues/JM-016.md) | 【即梦自动生成工作台】任务回收站 · 任务回收站 | JM-001 | 无 |
| JM-EXEC-CAPABILITY | [JM-EXEC-CAPABILITY](issues/JM-EXEC-CAPABILITY.md) | 预留用户本机执行能力契约 | JM-001、MP-005、BASE-006 | 无 |
| JM-TASK-GROUPS | [JM-TASK-GROUPS](issues/JM-TASK-GROUPS.md) | 按日期浏览任务并记住折叠状态 | JM-001 | 无 |
| MP-DEPTH | [MP-DEPTH](issues/MP-DEPTH.md) | 【无限画布＋中台】逐帧深度云适配与原片时间轴回写 | MP-005-D、IC-016 | 无 |
| MP-SCHEMA | [MP-SCHEMA](issues/MP-SCHEMA.md) | 【平台新增】按模型档案声明工具能力与严格 JSON Schema | MP-005-L、MP-005-C、SH-004 | 无 |
| MP-VAD | [MP-VAD](issues/MP-VAD.md) | 【无限画布＋中台】人声分离、区间检测与复刻配音对齐 | MP-006、IC-014、IC-015 | 无 |
| QA-STORAGE | [QA-STORAGE](issues/QA-STORAGE.md) | 三台 COS 上传与媒体访问 | ENG-COS | 无 |
| QA-TEXT | [QA-TEXT](issues/QA-TEXT.md) | DeepSeek 1214 与 Token 计量 | MP-CNY、MP-COST | 无 |
| SH-FILE-INTAKE | [SH-FILE-INTAKE](issues/SH-FILE-INTAKE.md) | 统一文件上传和逐项重试 | BASE-005、SH-LIB-PRIVATE | 无 |
| SH-LIB-PUBLISH | [SH-LIB-PUBLISH](issues/SH-LIB-PUBLISH.md) | 自行公开和撤回指定版本 | SH-LIB-PRIVATE | 无 |
| CY-008、CY-008-B | [CY-008](issues/CY-008.md) | 【CY·Studio】暂停续作、版本历史与回收 | CY-006 | 无 |
| CY-012、CY-012-B | [CY-012](issues/CY-012.md) | 【CY·Studio】五种图书创作模式与沙箱校验 | CY-009、CY-011 | 无 |
| CY-EDIT-FLOW-AUDIT | [CY-EDIT-FLOW-AUDIT](issues/CY-EDIT-FLOW-AUDIT.md) | 复核提交剪辑后的自动推进流程 | CY-001、CY-006 | 无 |
| JM-006 | [JM-006](issues/JM-006.md) | 【即梦自动生成工作台】连续口播与镜头提示词 · 逐段提示与连续口播 | JM-005 | 无 |
| JM-007 | [JM-007](issues/JM-007.md) | 【即梦自动生成工作台】场景带看与路线规划 · 带看路线与局部优化 | JM-005、MP-005-L | 无 |
| JM-009 | [JM-009](issues/JM-009.md) | 【即梦自动生成工作台】API 费用估算与预算上限 · 费用估算与预算限制 | JM-005 | 无 |
| JM-014 | [JM-014](issues/JM-014.md) | 【即梦自动生成工作台】视频合成与保存 · 合成、换片与下载 | JM-013、SH-007 | 无 |
| QA-REUSE、QA-IC | [QA-IC](issues/QA-IC.md) | 【无限画布】17 项验收与取帧复用 | IC-001-B、IC-002、IC-003-B、IC-004、IC-005、IC-006、IC-007、IC-008、IC-009、IC-010@授权工具、IC-011、IC-012、IC-013、IC-015-B、IC-016、IC-017、QA-FRAME@重开 | 无 |
| SH-AI-MODE | [SH-AI-MODE](issues/SH-AI-MODE.md) | 【三个工作台】工具调用与结构化输出自动兼容 | MP-SCHEMA、IC-010@授权工具 | 无 |
| SH-REF-ENTRY | [SH-REF-ENTRY](issues/SH-REF-ENTRY.md) | 手动导入并共享对标资料 | SH-LIB-PUBLISH、CY-005 | 无 |
| CY-015、CY-015-B | [CY-015](issues/CY-015.md) | 【CY·Studio】批量配对、风格轮换与单条补交 | CY-012 | 无 |
| CY-HISTORY-FULLTEXT | [CY-HISTORY-FULLTEXT](issues/CY-HISTORY-FULLTEXT.md) | 【CY·Studio】成片历史 · 指定版本全文展开 | CY-008 | 无 |
| CY-HISTORY-REOPEN | [CY-HISTORY-REOPEN](issues/CY-HISTORY-REOPEN.md) | 【CY·Studio】暂停续作、版本历史与回收 · 关闭任务重开 | CY-008 | 无 |
| CY-LAYOUT-FRAME | [CY-LAYOUT-FRAME](issues/CY-LAYOUT-FRAME.md) | 【CY·Studio】排版展示帧自动选择与手动调整 | CY-006、CY-007 | 无 |
| CY-REVISION-LOOK | [CY-REVISION-LOOK](issues/CY-REVISION-LOOK.md) | CY 改片配色、字幕、动效和插画调整 | CY-007 | 无 |
| JM-008、JM-008-B | [JM-008](issues/JM-008.md) | 【即梦自动生成工作台】人物、产品与同服装参考 | JM-007 | 无 |
| MP-011、JM-010、JM-010-B | [JM-010](issues/JM-010.md) | 【即梦自动生成工作台】口播和带看分段编排、提交及取回 | JM-006、JM-009、MP-005-S、SH-005 | JM-008 |
| JM-CNY | [JM-CNY](issues/JM-CNY.md) | 即梦 API 人民币预算与网页积分隔离 | MP-CNY、JM-009 | MP-COST |
| JM-WATERMARK | [JM-WATERMARK](issues/JM-WATERMARK.md) | 【即梦自动生成工作台】保留渠道水印完成合成与下载 | JM-014 | 无 |
| SH-REF-ANALYZE | [SH-REF-ANALYZE](issues/SH-REF-ANALYZE.md) | 用已选对标资料生成创作建议 | SH-REF-ENTRY、SH-004、CY-011 | 无 |
| SH-REF-BATCH | [SH-REF-BATCH](issues/SH-REF-BATCH.md) | 批量导入对标资料 | SH-REF-ENTRY | 无 |
| UI-005 | [UI-005](issues/UI-005.md) | 【CY·Studio】模块首页与剪辑操作 | UI-002、CY-002、CY-007 | 无 |
| CY-BATCH-LIMIT | [CY-BATCH-LIMIT](issues/CY-BATCH-LIMIT.md) | 查看并选择制作并发 | CY-015 | 无 |
| CY-BATCH-QUEUE | [CY-BATCH-QUEUE](issues/CY-BATCH-QUEUE.md) | 按批查看并取消排队项 | CY-015 | 无 |
| CY-REVISION-CHAT-AUDIT | [CY-REVISION-CHAT-AUDIT](issues/CY-REVISION-CHAT-AUDIT.md) | 复核连续自然语言改片 | CY-007、CY-REVISION-LOOK | 无 |
| JM-DATA | [JM-DATA](issues/JM-DATA.md) | 【即梦自动生成工作台】发布服装、场景与带看预设 | DATA-001、JM-007、JM-008 | 无 |
| MP-VIDEO-PRICE | [MP-VIDEO-PRICE](issues/MP-VIDEO-PRICE.md) | 【三个工作台】视频生成缺价可提交与后续对账 | MP-COST、JM-CNY | 无 |
| QA-CHANNEL | [QA-CHANNEL](issues/QA-CHANNEL.md) | 生成渠道、成品与人民币账单 | MP-COST、QA-AI | 无 |
| QA-CY | [QA-CY](issues/QA-CY.md) | 【CY·Studio】16 项独立验收 | CY-001-B、CY-004、CY-007、CY-008、CY-013、CY-014、CY-015、CY-016、QA-FRAME@重开 | 无 |
| QA-LOAD | [QA-LOAD](issues/QA-LOAD.md) | 【平台新增】容量与性能 | CY-015、ENG-CACHE、IC-016、QA-HOST | 无 |
| SH-LIB-PICK | [SH-LIB-PICK](issues/SH-LIB-PICK.md) | 三个工作台选用同一份素材 | SH-LIB-PUBLISH、CY-002、JM-008、IC-003、SH-002-P | 无 |
| JM-011、JM-012 | [JM-011](issues/JM-011.md) | 【即梦自动生成工作台】停止、恢复与单段重做 | JM-010 | 无 |
| JM-015、JM-015-B | [JM-015](issues/JM-015.md) | 【即梦自动生成工作台】草稿、模板复用与复制换装 | JM-010、JM-014 | 无 |
| QA-APP、QA-ACCESS | [QA-APP](issues/QA-APP.md) | 【三个工作台】应用与工作台隔离 | CY-006、ENG-ENV、IC-006、JM-010 | 无 |
| JM-PROGRESS | [JM-PROGRESS](issues/JM-PROGRESS.md) | 【即梦自动生成工作台】视频生成进度自动更新与返回恢复 | JM-011 | 无 |
| QA-JM | [QA-JM](issues/QA-JM.md) | 【即梦自动生成工作台】16 项独立验收 | ENG-ENV、JM-011、JM-015、JM-016 | MP-VIDEO-PRICE、JM-WATERMARK、JM-PROGRESS |
| QA-RECOVERY | [QA-RECOVERY](issues/QA-RECOVERY.md) | 【平台新增】稳定性与灾备 | CY-006、ENG-OFF、JM-011、QA-HOST | 无 |
| QA-RELEASE | [QA-RELEASE](issues/QA-RELEASE.md) | 双仓锁版、运行核验与回退 | QA-HOST、QA-RUNTIME | QA-TEXT、QA-CHANNEL、QA-STORAGE、QA-ORIGINAL、QA-PROD-ACCESS、QA-FLOW、QA-PERF |
| QA-SEC | [QA-SEC](issues/QA-SEC.md) | 【平台新增】安全与审计 | ENG-EVAL、QA-APP、QA-RUNTIME@核心 | 无 |
| QA-SHARED | [QA-SHARED](issues/QA-SHARED.md) | 【三个工作台】共用能力与独立运行 | ENG-OFF、QA-APP、QA-CY、QA-IC | QA-JM |
| UI-006 | [UI-006](issues/UI-006.md) | 【即梦自动生成工作台】任务侧栏与口播制作 | UI-002、JM-001、JM-011 | 无 |
| QA-ORIGINAL | [QA-ORIGINAL](issues/QA-ORIGINAL.md) | 原始数据、缺件与恢复 | DATA-001、QA-RECOVERY | 无 |
| QA-PERF | [QA-PERF](issues/QA-PERF.md) | 性能优化、压测与故障恢复 | QA-LOAD、QA-RECOVERY | 无 |
| QA-PROD-ACCESS | [QA-PROD-ACCESS](issues/QA-PROD-ACCESS.md) | 四角色与跨账号隔离 | SH-ROLES、QA-SEC | 无 |
| UI-UX-ALL | [UI-UX-ALL](issues/UI-UX-ALL.md) | 全站创作与管理界面补齐 | UI-002、UI-003、UI-004、UI-005、UI-006、QA-UX | 无 |
| QA-FLOW | [QA-FLOW](issues/QA-FLOW.md) | 三台核心流程与缺陷复测 | QA-IC、QA-CY、QA-JM | 无 |
| QA-FINAL | [QA-FINAL](issues/QA-FINAL.md) | 【平台新增】全系统交付评审 | ENG-COS、ENG-RIGHTS、QA-AI、QA-APP、QA-CY、QA-FRAME、QA-HOST、QA-IC、QA-JM、QA-LOAD、QA-RECOVERY、QA-RUNTIME、QA-SEC、QA-SHARED、UI-001、UI-003、UI-004、UI-005、UI-006 | IC-DATA、CY-DATA、JM-DATA、QA-PARITY、JM-CNY、QA-UX、IC-GLB、IC-DIR-SHOT、IC-DIR-SCENE、IC-DIR-CROWD、IC-DIR-ASSET、IC-DIR-VIDEO、IC-DIR-SAVE、IC-CLIPBOARD、CY-LAYOUT-FRAME、IC-010、CY-005、UI-UX-ALL、QA-RELEASE、CY-CC0-CATALOG、IC-CLIPBOARD-CROSS、CY-REMOTION、CY-LAYER-REPLACE、CY-HISTORY-REOPEN、CY-HISTORY-FULLTEXT、SH-LIB-FOUNDATION、SH-LIB-PRIVATE、SH-LIB-PUBLISH、SH-FILE-INTAKE、SH-MEDIA-SAVE、CY-FOLDER-PICK、IC-LIB-NODE、SH-LIB-PICK、SH-REF-ENTRY、SH-REF-BATCH、SH-REF-ANALYZE、IC-ARCHIVE-MULTI、IC-DELETE-SCOPE、IC-BOARD-CLEAR、IC-BOARD-PANELS、IC-BOARD-QUICKADD、IC-SKILL-SELECT、CY-PREVIEW-NAV、CY-BATCH-QUEUE、CY-BATCH-LIMIT、JM-TASK-GROUPS、JM-EXEC-CAPABILITY、IC-NODE-WRITEBACK、IC-NODE-MEDIA-EDIT、IC-NODE-PROMPT、IC-NODE-CONFIG、IC-VIDEO-DRAFT、IC-VIDEO-SHOTS、IC-VIDEO-ELEMENTS、IC-VIDEO-FRAMES、IC-NODE-WORKFLOW、IC-PANORAMA-FULLSCREEN、CY-REVISION-LOOK、IC-POPOST-SCENES、IC-MANIFEST-IMPORT、PL-HISTORY-IMPORT、CY-BOOK-SETTINGS、IC-PROMPT-START、IC-HYPIT-DOWNLOAD、CY-EDIT-FLOW-AUDIT、CY-REVISION-CHAT-AUDIT、ENG-API-INTEGRATION |
