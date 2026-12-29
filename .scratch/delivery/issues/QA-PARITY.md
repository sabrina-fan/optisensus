# QA-PARITY · 【三个工作台】49 项后端行为一致性与差异关闭

**What to build:** 以[原版行为](../../../docs/baseline/original-behavior.md)及只读源码为准，逐分支对照业务 API、中台和执行器。HTML 只提供操作线索。仅处理后端，排除界面、随包数据导入和生成效果主观评分。

**Blocked by:** 无

**签收前置**　MP-DEPTH、MP-VAD、QA-AI、QA-JM、QA-RUNTIME、QA-SHARED、ENG-COS

**Status:** done

**验收证据**　evidence/QA-PARITY.md

**2026-12-29 开发签收**　按[用户决定](../ux-scope-decision.md)，IC-014、IC-015 以整体背景保留验收，短音效损失为已接受差异。开发范围 49/49 已核，含离线与批准差异。下列旧判定保留追溯，不含真实供应商与人工签字。

**负责人**　本机 Codex 6.3 Astra 独立工单线程

**复用核对**　已读取 pstack、本工作树 AGENTS.md、架构、待办、原版基线、49 项对应工单和证据，以及 QA-IC、QA-CY、QA-FRAME、QA-AI、QA-JM、QA-RUNTIME、QA-SHARED、MP-DEPTH、MP-VAD、ENG-COS。只复用同版本有效证据；不把仿真或外部未放行写成通过。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-PARITY.md、Optisensus/.scratch/delivery/evidence/QA-PARITY.md、Optisensus/docs/baseline/three-way-parity.md

**原任务归属**　QA-PARITY

**执行范围**　双仓 · [执行规则](../guide.md) · [唯一归属](../ownership.md)

## 2026-12-28 历史锁版判定

业务 `c074e3e5`、中台 `c337e501`，业务后续至 `101b238f` 仅改文档与测试。49 项后端行为中 **47 项可签**（IC 15、CY 16、JM 16）。[IC-017](../evidence/IC-017.md) 具名工作流换版错误码回归已由 `c074e3e5` 修复并复验。逐项判定、首败和人工边界见[锁版证据与矩阵](../evidence/QA-PARITY.md#锁版判定与原始记录)。下文各批次保留当时的结论。

**QA-PARITY 保持 `in-progress`，不能签收。** 仅 IC-014、IC-015 共用的 [MP-VAD](../evidence/MP-VAD.md) 可选分离质量未通过。语音内短音效混后振幅约 0.1265–0.1293，目标约 0.8。取得改进的同源分离回轨或经授权的无对白底轨后，须通过同源技术复验才能解除阻断。默认兼容路径通过和人工听评均不能替代该复验。其余真实渠道、授权与人工签字按[人工验收清单](../human-acceptance.md)另验。

**2026-12-28 增量核验**　业务 `71bb425e` 已补齐 [CY-008 空闲制作任务移除](../evidence/QA-PARITY.md#空闲制作任务移除)。该项计入原有 CY 16 项，维持 47/49 可签。IC-014、IC-015 的 MP-VAD 技术质量阻断仍在，整票保持 `in-progress`。

## 2026-12-28 公开入口回归

[主树回归与新增反例](../evidence/QA-PARITY.md#2026-12-28-utc-主树回归与新增反例)复跑 17 文件 148/148 通过。JM-007 保存分段与 IC-010 续轮重复探测已分别[修复复验](../evidence/QA-PARITY.md#首败复验)。其余动作与真实环境结论仍待核。下文为对应历史版本结论。

## 2026-12-28 计费与权限复核

[分渠道预算](../evidence/JM-CNY.md)按已确认决定保留网页默认 600 积分，API 预算以元为单位，二者不换算。[四角色回访](../evidence/SH-ROLES.md#普通用户切换后回访)验证普通用户重登后仍保留两项独立设置。真实业务授权、费用和前置票继续待验。

## 2026-12-28 增量复核

历史批次的 49 项后端行为中，**可签 12、待人工 5、待补证 29、需实现 3**。QA-PARITY 保持 `in-progress`。需实现的是 JM-009 预算预估、JM-010 生成提交和 JM-012 单段重做的缺价处理。IC-014、IC-015 待补证，关联 [MP-VAD](MP-VAD.md) 的分离背景质量未通过。详见[逐项分组](../evidence/QA-PARITY.md#增量复核)。

后续 3182cbf7 快照改列为可签 12、待人工 4、待补证 30、需实现 3。JM 三项已有缺价分支，旧判定不再作为当前主因。c80d5e44 仍需核对 IC-008/017 视频正式入口和 IC-010 原版差异。实机与渠道见[人工清单](../human-acceptance.md)。

## 2026-12-27 历史核对

当时核对在工作树 `work/qa-parity-docs-1227`、HEAD `392d59aa`，承接 `367a2c7c` 首查。重建数据库生成物和 API 后，定向复跑 17 个受影响测试文件，**146/146 通过**；完整命令、结果与 49 项判定见 [QA-PARITY 后端证据](../evidence/QA-PARITY.md)，后端证据已回填 [三方对照表](../../../docs/baseline/three-way-parity.md)，其余列未改。

当时的定向验证记录如下。IC-005 已补齐原创 GLB、FBX/OBJ、材质纹理/法线、批量机位与保存重开，定向 47/47 通过；IC-016 的逐帧处理与 MediaKit 接入已通过合成长片回放，但供应商删除/留存、地域/出域、许可、实际费用和删除条件仍未签收。JM-001 当时尚未确认预算口径，后续决定见上节；JM-003、JM-008 主要由真实平台与真人资料授权阻断；其余外部模型、真实 COS、人工复核及跨平台服务端项目按 `仅离线` 或 `待授权` 记录，没有把模拟成功或责任票 done 写成完整等价。

[QA-RUNTIME](QA-RUNTIME.md) 已按同机独立 Linux 口径完成。MP-DEPTH 开发完成，真实外部条件见[人工验收清单](../human-acceptance.md)。MP-VAD、QA-AI、QA-JM、QA-SHARED、ENG-COS 仍在验收。2026-12-28 对照 49 个后端编号，均有唯一同号记录。已补图书批量、首段尾帧和领域测试对应的 HTTP 证据链接。动作级差异及外部条件仍须逐项关闭，未代签。

## 367a2c7c 首查与分工

2026-12-27 在本工作树 `work/qa-parity-close-1227`、HEAD `367a2c7c` 完成 49 项后端逐项核对。核对范围包括原版入口、默认值、分支、当前公开业务路径、持久化/Worker、现有测试和同版本证据。本轮未修改产品代码或旧预期，未处理视觉、HTML 原型、UI-002～UI-006、QA-FINAL 或其他工单。完整版本、命令、结果、49 项判定和剩余阻塞见 [QA-PARITY 后端证据](../evidence/QA-PARITY.md)，后端证据已回填 [三方对照表](../../../docs/baseline/three-way-parity.md)，其余列未改。

首轮定向 Node 测试运行器报告 1255 项，其中 1233 通过。另有 22 项因本机初无 `.venv`/OpenCV 报“OpenCV 运行环境不可用，未提交任务”或 `DEPTH_ARTIFACT_RENDER_FAILED`，未进入业务断言，没有记为通过。随后仅用 `UV_OFFLINE=1` 从本机缓存执行 `pnpm python:sync`，并只复跑包含全部 22 项失败的两个深度测试文件，结果 26/26 通过；这些首轮环境失败已获业务断言证据，真实深度供应商条件仍待人工核实。更宽的 CY-009～016 匹配集 900 秒超时、无汇总，已用 20 个关键业务文件 93/93 的定向结果补证，但超时集合本身不作完成证据。

首查时曾将 IC-005 和 IC-016 记为“缺实现”，该判断已由上方最新收口纠正：IC-005 已完整实现并验证，IC-016 已实现且完成合成样本真实回放，只剩供应商条款与费用等外部条件。JM-003、JM-008 的首查阻断为真实平台/模型授权和真人资料，仍是当前主阻断。其余外部生成、真实 COS、跨平台服务端或人工复核项保持 `仅离线` 或 `待授权`，没有把模拟成功、接口存在或责任票 done 写成完整等价。

首查门禁中 `pnpm check` 通过，覆盖 JS/TS 4423 个、Python 33 个和 TypeScript 7.0.2。`pnpm verify` 在 `knip` 阶段失败，列出当时 HEAD 已有的 `JM_REFERENCE_ROLES`、`CreationRankingEntry`、`PopostDub` 三个未使用导出；相关源文件未改动。本票只记录，不越权修改产品代码或放宽门禁。最新文档门禁在提交前执行。

| 区域                                       | 初查结论与后续动作                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 深度与人声                                 | [MP-DEPTH](MP-DEPTH.md) 与 [MP-VAD](MP-VAD.md) 承接云适配。先做离线负例，两项可并行。业务侧继续负责轨迹、复刻与复核。                                                                                                                                                                                                                                                    |
| 文件与实时 ASR、TTS、OCR、大模型、画布助手 | [QA-AI](QA-AI.md) 核对实际供应商出口、提示词、采样与工具声明，特别是 IC-010、JM-004。[百炼文件 ASR](https://help.aliyun.com/zh/model-studio/paraformer-recorded-speech-recognition-restful-api) 与 [Agent Plan 实时语音](https://docs.volcengine.com/docs/ark/agent-plan-enterprise-voice-model?lang=zh) 分别验收。已有 WebSocket 适配，复用并核对重连、最终结果与计量。 |
| 即梦与视频                                 | [QA-JM](QA-JM.md) 对照 [Seedance 参数](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh)，首尾帧、参考视频、全模态分别核验。其他供应商的成功记录不能替代指定供应商的受理、取回和用量证据。                                                                                                                                                  |
| 共用后端与基础设施                         | [QA-RUNTIME](QA-RUNTIME.md) 核对远端身份、队列、Worker、渲染许可与追踪。[QA-SHARED](QA-SHARED.md) 核对权限、恢复和跨台隔离。[ENG-COS](ENG-COS.md) 核对真实桶、权限、撤权及[测试数据留存](../evidence/ENG-COS.md#测试数据留存决定)。继续由原票执行，禁止重复建设。                                                                                                                                                           |

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/QA-PARITY.md#close-1228)

## 验收标准

- [x] 按功能编号和动作把后端验收证据链接回[三方对照表](../../../docs/baseline/three-way-parity.md)。纯浏览器行为注明后端不适用的依据。HTML 改版不阻塞后端核对。请求、权限或结果变化时重验相关分支。视觉结论由 UI 工单负责。已核[画布 17 项](../evidence/QA-actions-ic.md)、[CY 16 项](../evidence/QA-actions-cy.md)、[即梦 16 项](../evidence/QA-actions-jm.md)的同号链接，行为差异另列。

- [x] 从下表逐项追溯原版入口、默认参数、行为分支、实际生产路径与结果。每项留代码位置、版本、输入、预期、结果、证据及判定。浏览器专属操作仅验证其服务端边界，不能因缺后端路由误报缺失。
- [x] 对照实测或特征样例，检查成功、非法输入、并发、越权、超时、取消、重启、重复提交、结果丢失及迟到回执。核对资产、预留、真实用量、状态和外部调用次数。复用 [QA-IC](QA-IC.md)、[QA-CY](QA-CY.md)、[QA-FRAME](QA-FRAME.md) 有效证据。
- [x] 提示词只允许已确认的动态变量和已批准差异。保留原文、顺序、角色、热词、参数及截断规则的脱敏对照。按接口路径复用同版本最小真实调用，无授权只用合成数据与回环。
- [x] 每项区分已验证、仅离线、缺实现、待授权、已确认差异。发现偏差先留失败用例，交既有责任票修复并复测，记录关闭证据。单纯接口存在、模拟成功、工单 done 均不能代表功能等价。未关闭差异提交 [QA-FINAL](QA-FINAL.md) 明示阻断。

## 后端对照清单

每行保留首查位置，当前判定与剩余阻断见 [后端证据](../evidence/QA-PARITY.md)。文件从业务仓 apps/api/src 起算，后续沿真实调用链核对。CY-017～020、三个暂缓的外部对标来源及跨台创作不在本次范围。

| 编号   | 首查位置                                                                                           | 核对点                                             |
| ------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| IC-001 | [canvas-http.controller.ts](../../../apps/api/src/canvas-http.controller.ts)                       | 画布副本隔离、重载与归档往返                       |
| IC-002 | [canvas/document.ts](../../../apps/api/src/canvas/document.ts)                                     | 分组与坐标重开不丢，撤销栈按客户端边界处理         |
| IC-003 | [canvas/graph.ts](../../../apps/api/src/canvas/graph.ts)                                           | 七类节点、端口、断链、媒体引用与精确取帧           |
| IC-004 | [canvas/validate.ts](../../../apps/api/src/canvas/validate.ts)                                     | 全景标识和焦距、光圈在导入导出后回读               |
| IC-005 | [canvas/director-project.ts](../../../apps/api/src/canvas/director-project.ts)                     | 机位截图与导演台来源绑定，单列原版 GLB 与 OBJ 差异 |
| IC-006 | [image-workflow.service.ts](../../../apps/api/src/image-workflow.service.ts)                       | 两变量模板、批处理、取消及回填                     |
| IC-007 | [model-gateway-generation.ts](../../../apps/api/src/model-gateway-generation.ts)                   | 数量与比例校验，分张查原单不重发                   |
| IC-008 | [model-gateway-generation.ts](../../../apps/api/src/model-gateway-generation.ts)                   | 参考素材、首尾帧与全模态互斥，不能换生成模式       |
| IC-009 | [prompt-http.controller.ts](../../../apps/api/src/prompt-http.controller.ts)                       | 标签检索、系统与个人可见范围、引用快照             |
| IC-010 | [canvas-assistant-prompt.ts](../../../apps/api/src/canvas-assistant-prompt.ts)                     | 助手手册、工具声明逐字对照，授权撤销与变更确认     |
| IC-011 | [asset.service.ts](../../../apps/api/src/asset.service.ts)                                         | 同包重复导入保留独立条目与共用文件引用             |
| IC-012 | [admin-console.service.ts](../../../apps/api/src/admin-console.service.ts)                         | 角色、重置、日志、计量及授权范围                   |
| IC-013 | [hypit](../../../apps/api/src/hypit)                                                               | 切点、取帧、拼图、沙箱导出及失败清理               |
| IC-014 | [popost/controller.ts](../../../apps/api/src/popost/controller.ts)                                 | 分镜时长、旁白、音画对齐与工程包                   |
| IC-015 | [remake-plan/voice-audit.ts](../../../apps/api/src/remake-plan/voice-audit.ts)                     | 复刻节奏、人声、原声、深度开关与轨迹               |
| IC-016 | [depth.service.ts](../../../apps/api/src/depth.service.ts)                                         | 逐帧深度输出与时间轴，禁止普通描述替代             |
| IC-017 | [script-video/controller.ts](../../../apps/api/src/script-video/controller.ts)                     | 两条不同画幅文案生成六节点四连线                   |
| CY-001 | [editor/timeline.ts](../../../apps/api/src/editor/timeline.ts)                                     | 旧修订拒写、重叠阻断及替换还原                     |
| CY-002 | [library-http.service.ts](../../../apps/api/src/library-http.service.ts)                           | 同书可用素材优先、排除损坏、占用释放               |
| CY-003 | [animation-http.service.ts](../../../apps/api/src/animation-http.service.ts)                       | 双任务稿件与审批隔离、长气口开关                   |
| CY-004 | [script-pairing-http.service.ts](../../../apps/api/src/script-pairing-http.service.ts)             | 同名冲突需手选，重复提交幂等                       |
| CY-005 | [reference-http.service.ts](../../../apps/api/src/reference-http.service.ts)                       | 区间边界、四帧来源与提案绑定                       |
| CY-006 | [edit-approval-http.service.ts](../../../apps/api/src/edit-approval-http.service.ts)               | 三张同范围不同帧，替换风格与旧审批失效             |
| CY-007 | [frame-job.service.ts](../../../apps/api/src/frame-job.service.ts)                                 | 固定与可变帧率按原始 PTS 选帧、批注上限与查单      |
| CY-008 | [project-history-store.ts](../../../apps/api/src/project-history-store.ts)                         | 同名不同内容不串版本、暂停恢复与删除回收           |
| CY-009 | [gallery.service.ts](../../../apps/api/src/gallery.service.ts)                                     | 分类检索、模板权限和历史成片引用                   |
| CY-010 | [book-studio-pages.ts](../../../apps/api/src/book-studio-pages.ts)                                 | 页数、旋转、封面、损坏 PDF 拒绝                    |
| CY-011 | [book-studio-production-operations.ts](../../../apps/api/src/book-studio-production-operations.ts) | 配音与字幕对齐，改稿保留旧片并撤销审批             |
| CY-012 | [book-creation-planner.ts](../../../apps/api/src/book-creation-planner.ts)                         | 三种模式、五种策略、轮换与历史版式                 |
| CY-013 | [manuscript-http.service.ts](../../../apps/api/src/manuscript-http.service.ts)                     | 文档校对、损坏输入、定时图所在帧                   |
| CY-014 | [sound-http.service.ts](../../../apps/api/src/sound-http.service.ts)                               | 单镜禁音与配乐独立，重启后保持                     |
| CY-015 | [book-creation-batch-runner.ts](../../../apps/api/src/book-creation-batch-runner.ts)               | 同名优先、单条补稿与已完成项隔离                   |
| CY-016 | [editor-handoff.service.ts](../../../apps/api/src/editor-handoff.service.ts)                       | 成片、字幕、归档媒体与重开版本一致                 |
| JM-001 | [jm-narration.service.ts](../../../apps/api/src/jm-narration.service.ts)                           | 缺省语速与预算、旧窗口冲突                         |
| JM-002 | [jm-store-library.ts](../../../apps/api/src/jm-store-library.ts)                                   | 删除默认、已用副本、恢复与模板继承                 |
| JM-003 | [jm-generation.service.ts](../../../apps/api/src/jm-generation.service.ts)                         | 模型授权与预检，撤权后零提交                       |
| JM-004 | [jm-transcription.service.ts](../../../apps/api/src/jm-transcription.service.ts)                   | 逐字提示、热词长度、时间与重新识别备份             |
| JM-005 | [jm/pace-calibration.ts](../../../apps/api/src/jm/pace-calibration.ts)                             | 测算与应用分离、语速和分段时长                     |
| JM-006 | [jm-prompt.service.ts](../../../apps/api/src/jm-prompt.service.ts)                                 | 分段提示、尾帧来源与缓存失效                       |
| JM-007 | [jm-tour.service.ts](../../../apps/api/src/jm-tour.service.ts)                                     | 优化保留已生成段，全部完成后锁定                   |
| JM-008 | [jm-reference.service.ts](../../../apps/api/src/jm-reference.service.ts)                           | 四类参考独立删除，复制换装与原任务隔离             |
| JM-009 | [jm-budget.service.ts](../../../apps/api/src/jm-budget.service.ts)                                 | 估算、差额、预留、取消与一次结算                   |
| JM-010 | [jm-generation.service.ts](../../../apps/api/src/jm-generation.service.ts)                         | 预检失败零提交、分段送单与真实产物回收             |
| JM-011 | [jm-generation-recovery.service.ts](../../../apps/api/src/jm-generation-recovery.service.ts)       | 未知状态查原单，停止后不续发                       |
| JM-012 | [jm-generation.service.ts](../../../apps/api/src/jm-generation.service.ts)                         | 单段重做保留其他版本和累计费用                     |
| JM-013 | [jm-segment-review.service.ts](../../../apps/api/src/jm-segment-review.service.ts)                 | 1.49 与 1.50 秒静音边界，漏词单独复核              |
| JM-014 | [jm-final-composition.service.ts](../../../apps/api/src/jm-final-composition.service.ts)           | 缺段拒绝，音轨、帧数与段序                         |
| JM-015 | [jm-store-drafts.ts](../../../apps/api/src/jm-store-drafts.ts)                                     | 历史恢复需显式保存，拒绝跨任务与过期稿             |
| JM-016 | [jm-store-recycle-restore.ts](../../../apps/api/src/jm-store-recycle-restore.ts)                   | 恢复预算与文案，引用中资产不被清理                 |
