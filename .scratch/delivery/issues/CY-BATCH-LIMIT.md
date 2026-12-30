# CY-BATCH-LIMIT · 查看并选择制作并发

**What to build:** 提交前选择自动或手动并发，按实际生效值展示执行数、排队数和上限。

**Blocked by:** CY-015

**Status:** done

**原任务归属**　CY-BATCH-LIMIT

**增量覆盖**　CY-015

**产品追溯**　19 20 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 19](../follow-up/asset-library/README.md)

**复用核对**　原版同时制作选择与队列概览。复用已有资源限制与任务调度。

**改动边界**　本批并发偏好、服务端上限校验和状态显示。禁止新增独立调度器或放开平台配额。 负责并发设置和统计控件，不重写批次列表。

## 验收标准

- [x] 验证自动、最小值、允许上限和超限。客户端伪造数值不能突破服务端限制。
- [x] 模拟额度变化和刷新，统计与实际执行状态一致。保留顺序、成功结果、失败补交及原有计量。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 交付记录

**负责人**　t1g6 · work/parity-batch · CY-015 已完成

**验收证据**　evidence/CY-BATCH-LIMIT.md

**写入文件**　apps/api/src/book-creation-batch-{operations,preplan,queue,runner}.ts、books/creation-{api,batch-types}.ts、apps/api/package.json、apps/web/lib/book-studio-creation-batch-client.ts、图书目录 StudioBatch{Queue,Controls}.tsx、StudioCreation{Panel,BatchView}.tsx、useStudioCreation{,Actions}.ts 及专属 HTTP 与浏览器测试、HTML 夹具。详见同提交文件清单。

首败为手动 1 被拒，自动摘要兼容、上限 2、超限 400、改值 409、重启降额和补交均通过。同账号 HTML 与 React 实测通过，复跑、截图与未验范围见[证据](../evidence/CY-BATCH-LIMIT.md)。
