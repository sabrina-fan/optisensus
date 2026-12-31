<!-- 由 python3 docs/check_tickets.py --write 生成，请修改 issues 中的执行票。 -->
# 全量开发顺序

[执行规则与提示词](guide.md) · [唯一归属](ownership.md) · [功能覆盖](coverage.md) · [开发待办](../../docs/to-do-list.md)

197 张执行票，其中开发与准备 174 张、验收 23 张。另有 8 项暂不纳入当前交付。按最早开工批次排列，实际以各票前置及签收条件为准。

## 开发顺序

| 批次 | 基础与共用 | 无限画布 | CY·Studio | 即梦 | 验收 |
|---|---|---|---|---|---|
| 1 | [BASE-001](issues/BASE-001.md)、[ENG-API-INTEGRATION](issues/ENG-API-INTEGRATION.md)、[ENG-RIGHTS](issues/ENG-RIGHTS.md) | — | [FRAME-01](issues/FRAME-01.md) | — | [QA-PARITY](issues/QA-PARITY.md)、[QA-UX](issues/QA-UX.md) |
| 2 | [BASE-002](issues/BASE-002.md) | — | [FRAME-02](issues/FRAME-02.md) | — | — |
| 3 | [BASE-003](issues/BASE-003.md) | — | — | — | — |
| 4 | [BASE-004](issues/BASE-004.md)、[SH-ROLES](issues/SH-ROLES.md) | — | — | — | — |
| 5 | [BASE-005](issues/BASE-005.md)、[PL-004](issues/PL-004.md)、[SH-001](issues/SH-001.md)、[UI-001](issues/UI-001.md) | — | — | — | — |
| 6 | [BASE-006](issues/BASE-006.md)、[PL-006](issues/PL-006.md)、[SH-006](issues/SH-006.md)、[SH-007](issues/SH-007.md)、[UI-002](issues/UI-002.md) | [IC-001](issues/IC-001.md) | [CY-002](issues/CY-002.md)、[CY-010](issues/CY-010.md) | — | — |
| 7 | [BASE-007](issues/BASE-007.md)、[DATA-001](issues/DATA-001.md)、[ENG-OFF](issues/ENG-OFF.md)、[MP-003](issues/MP-003.md)、[MP-009](issues/MP-009.md)、[MP-012](issues/MP-012.md)、[PL-HISTORY-IMPORT](issues/PL-HISTORY-IMPORT.md)、[SH-005](issues/SH-005.md)、[SH-MEDIA-SAVE](issues/SH-MEDIA-SAVE.md)、[UI-003](issues/UI-003.md) | [IC-002](issues/IC-002.md)、[IC-003](issues/IC-003.md)、[IC-009](issues/IC-009.md) | [CY-009](issues/CY-009.md)、[CY-BOOK-SETTINGS](issues/CY-BOOK-SETTINGS.md)、[CY-FOLDER-PICK](issues/CY-FOLDER-PICK.md) | [JM-002](issues/JM-002.md) | — |
| 8 | [BASE-008](issues/BASE-008.md)、[ENG-CACHE](issues/ENG-CACHE.md)、[MP-005](issues/MP-005.md)、[MP-007](issues/MP-007.md)、[SH-002-P](issues/SH-002-P.md)、[UI-004](issues/UI-004.md) | [IC-001-B](issues/IC-001-B.md)、[IC-004](issues/IC-004.md)、[IC-005](issues/IC-005.md)、[IC-011](issues/IC-011.md)、[IC-013](issues/IC-013.md)、[IC-015](issues/IC-015.md)、[IC-BOARD-CLEAR](issues/IC-BOARD-CLEAR.md)、[IC-BOARD-QUICKADD](issues/IC-BOARD-QUICKADD.md)、[IC-NODE-MEDIA-EDIT](issues/IC-NODE-MEDIA-EDIT.md) | [FRAME-03](issues/FRAME-03.md)、[FRAME-04](issues/FRAME-04.md) | — | — |
| 9 | [ENG-ENV](issues/ENG-ENV.md)、[MP-005-D](issues/MP-005-D.md)、[MP-005-I](issues/MP-005-I.md)、[MP-005-L](issues/MP-005-L.md)、[MP-005-S](issues/MP-005-S.md)、[MP-006](issues/MP-006.md)、[MP-006-R](issues/MP-006-R.md)、[MP-006-T](issues/MP-006-T.md)、[MP-006-V](issues/MP-006-V.md)、[MP-CNY](issues/MP-CNY.md)、[SH-004](issues/SH-004.md)、[SH-LIB-FOUNDATION](issues/SH-LIB-FOUNDATION.md) | [IC-003-B](issues/IC-003-B.md)、[IC-017](issues/IC-017.md)、[IC-ARCHIVE-MULTI](issues/IC-ARCHIVE-MULTI.md)、[IC-CLIPBOARD](issues/IC-CLIPBOARD.md)、[IC-DIR-ASSET](issues/IC-DIR-ASSET.md)、[IC-DIR-OBJECT](issues/IC-DIR-OBJECT.md)、[IC-DIR-SAVE](issues/IC-DIR-SAVE.md)、[IC-DIR-SCENE](issues/IC-DIR-SCENE.md)、[IC-DIR-VIEW](issues/IC-DIR-VIEW.md)、[IC-GLB](issues/IC-GLB.md)、[IC-HYPIT-DOWNLOAD](issues/IC-HYPIT-DOWNLOAD.md)、[IC-PANORAMA-FULLSCREEN](issues/IC-PANORAMA-FULLSCREEN.md) | [CY-001](issues/CY-001.md)、[CY-007](issues/CY-007.md)、[CY-REMOTION](issues/CY-REMOTION.md)、[FRAME-05](issues/FRAME-05.md) | — | — |
| 10 | [ENG-COS](issues/ENG-COS.md)、[MP-005-C](issues/MP-005-C.md)、[MP-COST](issues/MP-COST.md)、[SH-LIB-PRIVATE](issues/SH-LIB-PRIVATE.md) | [IC-006](issues/IC-006.md)、[IC-007](issues/IC-007.md)、[IC-008](issues/IC-008.md)、[IC-010](issues/IC-010.md)、[IC-012](issues/IC-012.md)、[IC-014](issues/IC-014.md)、[IC-016](issues/IC-016.md)、[IC-CLIPBOARD-CROSS](issues/IC-CLIPBOARD-CROSS.md)、[IC-DELETE-SCOPE](issues/IC-DELETE-SCOPE.md)、[IC-DIR-CROWD](issues/IC-DIR-CROWD.md)、[IC-DIR-MOTION](issues/IC-DIR-MOTION.md)、[IC-DIR-SHOT](issues/IC-DIR-SHOT.md)、[IC-MANIFEST-IMPORT](issues/IC-MANIFEST-IMPORT.md)、[IC-NODE-CONFIG](issues/IC-NODE-CONFIG.md) | [CY-001-B](issues/CY-001-B.md)、[CY-003](issues/CY-003.md)、[CY-004](issues/CY-004.md)、[CY-005](issues/CY-005.md)、[CY-013](issues/CY-013.md)、[CY-014](issues/CY-014.md)、[CY-016](issues/CY-016.md)、[CY-PREVIEW-NAV](issues/CY-PREVIEW-NAV.md) | [JM-001](issues/JM-001.md)、[JM-004](issues/JM-004.md) | [QA-AI](issues/QA-AI.md)、[QA-FRAME](issues/QA-FRAME.md)、[QA-HOST](issues/QA-HOST.md)、[QA-RUNTIME](issues/QA-RUNTIME.md) |
| 11 | [ENG-EVAL](issues/ENG-EVAL.md)、[MP-DEPTH](issues/MP-DEPTH.md)、[MP-SCHEMA](issues/MP-SCHEMA.md)、[MP-VAD](issues/MP-VAD.md)、[SH-FILE-INTAKE](issues/SH-FILE-INTAKE.md)、[SH-LIB-PUBLISH](issues/SH-LIB-PUBLISH.md) | [IC-015-B](issues/IC-015-B.md)、[IC-BOARD-PANELS](issues/IC-BOARD-PANELS.md)、[IC-DATA](issues/IC-DATA.md)、[IC-DIR-VIDEO](issues/IC-DIR-VIDEO.md)、[IC-LIB-NODE](issues/IC-LIB-NODE.md)、[IC-NODE-PROMPT](issues/IC-NODE-PROMPT.md)、[IC-NODE-WORKFLOW](issues/IC-NODE-WORKFLOW.md)、[IC-NODE-WRITEBACK](issues/IC-NODE-WRITEBACK.md)、[IC-POPOST-SCENES](issues/IC-POPOST-SCENES.md)、[IC-PROMPT-START](issues/IC-PROMPT-START.md)、[IC-SKILL-SELECT](issues/IC-SKILL-SELECT.md)、[IC-VIDEO-DRAFT](issues/IC-VIDEO-DRAFT.md)、[IC-VIDEO-ELEMENTS](issues/IC-VIDEO-ELEMENTS.md)、[IC-VIDEO-FRAMES](issues/IC-VIDEO-FRAMES.md)、[IC-VIDEO-SHOTS](issues/IC-VIDEO-SHOTS.md) | [CY-006](issues/CY-006.md)、[CY-011](issues/CY-011.md)、[CY-CC0-CATALOG](issues/CY-CC0-CATALOG.md)、[CY-DATA](issues/CY-DATA.md)、[CY-LAYER-REPLACE](issues/CY-LAYER-REPLACE.md) | [JM-005](issues/JM-005.md)、[JM-013](issues/JM-013.md)、[JM-016](issues/JM-016.md)、[JM-EXEC-CAPABILITY](issues/JM-EXEC-CAPABILITY.md)、[JM-TASK-GROUPS](issues/JM-TASK-GROUPS.md) | [QA-STORAGE](issues/QA-STORAGE.md)、[QA-TEXT](issues/QA-TEXT.md) |
| 12 | [SH-AI-MODE](issues/SH-AI-MODE.md)、[SH-REF-ENTRY](issues/SH-REF-ENTRY.md) | — | [CY-008](issues/CY-008.md)、[CY-012](issues/CY-012.md)、[CY-EDIT-FLOW-AUDIT](issues/CY-EDIT-FLOW-AUDIT.md) | [JM-006](issues/JM-006.md)、[JM-007](issues/JM-007.md)、[JM-009](issues/JM-009.md)、[JM-014](issues/JM-014.md) | [QA-IC](issues/QA-IC.md) |
| 13 | [SH-REF-ANALYZE](issues/SH-REF-ANALYZE.md)、[SH-REF-BATCH](issues/SH-REF-BATCH.md)、[UI-005](issues/UI-005.md) | — | [CY-015](issues/CY-015.md)、[CY-HISTORY-FULLTEXT](issues/CY-HISTORY-FULLTEXT.md)、[CY-HISTORY-REOPEN](issues/CY-HISTORY-REOPEN.md)、[CY-LAYOUT-FRAME](issues/CY-LAYOUT-FRAME.md)、[CY-REVISION-LOOK](issues/CY-REVISION-LOOK.md) | [JM-008](issues/JM-008.md)、[JM-010](issues/JM-010.md)、[JM-CNY](issues/JM-CNY.md)、[JM-WATERMARK](issues/JM-WATERMARK.md) | — |
| 14 | [MP-VIDEO-PRICE](issues/MP-VIDEO-PRICE.md)、[SH-LIB-PICK](issues/SH-LIB-PICK.md) | — | [CY-BATCH-LIMIT](issues/CY-BATCH-LIMIT.md)、[CY-BATCH-QUEUE](issues/CY-BATCH-QUEUE.md)、[CY-REVISION-CHAT-AUDIT](issues/CY-REVISION-CHAT-AUDIT.md) | [JM-DATA](issues/JM-DATA.md) | [QA-CHANNEL](issues/QA-CHANNEL.md)、[QA-CY](issues/QA-CY.md)、[QA-LOAD](issues/QA-LOAD.md) |
| 15 | — | — | — | [JM-011](issues/JM-011.md)、[JM-015](issues/JM-015.md) | [QA-APP](issues/QA-APP.md) |
| 16 | [UI-006](issues/UI-006.md) | — | — | [JM-PROGRESS](issues/JM-PROGRESS.md) | [QA-JM](issues/QA-JM.md)、[QA-RECOVERY](issues/QA-RECOVERY.md)、[QA-RELEASE](issues/QA-RELEASE.md)、[QA-SEC](issues/QA-SEC.md)、[QA-SHARED](issues/QA-SHARED.md) |
| 17 | [UI-UX-ALL](issues/UI-UX-ALL.md) | — | — | — | [QA-ORIGINAL](issues/QA-ORIGINAL.md)、[QA-PERF](issues/QA-PERF.md)、[QA-PROD-ACCESS](issues/QA-PROD-ACCESS.md) |
| 18 | — | — | — | — | [QA-FLOW](issues/QA-FLOW.md) |
| 19 | — | — | — | — | [QA-FINAL](issues/QA-FINAL.md) |

## 验收工单

- [QA-PARITY](issues/QA-PARITY.md)　【三个工作台】49 项后端行为一致性与差异关闭
- [QA-UX](issues/QA-UX.md)　全角色页面、原版操作体验与创作闭环审查
- [QA-AI](issues/QA-AI.md)　【三个工作台】模型调用、提示词与语音流程一致性
- [QA-FRAME](issues/QA-FRAME.md)　【CY·Studio】取帧跨机验收
- [QA-HOST](issues/QA-HOST.md)　【平台新增】业务服务器切换
- [QA-RUNTIME](issues/QA-RUNTIME.md)　【平台新增】跨仓契约与执行器验收
- [QA-STORAGE](issues/QA-STORAGE.md)　三台 COS 上传与媒体访问
- [QA-TEXT](issues/QA-TEXT.md)　DeepSeek 1214 与 Token 计量
- [QA-IC](issues/QA-IC.md)　【无限画布】17 项验收与取帧复用
- [QA-CHANNEL](issues/QA-CHANNEL.md)　生成渠道、成品与人民币账单
- [QA-CY](issues/QA-CY.md)　【CY·Studio】16 项独立验收
- [QA-LOAD](issues/QA-LOAD.md)　【平台新增】容量与性能
- [QA-APP](issues/QA-APP.md)　【三个工作台】应用与工作台隔离
- [QA-JM](issues/QA-JM.md)　【即梦自动生成工作台】16 项独立验收
- [QA-RECOVERY](issues/QA-RECOVERY.md)　【平台新增】稳定性与灾备
- [QA-RELEASE](issues/QA-RELEASE.md)　双仓锁版、运行核验与回退
- [QA-SEC](issues/QA-SEC.md)　【平台新增】安全与审计
- [QA-SHARED](issues/QA-SHARED.md)　【三个工作台】共用能力与独立运行
- [QA-ORIGINAL](issues/QA-ORIGINAL.md)　原始数据、缺件与恢复
- [QA-PERF](issues/QA-PERF.md)　性能优化、压测与故障恢复
- [QA-PROD-ACCESS](issues/QA-PROD-ACCESS.md)　四角色与跨账号隔离
- [QA-FLOW](issues/QA-FLOW.md)　三台核心流程与缺陷复测
- [QA-FINAL](issues/QA-FINAL.md)　【平台新增】全系统交付评审

## 暂不纳入当前交付

- [CY-017](issues/CY-017.md)　【CY·Studio】自动剪辑独立入口
- [CY-018](issues/CY-018.md)　【CY·Studio】即梦数字人生成入口
- [CY-019](issues/CY-019.md)　【CY·Studio】短剧工作室
- [CY-020](issues/CY-020.md)　【CY·Studio】对标查找独立入口
- [OPT-SAVE](issues/OPT-SAVE.md)　是否要求自动静默写入指定本机目录？
- [OPT-SEND](issues/OPT-SEND.md)　是否需要跨工作台传递作品？
- [OPT-VIEW](issues/OPT-VIEW.md)　是否需要跨工作台汇总视图？
- [OPT-WATCH](issues/OPT-WATCH.md)　是否要求关页后继续监控本机目录？
