# IC-NODE-MEDIA-EDIT · 媒体原位替换

版本　`2d6065bcd` · [原票](../issues/IC-NODE-MEDIA-EDIT.md)

复跑　`pnpm --dir apps/web exec playwright test ic-node-media-edit.spec.mts --workers=1`

结果　测试宿主的假视频与授权域不符导致预览 502，改用同源合成短片。两端 3 项、服务端 3 项通过，视频撤销重开、图片上传失败后重试通过。音频仅服务端验证。

采用隔离测试库和合成素材，浏览器拦截外联。未回放原版、使用真实供应商或产生付费任务。

![media-html](IC-NODE-MEDIA-EDIT/media-html.png)

![media-picker](IC-NODE-MEDIA-EDIT/media-picker.png)

![media](IC-NODE-MEDIA-EDIT/media.png)

## 本地交付记录

责任终端 t1gb，工作树 `work/parity-node`。基线 `e7cec629f9ebdb7b1c5c8152bc36f15e1ffbfd29`，配置依赖 `39a5ae524`。实现 `2d6065bcdc069260b8c566f36d10f43eb0ae1e0e`。

原版 `components/canvas-node-hover-toolbar.tsx` 第 202 行。基线快捷栏只覆盖图片工具。现从 `/ic-001/canvas` 单选图、音、视频，沿用现有项目选材和上传客户端。独立 HTML 与 React 共用 `ic.nodeMediaEdit.replaceNodeMedia`，POST `/api/ic/canvas/{workspaceId}/canvases/{canvasId}/node-media`，核验项目授权与固定版本再按画布版本写入。

首败缺模块，随后测试授权异源和假视频导致预览 502。改用仅节点专测启用的同源网关与合成短片，保持默认夹具。两端按同一账号、源稿和视频版本分别替换。取消、401、403、412 和上传 503 均保持原稿。重试、撤销、重做和重开通过。音频仅覆盖服务端替换。服务端 `ic-node-media-edit.test.mts` 和浏览器 `ic-node-media-edit.spec.mts` 各通过 3 项。迁移 IC-002、003 通过。


原版仅读，未运行回放。浏览器拦截外联，数据库、模型、资产服务使用隔离环境与合成样例。未连接生产或付费渠道。类型、业务接口、架构及提交钩子均通过。受影响范围包含全量验证，组合 verify 和合入签收归集成人。仅本地提交。回退按依赖倒序撤销对应提交，保留已写入的画布和资产版本。
