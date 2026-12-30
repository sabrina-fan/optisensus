# 32 张增量票本地验收索引

业务组合版本 `1b703cdb60263ca6bd0a81dac12f1009f3f9a894`。中台组合版本 `13cf8c5743751bd7cd9ef8530925f1264513b521`。本地合成数据与隔离联验，未推送、部署或使用生产凭据。

## 逐票核对

点工单看前置条件和范围，点证据看命令、结果和截图。用 `git diff 提交^ 提交 --name-status` 查看单次修改，用 `git merge-base --is-ancestor 提交 feature/sunwentong` 核对归属。按批次列出实际合流点，后续证据提交随主线保留。

|工单|负责人|实现与复验提交|合入批次|离线核验|
|---|---|---|---|---|
|[SH-LIB-FOUNDATION](../issues/SH-LIB-FOUNDATION.md)|t1g3|`7edc5e8a4`|`5c364d22a`|[旧库按原权限读取，失权后不再沿用旧目录](SH-LIB-FOUNDATION.md)|
|[SH-LIB-PRIVATE](../issues/SH-LIB-PRIVATE.md)|t1g3|`e56dfdea8`|`5c364d22a`|[本人保存和另存分离，项目独立副本保留](SH-LIB-PRIVATE.md)|
|[SH-LIB-PUBLISH](../issues/SH-LIB-PUBLISH.md)|t1g3|`f14a48ebe`|`e16fe146e`|[撤回停止新授权，已签链接按期失效](SH-LIB-PUBLISH.md)|
|[SH-FILE-INTAKE](../issues/SH-FILE-INTAKE.md)|t1g4|`d6388552e`|`5c364d22a`|[混选、分片续传、断回执和切号](SH-FILE-INTAKE.md)|
|[SH-MEDIA-SAVE](../issues/SH-MEDIA-SAVE.md)|t1g4|`928ccb78c`|`5c364d22a`|[三台媒体保存，重试不重复上传](SH-MEDIA-SAVE.md)|
|[CY-FOLDER-PICK](../issues/CY-FOLDER-PICK.md)|t1g0|`e88f13230`|`31f49e006`|[本地目录授权、重扫与解除](CY-FOLDER-PICK.md)|
|[IC-LIB-NODE](../issues/IC-LIB-NODE.md)|t1g1|`00db7b58d`|`e16fe146e`|[固定版本跨画布复用，旧来源不明拒绝新增授权](IC-LIB-NODE.md)|
|[SH-LIB-PICK](../issues/SH-LIB-PICK.md)|t1g0|`a8c9eb2ef`|`e16fe146e`|[三台按用途选用，重开保留项目版本](SH-LIB-PICK.md)|
|[SH-REF-ENTRY](../issues/SH-REF-ENTRY.md)|t1g5|`d5611e6ec`|`e16fe146e`|[本人资料、公开摘要与撤回隔离](SH-REF-ENTRY.md)|
|[SH-REF-BATCH](../issues/SH-REF-BATCH.md)|t1fy|`c333ab1b2`|`e16fe146e`|[三种格式离线预览、逐项登记和重试](SH-REF-BATCH.md)|
|[SH-REF-ANALYZE](../issues/SH-REF-ANALYZE.md)|t1g8|`7778f6b3e`|`e16fe146e`|[本人授权版本、计量回查和建议稿编辑](SH-REF-ANALYZE.md)|
|[IC-ARCHIVE-MULTI](../issues/IC-ARCHIVE-MULTI.md)|t1g1|`8c6963457` `950380fdf` `8f8ff4480`|`31f49e006`|[多选 ZIP 导出与取件后失权阻断](IC-ARCHIVE-MULTI.md)|
|[IC-DELETE-SCOPE](../issues/IC-DELETE-SCOPE.md)|t1g1|`7dc3eabc3` `62b13ea89`|`31f49e006`|[按选中范围删除，保留未选内容](IC-DELETE-SCOPE.md)|
|[IC-BOARD-CLEAR](../issues/IC-BOARD-CLEAR.md)|t1g2|`c40eb68ff` `8aaf90324`|`31f49e006`|[清空操作及恢复](IC-BOARD-CLEAR.md)|
|[IC-BOARD-PANELS](../issues/IC-BOARD-PANELS.md)|t1g2|`de235e4e3` `facdeffc2`|`31f49e006`|[面板切换与画布操作](IC-BOARD-PANELS.md)|
|[IC-BOARD-QUICKADD](../issues/IC-BOARD-QUICKADD.md)|t1g2|`6bbdc4300` `3f64e40b4`|`31f49e006`|[双击创建和原有操作共存](IC-BOARD-QUICKADD.md)|
|[IC-SKILL-SELECT](../issues/IC-SKILL-SELECT.md)|t1g8|`823774554` `f2d8c3142`|`8d2329a37`|[技能混选、移除、上限和撤权](IC-SKILL-SELECT.md)|
|[CY-PREVIEW-NAV](../issues/CY-PREVIEW-NAV.md)|t1g5|`4afca39b9`|`31f49e006`|[全屏、键盘焦点、解码帧与零新增修订](CY-PREVIEW-NAV.md)|
|[CY-BATCH-QUEUE](../issues/CY-BATCH-QUEUE.md)|t1g6|`81ac4d50f`|`8d2329a37`|[排队项取消与断网后重试](CY-BATCH-QUEUE.md)|
|[CY-BATCH-LIMIT](../issues/CY-BATCH-LIMIT.md)|t1g6|`958f9a124`|`8d2329a37`|[请求并发上限和实际执行并发](CY-BATCH-LIMIT.md)|
|[JM-TASK-GROUPS](../issues/JM-TASK-GROUPS.md)|t1fy|`1a7a918ad` `a2f3014d1`|`31f49e006`|[按日期分组并重开原任务](JM-TASK-GROUPS.md)|
|[JM-EXEC-CAPABILITY](../issues/JM-EXEC-CAPABILITY.md)|t1g9|`04435de54`|`31f49e006`|[受管渠道与内存契约，本机执行未开放](JM-EXEC-CAPABILITY.md)|
|[IC-NODE-WRITEBACK](../issues/IC-NODE-WRITEBACK.md)|t1gb|`0fe31ed8a` `a1e5e94b6`|`5c364d22a`|[原单恢复、分张结果与连线去重](IC-NODE-WRITEBACK.md)|
|[IC-NODE-MEDIA-EDIT](../issues/IC-NODE-MEDIA-EDIT.md)|t1gb|`d16984759` `2d6065bcd`|`5c364d22a`|[原位编辑、版本与撤权](IC-NODE-MEDIA-EDIT.md)|
|[IC-NODE-PROMPT](../issues/IC-NODE-PROMPT.md)|t1gb|`5c364d22a` `b96504775` `71da793a7` `4358f829b`|`5c364d22a`|[原文复制、编辑与撤权后剪贴板保护](IC-NODE-PROMPT.md)|
|[IC-NODE-CONFIG](../issues/IC-NODE-CONFIG.md)|t1g7|`7439c7c0e` `39a5ae524` `67e99b2e9`|`31f49e006`|[配置恢复和视频另开编辑](IC-NODE-CONFIG.md)|
|[IC-VIDEO-DRAFT](../issues/IC-VIDEO-DRAFT.md)|t1g7|`1d664219f`|`1b703cdb6`|[绑定原草稿固定版本转正，过期拒绝](IC-VIDEO-DRAFT.md)|
|[IC-VIDEO-SHOTS](../issues/IC-VIDEO-SHOTS.md)|t1g7|`91b486dac`|`1b703cdb6`|[按序提交分镜，校验总时长](IC-VIDEO-SHOTS.md)|
|[IC-VIDEO-ELEMENTS](../issues/IC-VIDEO-ELEMENTS.md)|t1g7|`b769d89ad`|`1b703cdb6`|[角色、授权样本与按实际媒体类别计价](IC-VIDEO-ELEMENTS.md)|
|[IC-VIDEO-FRAMES](../issues/IC-VIDEO-FRAMES.md)|t1g7|`98f2a28ea` `2c928e0d1`|`31f49e006`|[首尾帧重开与授权检查](IC-VIDEO-FRAMES.md)|
|[IC-NODE-WORKFLOW](../issues/IC-NODE-WORKFLOW.md)|t1g9|`673d9fc38`|`5c364d22a`|[按发布版本预检，拒绝时不预留](IC-NODE-WORKFLOW.md)|
|[IC-PANORAMA-FULLSCREEN](../issues/IC-PANORAMA-FULLSCREEN.md)|t1fz|`275c5d901` `a23a9832a`|`31f49e006`|[全景全屏与退出恢复](IC-PANORAMA-FULLSCREEN.md)|

## 单列的反查补票

[CY-REVISION-LOOK](CY-REVISION-LOOK.md) 由 t1gc 复核字幕、独立插画和原音轨。[IC-POPOST-SCENES](IC-POPOST-SCENES.md) 由 t1fz 复核确认重拆、重排和成片帧序。两票均在 `8d2329a37` 合入，不计入上表。

## 分批复验

在业务集成树运行 `pnpm affected --plan`、`pnpm affected` 和受影响检查。下表列该树 `.cache/verify/<运行编号>/run.log` 的记录。浏览器和 HTTP 分项日志在同树 `.cache/parity-<批次目录>/`，各票证据另附复跑命令。日志属本地缓存。

|批次目录|增量|主线版本|运行编号|组合核验|
|---|---:|---|---|---|
|first|12|`31f49e006`|`c679290737d745dd95e7956d08b83132`|宿主 8 项与补验 2 项。归档正式页另在 `8c6963457` 补验 5 项，签收记录见 `ddb5fcb9d`|
|second|3|`8d2329a37`|`a0e0aea0103249caa70014a892e4cd96`|助手 1 项，CY 批次与改片 3 项|
|third|8|`5c364d22a`|`0e391bf76a6640278e1d7b9f923774ab`|上传、工作流、回写、媒体、提示词与视频编辑 13 项|
|fourth|6|`e16fe146e`|`3da30414d6154c3bae7f608b24004d2e`|素材 11 项、对标 10 项，容器覆盖 3 个模块读写和 30 次越权拒绝|
|video|3|`1b703cdb6`|`a76f6e3589c549479527af31b6b08e1f`|545 项契约及工具测试、84 项 Python、4 项迁移浏览器，另有 19 项相邻交互和 3 项写回回归|

- 画布增版曾清空生成表单与回执。`59bff3286` 后本次结果一次写回，查询原单不增版，后续编辑再增版。切号后迟到回执无法恢复私有面板。
- 初版直接更新契约触发 60 项错误、2 项警告。保留 0.8 原文，独立登记 0.9。用 `ARCH_BASE=e16fe146e pnpm contract:breaking` 检查原契约，用 `pnpm quality:pair` 核对两仓 11 份契约与缺陷索引。新增路径及签名见 [MP-005](../../../contracts/mp-005/README.md)。
- 两版签名回环使用测试适配器和 115 次本地请求。拒绝旧路径夹带新版控制和版本声明错配。四笔合成订单各生成一笔用量、成本和账单，重复记账不增量。旧价回归曾因夹具错版先报 400，修正后按原价目版本报 409，原单重放未重复派单。中台仓库的 `platform:verify` 脚本 覆盖 SDK 34、数据库 80、API 1281、Worker 162 和运行验收 11 项。
- `pnpm formal` 的 66 个输入与业务组合版一致。单键模型核对 96 个状态和 230 步，守恒、单次受理、撤权后不再签发等规则成立。保留盲重投和撤权后签发的反例。模型不涵盖供应商真实执行。
- `pnpm migration:gate IC-008` 通过 9 个登记样例。按同次结果对关联的 27 个编号调用项目原有 `gate(rows, id)`，25 组通过。工作流涉及的 IC-006 和对标分析涉及的 CY-011 缺原版回放。全局 71/78，另有 JM-005 未回放和 CY-017～020 待定。未运行原版。
- 架构可维护性提醒为零，新增重复率 3.38% 超过建议值。共享 API 盘点 1234 项操作，保留 23 个缺口。正式页支持 ZIP 回导，按媒体摘要回导选中清单仅在独立 HTML 验证。设备、系统原生目录选择、生产渠道和真实扣费未验。性能独立报告仍有高并发超限，本次未签收容量或发布。

## 回退边界

保留用户数据、已写入的资产及独立持有、账本和任务回执。先关闭新增操作并查清在途原单，再按依赖倒序回退调用方。视频默认 0.8，0.9 需要显式配置和签名声明，不自动降级重投。真实视频控制能力保持关闭。若回退中台，先确认客户端停止发送 0.9 并完成原单核查。旧版无法管理新增字段时保留已发布配置，不覆盖。数据库新增结构保留，禁止按日期或版本直接删除数据。
