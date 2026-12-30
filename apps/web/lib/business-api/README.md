# 工作台浏览器业务 API

从仓库根目录运行 `node tools/dev/business-api.mts`。脚本通过 Vite 构建四个 ES 模块，用 Chromium 禁止外联并实际加载，产物与 `coverage.json` 在 `.cache/business-api/`。同源测试页面应保留整个输出目录、共享分块和 Worker 文件。不要直接用 file 协议打开，不要将测试代理、账号或服务端凭据打入产物。

| 入口 | 适用范围 | 用例 |
| --- | --- | --- |
| ic.js | 无限画布 | `image.fetchImageProjects(workspaceId)` |
| cy.js | 剪辑与图书 | `editor.fetchEditorState(editor.editorBasePath(workspaceId, projectId))` |
| jm.js | 即梦 | `narration.createNarrationApi(workspaceId, projectId).load()` |
| shared.js | 公共能力 | `workspace.readSession()` |

React 可直接导入入口所指的同一个源模块。HTML 按需导入对应的命名空间。新增业务操作先在无 React 依赖的源模块中实现，组件只维护交互与展示。复用原有类型、响应解析、错误分支、请求取消、授权范围、金额单位和版本校验。生成结果未知时沿用原单的重试或查单逻辑。保留原接口各自的返回约定，不能把 HTTP 成功等同于业务成功。

## JM-001 示例

工作台宿主提供已核对的用户指纹、工作台详情、工作空间和项目编号。单页只装一次工作台守卫。已有 React 宿主沿用原守卫。独立页面在失权时隐藏旧数据、停止操作。切换项目或卸载时释放会话和守卫。

```js
import { accessGuard } from './shared.js'
import { narration } from './jm.js'

const release = accessGuard.installAccessGuard(window.fetch.bind(window), actor, detail, onLoss)
const session = narration.openNarrationSession(workspaceId, projectId, actor, onLoss)
const api = narration.createNarrationApi(workspaceId, projectId)
const snapshot = await api.load()
```

表单通过 `form.emptyNarrationForm()` 或 `form.formFromTask(task, snapshot.models.models)` 构造。调用 `api.save(task, draft, snapshot.models.models)`，新建传 null，更新传原版本任务。销毁时调用 `session.release()` 和 `release()`。服务端仍独立核验每次访问。

## 覆盖清单

各域同名 JSON 按功能编号列出命名空间。跨域使用完整名称，如 `shared.library`。构建报告中 `features` 关联编号与分组，`catalog` 列出分组下的可调用导出，包含工厂与辅助函数。它们的数量不能当作 HTTP 端点数量。服务端专用的 Next 管理操作不向静态页暴露。

IC-002、IC-004 是前端编辑操作，保存沿用画布接口。CY-017～020 待定。PL-003、PL-006 暂无独立浏览器客户端。以上条目保留空数组。新增功能时同步修改映射，运行 `pnpm exec vitest run tools/dev/business-api.test.mts`、浏览器构建及相应工作台的行为测试。
