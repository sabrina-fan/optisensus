# IC-LIB-NODE · 画布节点与个人库双向选用

**What to build:** 从节点工具条把有权使用的内容保存到个人库，再从库中选到新画布。

**Blocked by:** SH-LIB-PRIVATE、IC-003、SH-MEDIA-SAVE

**Status:** done

**验收证据**　evidence/IC-LIB-NODE.md

**负责人**　t1g1

**写入文件**　Optisensus/.scratch/delivery/evidence/ic-lib-node/library.png、Optisensus/.scratch/delivery/evidence/ic-lib-node/reopen.png、Optisensus/.scratch/delivery/evidence/ic-lib-node/retry.png、Optisensus/.scratch/delivery/evidence/ic-lib-node/standalone.png、Optisensus/.scratch/delivery/issues/IC-LIB-NODE.md、Optisensus/apps/api/src/canvas-archive-import.ts、Optisensus/apps/api/src/canvas-archive-preview.ts、Optisensus/apps/api/src/canvas-library/controller.ts、Optisensus/apps/api/src/canvas-library/inline.ts、Optisensus/apps/api/src/canvas-library/receipt.ts、Optisensus/apps/api/src/canvas-library/service.ts、Optisensus/apps/api/src/canvas-library/source.ts、Optisensus/apps/api/src/canvas-personal-import-resources.ts、Optisensus/apps/api/src/canvas-personal-import.ts、Optisensus/apps/api/src/canvas-png-storage.ts、Optisensus/apps/api/src/personal-assets/store-create.ts、Optisensus/apps/api/src/personal-assets/store-library-node.ts、Optisensus/apps/api/src/personal-assets/store.ts、Optisensus/apps/api/test/ic-lib-node.test.mts、Optisensus/apps/web/app/ic-001/canvas/BoardLibrary.module.css、Optisensus/apps/web/app/ic-001/canvas/BoardLibrary.tsx、Optisensus/apps/web/lib/ic/canvas/library-node-client.ts、Optisensus/apps/web/test/ic-lib-node-offline.spec.mts、Optisensus/apps/web/test/ic-lib-node.spec.mts、Optisensus/apps/web/test/support/ic-lib-node.html、Optisensus/infrastructure/database/prisma/business/migrations/20270101182000_ic_library_reuse/migration.sql、Optisensus/infrastructure/database/test/ic-library-reuse.test.mts

**已交接的公共文件**　Optisensus/apps/api/package.json、Optisensus/apps/api/src/app-controller-registration.ts、Optisensus/apps/api/src/canvas-http.service.ts、Optisensus/apps/web/app/ic-001/canvas/BoardToolbar.tsx、Optisensus/apps/web/lib/business-api/coverage/ic.json、Optisensus/apps/web/lib/business-api/ic.json、Optisensus/apps/web/lib/business-api/ic.ts、Optisensus/infrastructure/database/package.json。按 t1fx 的登记补丁或单点交接完成写入，保留同路径已有用例，交回组合线程。

**原任务归属**　IC-LIB-NODE

**增量覆盖**　IC-011、IC-003

**产品追溯**　03 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 06](../follow-up/asset-library/README.md)

**复用核对**　原版节点工具条“存素材”。复用 IC-011 条目、IC-003 节点和当前版本引用。

**改动边界**　画布节点、个人素材入口及授权写入。与提示词收藏、跨画布剪贴板分开。

## 验收标准

- [x] 分别验证可用的文字、图片、音视频类型，保留来源版本。已有资产不重复上传。
- [x] 新画布使用后删除原节点，合法副本仍可用。只读或已撤权节点不可越权保存。
- [x] HTML 与 React 用同一操作回读结果，连续点击不产生重复条目。
- [x] 复用已保存的项目版本。尚未持久化时由 SH-MEDIA-SAVE 完成保存，失败时不可生成悬空收藏。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 增量交付记录

- t1g1 从 7edc5e8a4 快进至 68f69fde4，含 SH-LIB-PRIVATE 与 SH-MEDIA-SAVE。提交用本票路径的 git log -1 核对，组合签收留 t1fx。
- 只读核对 references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/components/canvas-node-hover-toolbar.tsx 的存素材入口。原版文字、图片、视频之外，按票覆盖音频。未运行原版。
- 独立 HTML 在 apps/web/test/support/ic-lib-node.html，正式入口 /ic-001/canvas 选中单节点后点击存素材。两端共用 ic.canvasLibrary.saveNode，POST /api/workbench/workspaces/{workspaceId}/workbenches/ic/canvas-library/{canvasId}/nodes/{nodeId}。服务端读取当前会话与锁定的画布版本，拒绝客户端代传正文或归属。
- 从创作工具进入我的素材，按原始个人条目 ID 选入目标画布，PUT canvases/{canvasId}/document 复用 IC-011。CanvasProject 与 Project 分表，画布固定版本沿 IC 引用和持有链，不把画布 ID 当普通项目。来源不明的旧内嵌素材和旧 ZIP 保留原有使用范围。
- 业务首败为旧 API 404，旧复制链在固定版本约束下返回 409。临时上传故障原先仍返回 200。模拟中台与合成库复跑见 apps/api/test/ic-lib-node.test.mts 和 infrastructure/database/test/ic-library-reuse.test.mts。离线浏览器用 apps/web/test/ic-lib-node*.spec.mts，拦截外联。
- 模拟中台 API 5 项通过。新 ZIP 和 PNG 核对服务端本人引用，派生任务匹配成功回执。临时拖入由 IC 保存文档复用上传与持有能力，上传成功后在锁定文档的事务内登记，普通重存不重复上传。SH-MEDIA-SAVE 无可直接用于 CanvasProject 的普通项目交付接口。旧来源、跨账号伪造、撤权、竞争、持有失败均覆盖，派生任务本人回执未做专门端到端验证。
- 复跑命令在 apps/api 下为 `node ../../tools/dev/node-test.mts --test-timeout=180000 test/ic-lib-node.test.mts`，在 infrastructure/database 下为 `node ../../tools/dev/node-test.mts --test-timeout=180000 test/ic-library-reuse.test.mts`。空库、重跑、角色拒绝通过。归档回归 23 项，个人素材、派生与导演台等回归 78 项通过。
- 离线执行 `pnpm --dir apps/web exec playwright test -c playwright.config.mts ic-lib-node`，入口含加号导致首次文件选择超时，改按导入素材按钮名定位后 5 项通过。新画布使用后删除来源，重开可显示图片、播放视频和音频。模拟响应丢失后两次请求同键，个人库只新增一项。
- 实测截图见[独立页](../evidence/ic-lib-node/standalone.png)、[节点入库](../evidence/ic-lib-node/library.png)、[删除原画布后重开](../evidence/ic-lib-node/reopen.png)、[回执丢失重试](../evidence/ic-lib-node/retry.png)。
- 未使用生产或付费服务。完整 verify 及容器组合验证由 t1fx 负责。回退先撤入口与调用方，保留现有固定版本、引用和持有，数据库迁移不原地回删。
- 最终 API 与 Web 构建、pnpm typecheck、pnpm architecture 通过。架构首轮发现所有权登记、类型循环和复杂度问题，已拆开并按模块归属复测，可维护性新增提醒为零。额外按整文件运行变更行规则时，BoardToolbar 既有菜单 style 对象触发性能提示，原行未修改。pnpm affected --plan 指向全量，按父线程分工保留组合验证。
