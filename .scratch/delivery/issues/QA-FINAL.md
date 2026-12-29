# QA-FINAL · 【平台新增】全系统交付评审

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-COS、ENG-RIGHTS、QA-AI、QA-APP、QA-CY、QA-FRAME、QA-HOST、QA-IC、QA-JM、QA-LOAD、QA-RECOVERY、QA-RUNTIME、QA-SEC、QA-SHARED、UI-001、UI-003、UI-004、UI-005、UI-006

**签收前置**　IC-DATA、CY-DATA、JM-DATA、QA-PARITY、JM-CNY、QA-UX、IC-GLB、IC-DIR-SHOT、IC-DIR-SCENE、IC-DIR-CROWD、IC-DIR-ASSET、IC-DIR-VIDEO、IC-DIR-SAVE、IC-CLIPBOARD、CY-LAYOUT-FRAME、IC-010、CY-005、UI-UX-ALL

**Status:** in-progress

**负责人**　主线程 t4r

**复用核对**　沿用双仓锁版门禁与历史审查，按新增全站界面范围进行增量复核。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-FINAL.md、Optisensus/.scratch/delivery/evidence/QA-FINAL.md

**当前判定**　配音范围已明确。待 [UI-UX-ALL](UI-UX-ALL.md) 合入后复跑受影响门禁、锁定新版并复审。人工清单另行签收。

**原任务归属**　QA-FINAL

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**人工验收**　[未完成项目与通过标准](../human-acceptance.md#qa-final)

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/QA-FINAL.md#close-1228)

**历史锁版预审**　[查看 f6f32cbb × c337e501 模型范围评审、首败复验与未决事项](../evidence/QA-FINAL.md#final-lock-20261228)。

**前次锁版与 AGY 终审**　[查看 bb1a2da0 × bd1ab027 最终门禁、容器回收审计与代码架构通过结论](../evidence/QA-FINAL.md#final-lock-bb1a2da0)。

## 验收标准

- [ ] 开发评审核对 [UI-UX-ALL](UI-UX-ALL.md) 逐页整改与新增功能复验记录。全部开发完成后统一提交[人工验收清单](../human-acceptance.md)，正式发布与人工签字分别记录。

- [ ] 按 [IC-CLIPBOARD](IC-CLIPBOARD.md) 复验同一正式画布成组复制、内部连线、整次撤销和保存重开，核实未重复发单或扣费。

- [ ] 按 [CY-LAYOUT-FRAME](CY-LAYOUT-FRAME.md) 复验排版手选、方案指定、稳定区间和中点回退，核对有无参考片两条路径的渲染图、版本审批和选帧零新增模型调用。

- [ ] 按[三维导演台补充范围](../director-decision.md)逐项复核 01～15 的九张执行票及同工程联验。核对静态取景、环绕选图、个人模型复用、时间轴和 MP4 回写，确认构图辅助不进入截图或成片。验证自动保存、断网恢复和双窗口冲突保护，重开后核验来源、权限和成片可播放性。

- [ ] 复核 [SH-ROLES](SH-ROLES.md) 迁移、工作台独立授权和最后一名平台管理员保护。确认前端整改后 [QA-UX](QA-UX.md) 已按四角色完成实页复验，原版有效功能、项目工具归位和未决差异均有记录。

- [ ] 核对[三方对照表](../../../docs/baseline/three-way-parity.md)覆盖 IC 17、CY 16、JM 16 项及各自必交动作。锁定原版证据、[原型确认稿](../../../docs/prototypes/README.md)的版本、HTML 入口和确认记录和双仓提交。逐项检查功能、视觉两列及批准记录，核对 CY-017～020 仍隐藏。原型缺页不得缩减功能范围，任一必交项待核、缺失或差异未经批准均阻断。SH、PL、MP 按各自工单另验。

- [ ] 核对 [原包归属清单](DATA-001.md) 与 [无限画布](IC-DATA.md)、[CY·Studio](CY-DATA.md)、[即梦](JM-DATA.md) 三份导入报告。按工作台验证随包业务信息默认共享，只有少量个人素材例外。分别用两名员工验证可见范围、混合工程脱敏、个人副本隔离、未开通拒绝和重复执行不增量，核查下载包、缩略图与衍生媒体。核对 51,975 个非目录成员、补充教程 21 项和嵌套明细分账，复跑撤回及历史引用。区分实际导入、预检、合成回归及未发布原因。不能用安装包中零条个人记录证明原电脑没有历史。

- [ ] **QA-FINAL**　收齐工作台、共用能力、跨仓、质量、安全、容量和恢复报告，核对 [QA-AI](QA-AI.md) 的三台流程映射、完整提示词逐字对照、获批差异和真实接口冒烟证据，按锁定两仓版本复跑，列出通过、阻断、待定和回退证据。
- [ ] 任一必交项无新版证据、缺许可、缺实测或存在未解决回归就阻断。保留待定项，新增确认项先补票再重算，发布另行申请。
- [ ] 分别对照[覆盖表](../coverage.md)的 78 个功能编号与[排期](../ticket-plan.md)的全部执行票，逐项核对待办必交条目，核对未决、暂缓和许可清单。复跑每个已纳入编号的严格检查，核对两仓提交、测试清理和回退步骤。宽松总检不能代替逐项实测。
- [ ] **UI-001**　核对公共 UI 基础、浅色与深色主题、权限导航、通用状态、可访问性，以及 IC、CY、JM 在各自页面工单中补交的真实代表页面视觉回归报告。UI-001 的基础壳层截图不能替代业务页面验收。
- [ ] **架构与底层终审**　全部功能和 QA 收口后，锁定 Optisensus 与 tc-agent-runtime 的同一组提交版本，由 sunwentong MacBook 的 agy（Gemini Helium XHigh、完全访问模式、不启用 Plan 模式）审查全部架构和底层能力，覆盖分层与模块边界、中台统一能力、模型与语音网关、存储与媒体执行、任务调度、用量计量、安全隔离、两仓契约，以及代码、文档与工单一致性。记录送审版本、范围、结论和复审结果；有效问题修复并复测后重新送审，任一阻断项未关闭不得完成 QA-FINAL。

- [ ] **UI-002～006**　以三类原版用户身份分别从登录开始，无口头指引完成新建、编辑、回访与导出。记录找不到入口、误操作与阻断，逐项核对原版功能和布局、原型确认、实页双主题截图及动效录屏。三台独立签收，不能用公共首页、模拟后端或原型代替业务实测。
