# 无限画布第二批功能决定与验收

2026-12-30 · [执行排期](ticket-plan.md) · [功能覆盖](coverage.md) · [第一批决定](asset-library-decision.md)

本批沿用现有功能编号。A、B、C 和 D 的四项均确认纳入。标为“复核”的三票只在重现原版操作缺口后补齐，已有等价实现时凭证据签收。全部列入 [QA-FINAL](issues/QA-FINAL.md) 的签收前置，登记不表示已实现。

| 决定 | 执行票 | 用户行为 |
|---|---|---|
| A | [IC-NODE-WRITEBACK](issues/IC-NODE-WRITEBACK.md) · 生成结果自动写回画布 | 图片、视频、音频成功后按输出创建独立结果节点，保留原节点、参数快照与来源连线。 |
| B | [IC-NODE-MEDIA-EDIT](issues/IC-NODE-MEDIA-EDIT.md) · 原位替换节点素材 | 从节点工具栏替换图片、视频或音频，沿用现有选材与上传入口。 |
| 复核 | [IC-NODE-PROMPT](issues/IC-NODE-PROMPT.md) · 原提示词复制与放大编辑 | 从生成图片复制当次原始提示词，放大编辑当前输入，按节点类型显示输入提示。 |
| 复核 | [IC-NODE-CONFIG](issues/IC-NODE-CONFIG.md) · 节点生成模式与音频参数 | 复验从视频节点进入编辑，以及文本、图片、视频、音频生成模式切换与参数回读。 |
| C | [IC-VIDEO-DRAFT](issues/IC-VIDEO-DRAFT.md) · 视频草稿转高清正片 | 从有效草稿发起关联的 1080P 正片任务，优先核验获授权的 Seedance 版本与渠道。 |
| D1 | [IC-VIDEO-SHOTS](issues/IC-VIDEO-SHOTS.md) · 多镜头分镜编排 | 在视频节点编排多个镜头，编辑各镜头提示词与时长，按编排顺序生成。 |
| D2 | [IC-VIDEO-ELEMENTS](issues/IC-VIDEO-ELEMENTS.md) · 视频元素引用与角色绑定 | 按模型能力引用人物、商品、服装、场景等元素，绑定角色并允许解绑。 |
| D3 | [IC-VIDEO-FRAMES](issues/IC-VIDEO-FRAMES.md) · 首尾帧控制与复验 | 核对从画布指定、交换、清除首尾帧到视频任务回读的完整路径，按差异补齐。 |
| D4 | [IC-NODE-WORKFLOW](issues/IC-NODE-WORKFLOW.md) · 节点绑定已授权工作流 | 选择已配置且获授权的工作流版本，将节点输入映射到工作流并关联输出。 |
| 复核 | [IC-PANORAMA-FULLSCREEN](issues/IC-PANORAMA-FULLSCREEN.md) · 全景沉浸查看与退出 | 从已有全景预览进入沉浸查看，保留旋转能力并返回原画布。 |

## 范围边界

- A 的自动排列保留旧节点和来源连线。主动重生成产生新结果，重放同一任务不得重复写入。B 的原位替换可撤销，历史任务始终引用原版本。
- C 是利用有效草稿生成高清正片。Seedance 作为优先核验对象，逐渠道、版本及授权确认能力。能生成草稿不代表能转正片。
- E 不新增停止生成入口。保留已有取消、排队取消、状态回查、异常恢复及相应费用处理。
- F 暂不新增生成前费用预估展示。保留预算校验、报价、原单回查、幂等及实际结算。
- AI 超分不做。原版为未实现占位，保留现有本地放大。以上排除项不另开实现票。
- CY 的 AI 产物预览下载、成片收录、图书名称与封面编辑，分别对照 [取帧](issues/CY-007.md)、[成片交接](issues/CY-016.md)和[图书创作](issues/CY-011.md)复核。尚未认定缺失，不扩大本批实施范围。

## 原版依据与现状

原版路径相对 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/`，仅作行为对照。

| 场景 | 原版入口 | 当前复用起点 |
|---|---|---|
| A、AI 超分 | `[id]/canvas-client-page.tsx:3592`、`:5201` | `canvas-node-generation.tsx` 文本保存和已有专用回写分别核对 |
| B、提示词 | `components/canvas-image-toolbar-tools.tsx:52`、`:68`、`components/canvas-node-hover-toolbar.tsx:202`、`components/canvas-node-prompt-panel.tsx:184` | `BoardQuick.tsx` 的反推与本地放大、画布版本校验 |
| C、D、节点参数 | `components/canvas-node.tsx:731`、`components/canvas-video-settings-popover.tsx:126`、`components/canvas-audio-settings-popover.tsx:117` | `canvas-node-request.ts`、`canvas-node-plan.ts`、`mp-005-video-preflight.ts` 和 IC-006 |
| 全景 | `components/canvas-panorama-viewer.tsx:239` | `BoardInspector.tsx` 与 `use-panorama-pixels.ts` |

## 共同验收

本批 10 票逐项执行[增量工单签收清单](increment-acceptance.md)，适用项缺证据时不得签收。

1. 从原版入口按操作顺序核对当前页面、共享 API、服务端校验、任务回读与副作用。附原版位置、合成样例、复跑命令、结果和剩余差异。已有功能优先复用，避免重复实现。
2. 服务端按授权渠道和模型版本提供能力，HTML 与 React 通过同一共享 API 驱动参数面板。工作台负责交互，公共层不反向引用工作台。复用模型目录、凭据、任务、资产版本、预算、工作流与幂等机制。
3. 高级参数逐项完成契约、适配和前后端校验后才开放。保留未映射字段的拒绝保护，缺能力时解释原因并保留输入，禁止静默丢字段、换渠道或绕过授权。涉及双仓变更时核对契约和 SDK，回归受影响调用方。
4. 新增输出沿用 A 的去重与来源规则，引用变更沿用 B 的版本规则。按工作空间、工作台和项目复验隔离、撤权及并发冲突。默认使用测试环境与合成素材，真实外联和付费另行授权。无回执不得宣称实机通过。
