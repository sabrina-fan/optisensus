# 工作台浏览器业务 API

React 页面和独立 HTML 共用同一套客户端、解析器和业务规则。React 直接导入对应源模块，沿用页面已有的工作台守卫和项目会话。只有独立 HTML 需要绑定 `host.js`。服务端仍逐次核验请求权限。

## 构建与核查

在仓库根目录先构建，成功后再生成离线报告。

```sh
node tools/dev/business-api.mts && node tools/dev/business-api-report.mts
```

- 第一条命令用 Vite 构建相对路径的 ES 模块，在禁止外联的 Chromium 中加载四域入口、检查工厂、用合成请求核对部分操作，并审计清单、源码和测试。输出目录为 `.cache/business-api/`。审计通过后写入 `coverage.json`。
- 第二条命令读取该目录的 `coverage.json`，生成 `coverage.html`。可按编号、工作台、客户端、路径或证据筛选。底部的 `remaining` 文件单独核查。生成报告不会重跑构建或业务测试。
- 构建或审计失败时，先看本次命令输出和本次生成的 `evidence.json` 中的 `errors`。核对缺失的导出、未登记请求、失效路径或环境依赖，修复后重跑。临时阻断单独记录，不能据残留分块、旧报告或缺少报告判断功能状态。

同源服务需保留同一批构建的入口、共享分块和 Worker 等资源的相对位置。构建不会复制 [example.html](./example.html)，由宿主以它为模板，在与入口同级的 URL 提供页面。不要用 `file://` 打开示范，也不要把测试代理、凭据或核查报告打入页面。

| 入口 | 适用范围 | 最小读取 |
| --- | --- | --- |
| `shared.js` | 工作空间、身份及跨工作台能力 | `workspace.readSession(signal)` |
| `ic.js` | 无限画布 | `image.fetchImageProjects(workspaceId)` |
| `cy.js` | 剪辑与图书 | `editor.fetchEditorState(editor.editorBasePath(workspaceId, projectId))` |
| `jm.js` | 即梦 | `narration.createNarrationApi(workspaceId, projectId).list()` |

`host.js` 管理页面生命周期，`contract.js` 统一调用结果。两者都是辅助入口。按当前工作台导入所需命名空间，公共能力从 `shared.js` 复用。共用客户端不授予其他工作台的访问权。

## SH-001 独立页面

同源服务端沿用正式项目页的已验证上下文，将 `{ actor, detail, projectId }` 序列化为 JSON，替换示范页 `script#context` 内的 `null`。将 JSON 中的 `<` 转义为 `\u003c`，页面响应设置 `Cache-Control: no-store`。未注入时示范页只显示打开提示。

- `actor` 是正式会话用户 ID 的 SHA-256 小写十六进制指纹。不要接受查询串、表单或本地缓存自报的身份。
- `detail` 是已核验的完整 `WorkbenchDetail`，含工作空间、工作台、授权、角色、权限和项目列表。`projectId` 必须属于该列表。不要在 HTML 中注入 Cookie、令牌或服务端密钥。

下面的模块用于已获授权的 JM 项目。页面提供 `<output></output>`，宿主用上面的上下文调用 `mount(scope, document.querySelector('output'))`，保存返回的释放函数。

```js
import { bindBusinessHost } from './host.js'
import { runBusinessCall } from './contract.js'
import { narration } from './jm.js'

export function mount(scope, output) {
  const host = bindBusinessHost({
    ...scope,
    clear: () => output.replaceChildren(),
    onLoss: () => {
      output.textContent = '访问已变化，请重新打开工作台。'
    },
  })

  const { detail, projectId } = scope
  host.run(
    async () => {
      const api = narration.createNarrationApi(detail.workspace.id, projectId)
      const result = await runBusinessCall(() => api.list())
      if (!result.ok) throw result.error
      return result.value
    },
    (tasks) => {
      output.textContent = '口播任务 ' + tasks.length + ' 个'
    },
    output,
  ).catch(() => {
    output.textContent = '暂时无法读取项目，请重新打开工作台。'
  })

  return host.release
}
```

`bindBusinessHost` 同步返回 `{ run, release, signal }`。它安装工作台守卫，并为 JM 打开口播会话。先绑定，再创建项目客户端。不要手动叠装守卫或跨绑定复用旧客户端。

- `run(read, render, target?): Promise<void>` 调用 `read(signal): Promise<T>`，读取前核对账号，读取后复核权限快照和账号，仍有效才调用同步的 `render(value)`。支持取消的客户端接收该信号。读取阶段不要写页面，也不要在异步渲染中绕开复核。
- 同一区域的读取共用稳定的 `target`，例如示例中的 `output` 元素。省略时按 `render` 函数身份区分区域，须复用同一个回调。新读取会结束对同一区域旧结果的等待，旧结果不能再回填。不同区域可并行。已经发出的请求仍可能完成，写操作仍须按业务规则防重。
- 切换项目或账号时先释放旧绑定，再用新核验的上下文挂载。重新绑定会自动释放同一窗口的旧实例。组件卸载时调用保存的 `release()`，整页离开时 `pagehide` 自动释放。重复释放安全，旧回执不会交给渲染函数。
- `clear` 应同步清空旧内容、缓存和媒体引用。失权或换号时先释放清理，再由 `onLoss(reason)` 提示重新进入。当前绑定的读取或渲染抛错时会清理并向调用方抛出，已释放的迟到结果会被忽略。宿主还应处理绑定本身的同步异常。中止浏览器请求不代表服务端任务已取消。

## 结果与冲突

`runBusinessCall<T>(call: () => T): Promise<BusinessOutcome<Awaited<T>>>` 只执行一次传入的函数。写成 `await runBusinessCall(() => clientCall())`，同步或异步返回值均可。按 `ok` 分支处理，成功的 `value` 保留原返回结构，例如 IC 项目列表在 `value.projects`，会话读取返回的 `Response` 仍须解析并校验正文。任务处于运行中也可能返回成功，最终状态需按原业务流程回读。

失败的 `error` 保留 `source`（`thrown`、`response` 或 `result`）、`raw`、`kind`、`message`、`checkOriginal` 及可用的 `code`、`status`。已有 catch 边界可同步调用 `normalizeBusinessError(raw)`，它只读元数据。需要解析失败响应正文时用 `runBusinessCall`，它在可读时读取响应副本。不要把原始回执直接展示给用户。

| 分支 | 处理 |
| --- | --- |
| `version-conflict` | 回读最新版本，保留用户编辑，确认差异后再提交。 |
| `price-conflict` | 重新报价并由用户确认，保留原金额单位和价格版本。 |
| `cancelled` / `rejected` | 分别处理取消和拒绝，按原客户端错误码提示。 |
| `uncertain` 或 `checkOriginal === true` | 优先核对原请求、原项目或原单。保留原幂等键和单号，按领域规则查单或恢复，禁止盲目重发。 |

建项冲突、原项目已删除或仅返回忙碌提示也可能要求核对原请求。`checkOriginal === false` 同样不授权自动重试。

- 每个新建项目表单持有一个 `shared.projectIntent.createProjectIntent()` 实例。原账号、工作空间、工作台和相同名称的同一次创建，在结果不明时由用户手动重试。取消或明确另建时调用 `reset()`，同名另建也要换键。
- JM 用 `narration.createNarrationApi(workspaceId, projectId)` 创建客户端。新稿调用 `api.save(null, form, models, intent)`。若显式传入 `intent`，由宿主按账号、项目和稿件保存这一标识，刷新或断回执后保持原值，明确另建时再生成新值。改稿传回原任务与版本，禁止用新建重试代替更新。
- JM 历史分段通过 `downloads.downloadSegmentArchive({ workspaceId, projectId, taskId, generation }, segmentIndex, versionNumber)` 下载。用当前任务的生成记录匹配唯一成功片段，校验授权版本、大小和摘要。缺少记录时停止历史下载。兼容调用省略 `generation` 时只能取当前片段，文件名里的数字不能证明版本。

## 操作与证据

各域同名 JSON 将功能编号映射到命名空间，跨域写完整名称，如 `shared.library`。同目录 `coverage/<域>.json` 按操作登记功能编号、入口、客户端或工厂成员、方法、路径、测试与原因。新增操作同步维护两层清单，并从实际入口验证结果和副作用。

- `coverage.json` 的 `features` 和 `catalog` 用于查找导出。`operations` 区分客户端请求（`api`）、页面本地行为（`local`）、服务端行为（`server`）、待定（`pending`）和缺口（`gap`）。`gaps` 还收录待定及缺入口或测试的记录。函数数量不能换算成端点数或业务覆盖率。
- 分开核对授权签发、浏览器原生消费与客户端下载。例如预览客户端申请租约后，`video.src` 才会原生 GET 授权地址。原生播放可能登记为 `local`，仍会发生网络请求。结合 `media` 和实际消费点核对用途。签发成功不能证明播放、下载或分片上传成功，`{grantUrl}` 仅表示运行时授权地址。
- `evidence.json` 的 `trace` 记录合成探针观察到的客户端、动词和路径。`evidence` 提供入口、源码位置和测试断言线索，`staticOnly` 标出未被探针观察到的客户端。按操作逐条比对，登记了测试文件或同名客户端不代表该场景已运行。复用同版本有效证据，变更字段时核对编辑、保存、重开、最终请求、产物与重复提交等副作用。
- `placeholders` 对应 CY 待定入口，`manual` 列出仍需核验的 JM 真人授权、生产模型或真实样片场景。合成回放不能替代真实验收。功能缺口看各域 `gap` 的 `reason`，临时审计失败另查本次错误。

宿主与调用契约分别见 [business-host.spec.mts](../../test/business-host.spec.mts) 和 [business-contract.spec.mts](../../test/business-contract.spec.mts)。核查示范时使用合成上下文，拦截请求并禁止外联。
