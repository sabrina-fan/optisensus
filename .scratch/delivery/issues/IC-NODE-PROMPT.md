# IC-NODE-PROMPT · 原提示词复制与放大编辑

**What to build:** 从生成图片复制当次原始提示词，放大编辑当前输入，按节点类型显示输入提示。

**Blocked by:** IC-003、IC-007

**Status:** done

**负责人**　t1gb

**验收证据**　evidence/ic-node-prompt/results.txt

**原任务归属**　IC-NODE-PROMPT

**增量覆盖**　IC-003、IC-007

**产品追溯**　画布第二批 复核 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　核对原版图片工具栏与提示面板。复用任务快照与输入状态，保留独立的图片反推入口。

**改动边界**　先对照原版与现有入口留证，仅补已复现的等价性缺口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 改写当前输入后复制旧结果，内容仍是原始多行提示词。无快照、无权限或剪贴板拒绝时明确提示，不触发反推。
- [x] 放大后确认同步当前编辑，取消恢复打开前的文本。切换节点不串稿，提示文案不进入提交内容。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

## 本地交付记录

责任终端 t1gb，工作树 `work/parity-node`。基线 `e7cec629f9ebdb7b1c5c8152bc36f15e1ffbfd29`，配置依赖 `39a5ae524`。实现 `4358f829b3f43076ca7318f9973e424284cdd686`。

原版 `components/canvas-image-toolbar-tools.tsx` 第 52、68 行与 `canvas-node-prompt-panel.tsx` 第 184 行。基线只有图片反推、本地放大和行内输入，缺少复制生成原文和放大编辑。保留反推入口，旧稿没有任务快照时明确提示。

独立 HTML 与 `/ic-001/canvas` 共用 `ic.nodePromptSnapshot.copyNodePrompt`。正式画布复用 `openCanvas` 的 GET 授权回读，按节点、任务与素材版本匹配后复制。放大编辑只改草稿，提示文案通过 placeholder 显示，不写入输入值。测试未调用生成或反推。取消还原、确认同步、切换隔离、按类型显示提示、缺快照、权限和剪贴板拒绝见 `ic-node-prompt.test.mts` 与 `ic-node-prompt.spec.mts`。首测缺快照模块，补齐后单元测试 1 项和浏览器测试 2 项通过。403 由浏览器拦截模拟，剪贴板内容保持不变。迁移 IC-003、007 通过。

[改动清单与复跑结果](../evidence/ic-node-prompt/results.txt) · [prompt-html](../evidence/ic-node-prompt/prompt-html.png) · [prompt](../evidence/ic-node-prompt/prompt.png) · [prompt-copy](../evidence/ic-node-prompt/prompt-copy.png)

原版仅读，未运行回放。浏览器拦截外联，数据库、模型、资产服务使用隔离环境与合成样例。未连接生产或付费渠道。类型、业务接口、架构及提交钩子均通过。受影响范围包含全量验证，组合 verify 和合入签收归集成人。仅本地提交。回退按依赖倒序撤销对应提交，保留已写入的画布和资产版本。
