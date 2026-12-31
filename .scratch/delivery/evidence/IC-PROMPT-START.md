# IC-PROMPT-START · 首页发起创作

[执行票](../issues/IC-PROMPT-START.md) · IC-001、IC-010 · 基线 `2a9ce232ebc98443e68555f868d026a27ec81da0`。实现和证据同一提交，可用 `git log -1 --format=%H --diff-filter=A -- apps/web/test/ic-prompt-start.spec.mts` 查询。

原版只读核对 `InfiniteCanvas/upstream/web/src/app/(user)/page.tsx` 第 178–194 行。原版创建后交接助手请求。按第三批决定 D 保留空白新建，多行需求只在当前标签页按账号、空间和画布暂存，成功后清除原文，地址只含空间与画布 ID。

版本　首页创作 `d300f2302`，JM 只读回归 `58955d1d7`，组合 `63e4c4efb`。

复跑　在 apps/web 运行 `pnpm exec playwright test --workers=1 --global-timeout=265000 ic-prompt-start.spec.mts ui-p0-ic-entry.spec.mts`。

结果　多行原文、并发建项、丢回执恢复、切号与跨空间共 9 项，首页及窄屏导航 2 项通过。恢复请求逐次核对画布、动作与空响应，创建和保存各写入一次。

## 首败与复验

独立 HTML 和正式 React 均找不到「创作需求」。旧接口对两个带请求键的并发创建均返回 400。日志在本工作树 `.cache/prompt/red.log` 和 `create-red.log`。

先验 `apps/web/test/ic-prompt-start.html`，再从 `/workbench/ic?workspaceId=…` 到 `/ic-001/canvas`。两端用同一合成账号，输入「清晨的海岸」换行「第二幕保留海鸥，画幅 3:2。」。空白不可发，双击只建一张，助手历史与模拟模型调用保留原文。发送按现有首个可用文本档案、无工具授权的只读轮次执行，未变更模型授权、预算、确认和计量协议。

- `canvas.manageCanvas` 调用 `POST /api/ic/canvas/{workspaceId}/canvases`。可选 UUID 仅用于未命名空白创建。服务端按命名空间、工作空间、工作台、用户和请求键查原单，用项目主键处理并发。并发同键 201 返回同一画布，只增一张。异账号或空间分开，未开通和只读拒绝，错误键与改名重放 400。未新增表、权限和跨仓接口。
- `assistant.loadTextCapabilities` 读取文本模型，`assistant.runAssistant`、`assistant.readDialog` 在上述画布路径下调用 `POST /{canvasId}/assistant/run` 与 `POST /{canvasId}/assistant/history`。创建回执丢失后刷新保留输入，复用请求键找回原图。发送 503 后在原图查询并同键重试，丢弃成功响应再刷新只查历史。回退无重发，模拟网关只收到一次模型调用。切号或切空间后迟到响应未跳转或续发。
- 原空白新建、保存、重开和下载回归首次将查询计为写入。逐条核对 [4 次真实查询](IC-PROMPT-START/node-orders.json) 均为当前画布 `resume`、200、空结果和空错误。保留仅 `POST canvases` 和 `PUT document` 两项写入的原断言。窄屏返回后等待列表就绪再验证工具链接处于视口。

## 复跑

隔离 PostgreSQL、合成账号和模型模拟器，浏览器拦截外联。未运行原版、生产、真实供应商或付费任务。未验证实际账单，组合全量验证由 t1fx 负责。

- 仓库根目录运行 `pnpm build:business` 和 `pnpm typecheck`。HTTP 回归 `node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=150000 apps/api/test/canvas-http.test.mts apps/api/test/canvas-assistant-http.test.mts` 通过。
- 在 `apps/web` 运行 `pnpm exec playwright test ic-prompt-start ui-ux-studio-entries ui-p0-ic-entry --reporter=line`。联合回归 24/24，含本票 9 项及独立提交的 JM 只读测试。另验 `ic-010-assistant.spec.mts` 两项通过。见 `.cache/prompt/delivery.log`、`api-regression.log` 和 `web-regression.log`。

![独立 HTML 发起](IC-PROMPT-START/HTML-home.png)
![独立 HTML 回读](IC-PROMPT-START/HTML-sent.png)
![正式首页](IC-PROMPT-START/React-home.png)
![原画布重试](IC-PROMPT-START/React-retry.png)
![助手多行原文](IC-PROMPT-START/React-sent.png)
