# IC-NODE-CONFIG · 节点生成模式与音频参数

**What to build:** 复验从视频节点进入编辑，以及文本、图片、视频、音频生成模式切换与参数回读。

**Blocked by:** IC-003、SH-004

**Status:** done

**验收证据**　evidence/IC-NODE-CONFIG.md

**原任务归属**　IC-NODE-CONFIG

**增量覆盖**　IC-003、IC-008、SH-004

**产品追溯**　画布第二批 复核 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　复用 canvas-node-request.ts 和模型目录。统一能力读取、参数校验与不支持提示，具体视频字段由 C 和 D 各票负责。

**改动边界**　先对照原版与现有入口留证，仅补已复现的等价性缺口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 切换节点和模式后再返回，保留草稿与引用。按获准能力核对音色、语速、格式、语言、指令和参考音频的提交与回显。
- [x] 切换至不兼容模型或参考音频失效时提示具体字段，保留编辑并阻止误投。构造非法请求也须由服务端拒绝。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

## 交付证据

2026-12-30，t1g7，基线 `4d9b4313b`，节点设置 `67e99b2e9`，IC-R0111 补验见本记录同批提交。原版只读追溯 InfiniteCanvas 的 `canvas-config-node-panel.tsx:35,53,177–185`、`canvas-audio-settings-popover.tsx:117–123`、`canvas-client-page.tsx:1441,1486`。

- 首败为旧引用失效及未获授权格式仍可提交、React 无生成模式入口。独立 `apps/web/test/support/ic-node-config.html` 挂载于 `/settings.html`，保存音频 Lake、0.75 后，React `/ic-001/canvas` → 连线生成切换四种模式和节点，改为 Amber、1.25 和新正文。受限模型拒绝，模拟 412 后旧值仍在，重试并刷新，单次合成请求采用新值。格式、语言、指令按发布枚举和长度定向测，未获授权参考音频拒绝，未实测可用参考音频渠道。
- IC-R0111 首败为复制配置不带原片，右键缺编辑视频，旧编辑节点可被当成普通视频提交。独立 `ic-node-config.edit.html` 挂载于 `/edit.html`，再从正式画布原片右键编辑。两端共用 `videoEdit`，保留源节点、素材版本和独立连线，修改要求保存重开后普通模型禁投，生成请求为零。多片段模型能力待定。
- 两端共用 `canvas.openCanvas`、`saveCanvasDocument`，GET `/api/ic/canvas/{ws}/canvases/{id}`、PUT 同路径 `/document`。模型与任务复用 `canvasNodes.nodeProfiles` 和 `runNodes`，GET `models/capabilities`、POST `speech/syntheses`。无新增接口及数据库权限。隔离 PostgreSQL，模型为合成模拟，非法参数拒绝和幂等重放由 API 专测核对，浏览器拦外联。
- 根目录 `pnpm --dir apps/web exec playwright test ic-node-config.spec.mts business-fields-ic-node.spec.mts ic-node-video-edit.spec.mts` 分跑 6 + 2 通过。API 在 `apps/api` 运行 `node ../../tools/dev/node-test.mts --test-concurrency=1 test/speech-synthesis-boundary.test.mts test/speech-synthesis-http.test.mts test/qa-ictext-nodes.test.mts`，15 项通过。截图 `.cache/config/{html,react,edit-html,edit-react}.png`。原版未运行，未走真实渠道或付费任务。架构、TS7 已验设置，组合全量验证交集成人。
