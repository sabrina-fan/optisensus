# QA-FINAL · 【平台新增】全系统交付评审

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-COS、ENG-RIGHTS、QA-AI、QA-APP、QA-CY、QA-FRAME、QA-HOST、QA-IC、QA-JM、QA-LOAD、QA-RECOVERY、QA-RUNTIME、QA-SEC、QA-SHARED、UI-001、UI-003、UI-004、UI-005、UI-006

**签收前置**　IC-DATA、CY-DATA、JM-DATA、QA-PARITY、JM-CNY、QA-UX、IC-GLB、IC-DIR-SHOT、IC-DIR-SCENE、IC-DIR-CROWD、IC-DIR-ASSET、IC-DIR-VIDEO、IC-DIR-SAVE、IC-CLIPBOARD、CY-LAYOUT-FRAME、IC-010、CY-005、UI-UX-ALL、QA-RELEASE、CY-CC0-CATALOG、IC-CLIPBOARD-CROSS、CY-REMOTION、CY-LAYER-REPLACE、CY-HISTORY-REOPEN、CY-HISTORY-FULLTEXT、SH-LIB-FOUNDATION、SH-LIB-PRIVATE、SH-LIB-PUBLISH、SH-FILE-INTAKE、SH-MEDIA-SAVE、CY-FOLDER-PICK、IC-LIB-NODE、SH-LIB-PICK、SH-REF-ENTRY、SH-REF-BATCH、SH-REF-ANALYZE、IC-ARCHIVE-MULTI、IC-DELETE-SCOPE、IC-BOARD-CLEAR、IC-BOARD-PANELS、IC-BOARD-QUICKADD、IC-SKILL-SELECT、CY-PREVIEW-NAV、CY-BATCH-QUEUE、CY-BATCH-LIMIT、JM-TASK-GROUPS、JM-EXEC-CAPABILITY、IC-NODE-WRITEBACK、IC-NODE-MEDIA-EDIT、IC-NODE-PROMPT、IC-NODE-CONFIG、IC-VIDEO-DRAFT、IC-VIDEO-SHOTS、IC-VIDEO-ELEMENTS、IC-VIDEO-FRAMES、IC-NODE-WORKFLOW、IC-PANORAMA-FULLSCREEN、CY-REVISION-LOOK、IC-POPOST-SCENES、IC-MANIFEST-IMPORT、PL-HISTORY-IMPORT、CY-BOOK-SETTINGS、IC-PROMPT-START、IC-HYPIT-DOWNLOAD、CY-EDIT-FLOW-AUDIT、CY-REVISION-CHAT-AUDIT、ENG-API-INTEGRATION

**Status:** in-progress

**负责人**　主线程 t192

**复核索引**　[两项 CY 差异、八项 QA 责任和回放证据](../evidence/QA-TRACKING-1230.md)。

**第三批签收**　[五项功能与两项复核](../third-increment.md)分别记录实施结果和复核差异，不将复核结论计作功能交付。

**增量实测**　[32 票合入映射、两张反查补票及未验边界](../evidence/QA-INCREMENTS.md)。

**增量签收**　按[32 票共同验收](../increment-acceptance.md)逐票核对前端、共享 API、后端、架构及组合版本证据，分批记录缺口和合入提交。

**本轮汇总**　按[并行与复验](../production-scope.md#并行与复验)引用各执行票已完成的实测记录。主线程不重复子线程已完成且仍适用的工作。双仓锁版和跨模块验证按缺口统一安排，已有同版结果直接引用。执行线程不限数量，常规交接一次汇总。

### 2026-12-29 部署前受控实跑

用户在主线程明确授权部署前全部 P0 的模型调用及相关费用。仅限 [04、05](../../../docs/launch-p0-1229.md) 的新旧渠道回执、取回质量和人民币核对，由主线程登记和验收。执行窗口为 2026-12-29 14:34 至 2026-12-30 03:40 UTC。下表是本轮自设的测试上限。已有相同证据不重投，逐单登记，未知金额按该单上限占用额度，禁自动重试。

| 执行人和隔离空间 | 允许的测试与来源 | 申请上限 |
| --- | --- | --- |
| t1bg · p0-1229-ark | 经候选中台 MP-005，用本机项目第二把方舟测试密钥和已核北京方舟端点，核 Seedance 2.5 短样、用量及已签结果读取。仅合成无人物静物，保留水印 | 1 次，20 元 |
| t1bc · p0-1229-media | 经候选中台，使用专用 MediaKit 配置和北京服务，验证合成测试音视频的 VAD、分离和深度。首次分离未走完整网关、深度被拒，14:58 UTC 转入未用方舟额度 20 元。15:01 UTC 确认上传主机轮换，转入未用 HappyWan 额度 20 元。第二与第三批各限深度及分离新场景各一单，禁止重发原单 | 7 次，每次 10 元，合计 70 元 |
| t192 · p0-1229-core | 本机百炼专属工作空间，经候选网关用短文本、几何图及合成语音核文本、OCR、图片、文件转写与合成。仅使用相应测试档案 | 13 次，每次 5 元，合计 65 元 |
| t1bg · p0-1229-agent | 火山 Agent Plan 已配置端点，核已启用的实时转写与短文本，使用合成语音和短文本。另核中断或恢复，不重试已受理的订单 | 3 次，每次 5 元，合计 15 元 |
| t192 · p0-1229-video | 百炼专属工作空间 HappyWan，合成短样与相符用量，允许读取本单供应商签名结果 | 1 次，20 元 |
| t192 · p0-1229-jm | 用户指定先只读核对本机即梦 Hub 积分，足额时经隔离中台与 Hub 验一次最小合成文生视频。不足一次时仅核 HappyWan 与火山 2 的 Seedance，不充值，不安装隧道 | 最多 1 次，24 积分，独立于人民币 |
| t1bb · p0-1229-cost | 既有账单与上述新单按脱敏编号核对，隔离库验证实扣或缺账处理。只读账单，不创建模型订单，不操作支付或退款 | 0 次，0 元 |

仅在候选双仓的本机独立测试库、私有临时存储及测试身份下执行。各渠道仅可使用项目已授权的对应凭据和官方端点，按原路查询，取回只限本单结果。不得用生产环境、用户原件、真人、真实客户或公开对象，不变更线上配置，不借其他渠道代签。只保存脱敏回执、摘要、统计和合成结果。结束后关闭临时进程和测试库，清除凭据副本及敏感临时文件，实际用量和未证项写入本票证据。

系统解析返回特殊地址时，允许仅在本次隔离进程内向阿里或腾讯公共 HTTPS DNS 查询供应商主机名。中台公网校验、原域名的 TLS 与连接地址固定保持生效。MediaKit 可从北京服务的本单回执核对结果来源，逐域检查后用原单取回，不自动信任返回的地址。即梦仅用本机 Hub 的独立测试档案，负责人已书面确认本轮账户、网页确认及水印限制，无真人素材。

15:34 UTC 起补核百炼图片。首张方图已受理，回执显示生成完成，但旧档案未列本单结果来源。仅以原任务号查回，对比脱敏主机摘要 `0bd1575e39cb6ab2`，核实精确 HTTPS 来源、公网地址固定及 TLS 后独立读取原图。另在上述 13 次额度内用独立横图场景验证新档案的正式回读，不更改已受理任务的档案，不使用通配来源。语音新场景各限合成、文件转写一次，画布工具限两次模型调用。计价试算与实际账单分列。

**复用核对**　沿用双仓锁版门禁与历史审查，按新增全站界面范围进行增量复核。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-FINAL.md、Optisensus/.scratch/delivery/evidence/QA-FINAL.md

**当前判定**　[第一阶段核验](../evidence/QA-FINAL.md#p0-preflight-1229)完成。业务 `54e163bb`、中台 `897b215b` 仅限隔离非公开内测候选。三台关键路径、迁移和计量已联验。21 次模型调用中，15 成功、2 仅原单独立取回、3 失败、1 未知。实扣、退款与积分变化待核，未知单和已受理单不重投。未证渠道、无人值守结清及公开使用不放行。未部署。

**继续跟踪**　保留[前批复验](../evidence/QA-FINAL.md#candidate-1229)。服务器与 COS 联调按[第二阶段](../../../docs/launch-p0-1229.md)执行。未完成的人工核对、[UI-UX-ALL](UI-UX-ALL.md)、双仓统一锁版门禁和 AGY 架构终审仍为最终签收前置。账单到达后，主线程可按 t1bb 的脱敏逐单表和后续回执核账号、原单、行号、币种和退款，禁止用估价或后台余额代替。

**原任务归属**　QA-FINAL

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**人工验收**　[未完成项目与通过标准](../human-acceptance.md#qa-final)

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/QA-FINAL.md#close-1228)

**历史锁版预审**　[查看 f6f32cbb × c337e501 模型范围评审、首败复验与未决事项](../evidence/QA-FINAL.md#final-lock-20261228)。

**前次锁版与 AGY 终审**　[查看 bb1a2da0 × bd1ab027 最终门禁、容器回收审计与代码架构通过结论](../evidence/QA-FINAL.md#final-lock-bb1a2da0)。

## 验收标准

- [ ] [两库与三台增量](../follow-up/asset-library/README.md)按功能编号核对 A～N 与 01～23，复用已有三张 CY 票。检查旧库隔离与回退、发布撤回、单台开通、项目引用、按需上传、跨台选用和未交付差异，历史验收不替代新增行为证据。

- [x] 复验三台原始导出的授权范围、来源摘要、逐项去向、缺件和历史单位，对照原始数量与回读结果。验证重复执行、损坏检测、按批次回退及他人后续修改保护。旧凭据不进入新系统，余额与费用未经核准不入活账。仅限已批的 978 件本机隔离演练。

- [ ] 开发评审核对 [UI-UX-ALL](UI-UX-ALL.md) 逐页整改与新增功能复验记录。全部开发完成后统一提交[人工验收清单](../human-acceptance.md)，正式发布与人工签字分别记录。

- [x] 按 [IC-CLIPBOARD](IC-CLIPBOARD.md) 复验同一正式画布成组复制、内部连线、整次撤销和保存重开，核实未重复发单或扣费。隔离库操作前、重开后和拒绝粘贴后均为零预留、零流水，模型与媒体模拟器均未收到 POST。

- [ ] 按 [CY-LAYOUT-FRAME](CY-LAYOUT-FRAME.md) 复验排版手选、方案指定、稳定区间和中点回退，核对有无参考片两条路径的渲染图、版本审批和选帧零新增模型调用。

- [ ] 按[三维导演台补充范围](../director-decision.md)逐项复核 01～15 的九张执行票及同工程联验。核对静态取景、环绕选图、个人模型复用、时间轴和 MP4 回写，确认构图辅助不进入截图或成片。验证自动保存、断网恢复和双窗口冲突保护，重开后核验来源、权限和成片可播放性。

- [ ] 复核 [SH-ROLES](SH-ROLES.md) 迁移、工作台独立授权和最后一名平台管理员保护。确认前端整改后 [QA-UX](QA-UX.md) 已按四角色完成实页复验，原版有效功能、项目工具归位和未决差异均有记录。

- [ ] 核对[三方对照表](../../../docs/baseline/three-way-parity.md)覆盖 IC 17、CY 16、JM 16 项及各自必交动作。锁定原版证据、[原型确认稿](../../../docs/prototypes/README.md)的版本、HTML 入口和确认记录和双仓提交。逐项检查功能、视觉两列及批准记录，核对已移除的四个占位入口在正式页仍隐藏。原型缺页不得缩减功能范围，任一必交项待核、缺失或差异未经批准均阻断。SH、PL、MP 按各自工单另验。

- [ ] 核对 [原包归属清单](DATA-001.md) 与 [无限画布](IC-DATA.md)、[CY·Studio](CY-DATA.md)、[即梦](JM-DATA.md) 三份导入报告。按工作台验证随包业务信息默认共享，只有少量个人素材例外。分别用两名员工验证可见范围、混合工程脱敏、个人副本隔离、未开通拒绝和重复执行不增量，核查下载包、缩略图与衍生媒体。核对 51,975 个非目录成员、补充教程 21 项和嵌套明细分账，复跑撤回及历史引用。区分实际导入、预检、合成回归及未发布原因。不能用安装包中零条个人记录证明原电脑没有历史。

- [ ] **QA-FINAL**　收齐工作台、共用能力、跨仓、质量、安全、容量和恢复报告，核对 [QA-AI](QA-AI.md) 的三台流程映射、完整提示词逐字对照、获批差异和真实接口冒烟证据，按锁定两仓版本复跑，列出通过、阻断、待定和回退证据。
- [ ] 任一必交项无新版证据、缺许可、缺实测或存在未解决回归就阻断。保留待定项，新增确认项先补票再重算，发布另行申请。
- [ ] 分别对照[覆盖表](../coverage.md)的 62 项功能、12 项后端能力与[排期](../ticket-plan.md)的全部执行票，逐项核对待办必交条目，核对未决、暂缓和许可清单。复跑每个已纳入编号的严格检查，核对两仓提交、测试清理和回退步骤。宽松总检不能代替逐项实测。
- [ ] **UI-001**　核对公共 UI 基础、浅色与深色主题、权限导航、通用状态、可访问性，以及 IC、CY、JM 在各自页面工单中补交的真实代表页面视觉回归报告。UI-001 的基础壳层截图不能替代业务页面验收。
- [ ] **架构与底层终审**　全部功能和 QA 收口后，锁定 Optisensus 与 tc-agent-runtime 的同一组提交版本，由 sunwentong MacBook 的 agy（Gemini Helium XHigh、完全访问模式、不启用 Plan 模式）审查全部架构和底层能力，覆盖分层与模块边界、中台统一能力、模型与语音网关、存储与媒体执行、任务调度、用量计量、安全隔离、两仓契约，以及代码、文档与工单一致性。记录送审版本、范围、结论和复审结果；有效问题修复并复测后重新送审，任一阻断项未关闭不得完成 QA-FINAL。

- [ ] **UI-002～006**　以三类原版用户身份分别从登录开始，无口头指引完成新建、编辑、回访与导出。记录找不到入口、误操作与阻断，逐项核对原版功能和布局、原型确认、实页双主题截图及动效录屏。三台独立签收，不能用公共首页、模拟后端或原型代替业务实测。
