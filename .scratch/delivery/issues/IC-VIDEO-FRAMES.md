# IC-VIDEO-FRAMES · 首尾帧控制与复验

**What to build:** 核对从画布指定、交换、清除首尾帧到视频任务回读的完整路径，按差异补齐。

**Blocked by:** IC-003、IC-008

**Status:** done

**验收证据**　evidence/IC-VIDEO-FRAMES.md

**原任务归属**　IC-VIDEO-FRAMES

**增量覆盖**　IC-003、IC-008

**产品追溯**　画布第二批 D3 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　沿用 canvas-node-plan.ts 的帧角色与 mp-005-video-preflight.ts 的模式判断，不另设帧引用协议。

**改动边界**　只补本票场景，保留既有操作入口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 分别核验仅首帧、首尾帧和交换后重开，按模型能力比对角色、素材版本、模式与提交顺序。
- [x] 尾帧单独输入、重复、断连、撤权或与其他参考互斥时依契约处理，不丢帧或错误换位。已有等价路径仅补证据。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

## 交付证据

2026-12-30，t1g7，基线 `4d9b4313b`，配置 `67e99b2e9`，复验 `2c928e0d1`。只读对照 InfiniteCanvas 的 `canvas-video-settings-popover.tsx:114–115,234` 与 `canvas-node-generation.ts`。现有选择与清空可以交换，未复现需要新建入口的缺口。

- 独立 `apps/web/test/support/ic-node-config.frames.html` 同源挂载于 `/frames.html`。先存山顶单帧，再将海边设为尾帧。React `/ic-001/canvas` 的节点工具 → 连线生成，清空尾帧，改首帧为海边，再设山顶为尾帧。保存刷新后先提交双帧，再清尾帧并重开提交单帧。
- 两端共用 `canvas.openCanvas`、`saveCanvasDocument`、`canvasNodes.nodeProfiles`，GET `/api/ic/canvas/{ws}/canvases/{id}`、PUT 同路径 `/document`、GET `models/capabilities`。正式页复用 `runNodes`，项目下 POST `models/generate/video/quote`、`models/generate/preflight`、`models/generate` 和原单回查。无新增接口、跨台依赖或数据库权限变动。
- 隔离 PostgreSQL 和本地模拟服务实收双帧依次为 `first_frame/pv_ic_grid`、`last_frame/pv_ic_tail`，单帧只有前者。两种组合各在确认前零派单，确认后受理一次。已有测试核对归档、原单回查、断连、只读、撤权、重复、混用、并发冲突、复制与清除，HappyWan 授权单尾帧和 Seedance 禁单尾帧分别验证。
- 根目录 `pnpm --dir apps/web exec playwright test ic-video-frames.spec.mts ic-008-canvas-frames.spec.mts ic-008-canvas-frame-ratios.spec.mts`，分跑 1 + 13 项通过。截图 `.cache/config/frames-html.png` 和 `.cache/config/frames-react.png`。架构及提交钩子 TS7 通过，`pnpm affected --plan` 选全量，组合验证由集成人执行。
- 浏览器拦外联，原版仅作静态对照。未运行原版、真实供应商或付费任务，保留联合签收。
