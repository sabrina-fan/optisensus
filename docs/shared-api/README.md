# 四域共享 API 开发手册

从[功能地图](map.md)按编号查操作，再点客户端查看参数、返回和实现。直接查域可进入 [IC 无限画布](ic.md)、[CY 剪辑与图书](cy.md)、[JM 口播](jm.md)、[Shared 公共能力](shared.md)。[服务端反查](routes.md)列出挂载方法和控制器。浏览器只通过同源入口调用。

## 最小读取

下面是可导入的 ES 模块。示例把四种读取放在一起便于验证，各自独立使用。每次只在已核验的空间和项目内调用所属域的函数。测试夹具共用合成 ID，实际项目不能跨台复用。构建及宿主注入见[客户端说明](../../apps/web/lib/business-api/README.md)。

```js
import { runBusinessCall } from './contract.js'
import { workspace } from './shared.js'
import { image } from './ic.js'
import { editor } from './cy.js'
import { narration } from './jm.js'

export const readSession = signal => runBusinessCall(() => workspace.readSession(signal))
export const listImageProjects = workspaceId => runBusinessCall(() => image.fetchImageProjects(workspaceId))

export function readEditor(workspaceId, projectId) {
  const base = editor.editorBasePath(workspaceId, projectId)
  return runBusinessCall(() => editor.fetchEditorState(base))
}

export function listTasks(workspaceId, projectId) {
  const api = narration.createNarrationApi(workspaceId, projectId)
  return runBusinessCall(() => api.list())
}
```

四个函数都返回 Promise。先判断 `ok`，再读 `value`。会话返回原始 Response，调用方仍要核验正文和账号。图片返回含 `projects` 的对象。工程返回 `initialized`、`currentRevision`、`revisions`、`active` 等字段。口播返回任务摘要数组。上面的示例只演示单次读取。换号、重绑、重新授权应由宿主管理。

## 地图怎么读

- 功能编号取自[架构清单](../Optisensus.md)。同一操作可服务多个功能，同一客户端可发多个请求。每域先列功能索引，再列操作、方法、路径、页面入口、测试和历史矩阵行，末尾是客户端签名。工厂先看左侧的创建参数，再调右侧的成员。签名链接指向声明文件，可沿类型名查结构。构造器和本地辅助函数也可能导出。
- **实际可用（离线读取）** 只标本次示例直接断言的读取场景。合成空项目列表和未初始化工程验证了解析，不覆盖有数据的完整项目。**边界** 包括纯本地、原生媒体消费、服务器内部处理、等价入口和明确不做的事项。**待验证** 表示本轮缺少该操作完整业务断言或真实证据。历史通过记录仍按原版本和场景使用。
- “示例读回通过”表示相同客户端、方法、路径经合成响应验证。换号清空、重绑和写前权限复核等额外动作单独判断。“合成探针”只观察 fetch、链接或 URL，可能含拒绝和重试。其余 API 本轮仅静态核对。旧表链接指向 [ed77d913c 核查记录](../../.scratch/delivery/evidence/ENG-API-INTEGRATION/README.md)，按功能、操作、入口、客户端、方法、路径、测试和类型精确关联。“旧用例请求”来自同测试文件的历史观测，含拒绝与重试。登记测试不计本轮执行。
- “成功 DTO 已绑定”指 [api-types](../../tools/dev/api-types.mts) 从控制器投影并绑定的[成功契约](../../apps/web/lib/business-api/generated/contracts.ts)。其他签名来自 Web TypeScript 项目。“仅模板匹配”按动词和直连路径找候选，忽略查询值。BFF 导出校验覆盖路由和方法，未证明转发、响应、权限或副作用。无直连匹配时先查专用代理和授权地址，内部路由不能直接开放给页面。

## 会话、传输和错误

使用 [host.js 对应源码](../../apps/web/lib/business-api/host.ts) 的 `bindBusinessHost` 绑定同源服务端已核验的账号指纹、工作台详情与项目。项目须在该账号项目列表内。宿主读取用 `run(read, render, target)`，同一区域复用 target。只在复核成功后的 render 更新内容。切号、撤权或换项目时释放旧绑定并清空媒体和缓存。服务端逐次核对空间、工作台、项目、角色和用途。普通项目权限不能代替平台管理权限。

[身份代理](../../apps/web/lib/identity-proxy.ts) 将 /api/workbench 转到 /v1/workbench，/api/auth 保持前缀。按白名单传会话和请求头。工作台的图书页图、教程媒体、剪辑下载和历史授权走[专用分支](../../apps/web/app/api/workbench/[...path]/route.ts)。[通用转发](../../apps/web/lib/bff/forward.ts) 禁止重定向、不缓存，合并请求取消与超时。非 GET 经[来源检查](../../apps/web/lib/bff/boundary.ts)，[媒体守卫](../../apps/web/lib/bff/media.ts) 还检查 GET 来源和会话。

| 错误或信号 | 调用方处理 |
| --- | --- |
| 401、403、`*_ORIGIN_FORBIDDEN` | 过期重新登录，失权清空并重新进入，来源错误检查同源部署。不要换空间重试 |
| 400 `*_BODY_UNREADABLE`、413 `*_PAYLOAD_TOO_LARGE` 或 JM_DRAFT_TOO_LARGE | 检查[正文限制](../../apps/web/lib/bff/body.ts)、编码和大小，保留编辑内容 |
| 499 FRAME_JOB_ABORTED、AbortError、cancelled | 停止本地等待，服务端任务另查。仅有对应业务停止接口时才提交停止 |
| 503 `*_UPSTREAM_UNAVAILABLE`、408、网络错误、未确认回执 | 上游 5xx、超时或传输中断可能合并成 503。记录原键与任务号，先回读再决定 |
| 409 PRICE_CHANGED、price-conflict | [重新报价](../../apps/api/src/model-price-binding.ts)，核对币种、单位、价格版本和用户确认，不能静默按旧价发送 |
| version-conflict | 保留本地编辑，回读版本，展示冲突并确认合并。409 和 412 都可能出现，优先识别业务码 |

[runBusinessCall](../../apps/web/lib/business-api/contract.ts) 单次执行。失败取 `error.source`、`kind`、`code`、`status`、`message`、`checkOriginal`。原值在 `raw`，避免记录凭据或签名地址。区分抛错、非成功 Response 和业务失败结果。HTTP 成功时 attempt、task 或 invocation 也可能处于 uncertain、unknown、recovering。查原单标志为假也不能自动重发。支持 signal 的方法才能接收中止信号，客户端和代理各自计时。超时不证明未受理。

## 四域写入与恢复

### IC 无限画布

[画布](../../apps/web/lib/canvas-archive-client.ts) 的 saveCanvasDocument 接收空间、画布、expectedVersion、文档和可选导入项。遇 [412 CANVAS_VERSION_CONFLICT](../../apps/api/src/canvas-http-policy.ts) 用 openCanvas 核对当前文档和已生成产物，避免再次计费。[画布代理](../../apps/web/lib/canvas-archive-proxy.ts) 普通 15 秒、媒体及助手运行 60 秒、归档 120 秒。

[图片](../../apps/web/lib/image-creation-client.ts) 保留任务 ID、幂等键、快照和调用号。已知调用号用 collectImageGeneration 回收。lookupImageTask 只处理带 split 或 lookupOnly、单张且有模型及配置版本的快照。[视频](../../apps/web/lib/video-generation-client.ts) 先预检和核价确认。断回执用 recoverVideoGeneration 传原 path、purpose 和 idempotencyKey。核对任务、用量、产物版本后下载，未知结果不另建订单。

### CY 剪辑与图书

[原稿](../../apps/web/lib/manuscript-client.ts) 保存时随修订提交 expectedRevision，冲突先读当前工程和目标历史修订。[批注补丁](../../apps/web/lib/edit-revision-retry.ts) 按账号、路径、请求与批注时间生成意图。重开匹配原键和创建人后刷新已有补丁。遇 [409 EDIT_REVISION_VERSION_CONFLICT](../../apps/api/src/edit-revision/errors.ts) 重选版本再绑定。图书 [412 BOOK_VERSION_CONFLICT](../../apps/api/src/book-http-support.ts) 回读后合并。

图书工作室代理 360 秒，审批与剪辑交接或导出路径 120 秒。[抽帧](../../apps/web/lib/frame-jobs-proxy.ts) 普通请求 30 秒，事件流随请求取消，断流应回查原任务。[库代理](../../apps/web/lib/library-proxy.ts) 新增 items 为 120 秒，其余 15 秒。预览签发、原生播放、下载保存分别验收。

### JM 口播

在已绑定会话内创建 narration 客户端。新稿 save 传 null、表单、模型和持久化的 intent，断回执重用同一稿件意图。改稿传原任务与版本。[409 JM_TASK_CONFLICT](../../apps/api/src/jm/errors.ts) 需要重读任务。[JM_TASK_VERSION_INVALID](../../apps/web/lib/narration-client.ts) 是本地版本拒绝，不当作断网。普通[口播请求](../../apps/web/lib/narration-request.ts) 默认 15 秒，校准等 30 秒，部分校准代理 25 秒。[生成客户端](../../apps/web/lib/jm-generation-client.ts) 60 秒，代理可能更早结束。

从预算行取得价格版本再[提交](../../apps/web/lib/narration-generation-api.ts)。[恢复键](../../apps/web/lib/narration-generation-retry.ts) 隔离账号、空间、项目、任务、轮次、模式、片段和报价。旧 studio 键只能查单。JM_GENERATION_CONFLICT 不能直接判定为明确拒绝。先 fetchJmGeneration，必要时 refreshJmGeneration 带 attemptId、expectedVersion。stopJmGeneration 后核对迟到回执及预留释放。[历史下载](../../apps/web/lib/jm-downloads.ts) 提供 generation、片段序号和版本，核对授权版本、大小和摘要。

### Shared 平台与共享能力

会话读取和通用身份代理默认 5 秒。[建项](../../apps/web/lib/project-intent.ts) 每张表单使用一个 createProjectIntent 实例。账号、空间、工作台和名称相同的未确认提交保留原键，用户明确另建时 reset。PROJECT_CREATE_CONFLICT 和 PROJECT_CREATE_DELETED 先核原项目。[草稿](../../apps/api/src/draft-action.ops.ts) 遇 409 DRAFT_VERSION_CONFLICT 先取最新版本。管理员设置走 shared.admin，预算待核、结算和冲正留在服务端。

[分片](../../apps/web/lib/upload-part.ts) 从 1 开始，单次请求 60 秒，隔离凭据。代理 PUT 与直传分开。直传按摘要、长度和类型 prepare，PUT 禁止覆盖，409 或 412 仍须 confirm 核对分片号、长度与 SHA-256。UPLOAD_PART_MISMATCH 不得算成功。授权地址来自运行时，按用途、期限、对象版本使用，过期重签原版。不要把授权地址写入文档或日志。

[模型金额](../../apps/web/lib/model-money.ts) 仅对匹配的生成和调用路径设置 X-Optisensus-Money 为 CNY。区分报价、预留、实耗、释放和冲正。按原订单、调用和用量标识对账，实扣未知保留待核，不记零元。见[历史 JM 证据](../../.scratch/delivery/evidence/QA-JM.md)和[回环故障模拟](../../.scratch/delivery/evidence/BACK-recovery/README.md)。[真实验收](../../.scratch/delivery/evidence/QA-REAL-ACCEPTANCE.md)仍需 IC-013 同版桶对象与原单、JM-003 真人授权和生产回执、JM-013 同版成片、台词时间轴及识别原件。当前离线记录不足以签收。

## 再生成与门禁

仓库根目录使用锁定依赖和已安装的 Playwright Chromium。`api:docs:write` 只写本目录的地图、四域和路由六份 Markdown，`api:docs` 比较生成结果并从本手册提取示例，临时构建写入 .cache/back-apidocs，浏览器请求由本地夹具拦截。`api:types` 核对控制器投影与生成契约；`api:guard` 以固定提交 `b52e2b2e9` 重建隔离基线，检查新增绕行、重复实现、缺口和覆盖倒退。`pnpm verify full` 串行运行三项，CI 保留完整 Git 历史以取得基线对象。

```sh
pnpm api:docs:write
pnpm api:docs
pnpm api:types
pnpm api:guard
```
