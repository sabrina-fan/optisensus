# IC-NODE-WRITEBACK · 节点结果恢复

版本　`a1e5e94b6` · [原票](../issues/IC-NODE-WRITEBACK.md)

复跑　`pnpm --dir apps/web exec playwright test ic-node-writeback.spec.mts --workers=1`

结果　断开重启、双窗口和改稿冲突 3 项通过。视频双输出、语音丢回执和混合失败重试 3 项通过。独立页关闭后正式画布恢复同一语音单，核对 2.5 秒播放与二次重开。

采用隔离测试库和合成素材，浏览器拦截外联。未回放原版、使用真实供应商或产生付费任务。

![writeback-html](IC-NODE-WRITEBACK/writeback-html.png)

![writeback-result](IC-NODE-WRITEBACK/writeback-result.png)

## 本地交付记录

责任终端 t1gb，工作树 `work/parity-node`。基线 `e7cec629f9ebdb7b1c5c8152bc36f15e1ffbfd29`，配置依赖 `39a5ae524`。实现 `a1e5e94b685c18cbd913423131a6ea669a2201be`，追加专测 `0fe31ed8a0ad34cfc80259a02f566fc257975a0e`。

原版 `[id]/canvas-client-page.tsx` 第 3592、5201 行。基线连线生成只为文本提供保存操作。新增派单前登记、按原单恢复和画布版本事务。来源、结果、固定版本、连线与任务去重一并核对。数据库增量表保留，回退代码不删回执。

独立 HTML 与 `/ic-001/canvas` 共用 `ic.nodeWriteback.nodeOrder`，POST `/api/ic/canvas/{workspaceId}/canvases/{canvasId}/node-orders`。HTML 登记、合成语音 API 受理后关闭页面。React 重开按原单恢复 2.5 秒音频，二次打开文档不变。仅一次合成和一次查询。

首败缺模块，随后重放因对象键序产生误冲突。规范化来源摘要并按生成回执核实版本后，`node --test apps/api/test/ic-node-writeback.test.mts` 通过 6 项。涵盖拒写、双窗、改稿、视频双输出、分张成功和失败混合及单项重试。分张失败采用合成失败档案，重试使用可成功的测试档案。浏览器 `ic-node-writeback.spec.mts` 通过 3 项。迁移 IC-003、007、008 及容器门禁通过。


原版仅读，未运行回放。浏览器拦截外联，数据库、模型、资产服务使用隔离环境与合成样例。未连接生产或付费渠道。类型、业务接口、架构及提交钩子均通过。受影响范围包含全量验证，组合 verify 和合入签收归集成人。仅本地提交。回退按依赖倒序撤销对应提交，保留已写入的画布和资产版本。
