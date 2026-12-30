# IC-DELETE-SCOPE · 确认后删除选中或全部画布

版本　t1g1 在 `work/parity-archive` 以 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64` 为基线，接续 `8f8ff4480` 的多选列表。提交 `62b13ea89b41d00fa46d8b7a2213a970e6b6c37a`。

复跑　离线依赖和测试 PostgreSQL 就绪后，从仓库根目录运行下列命令。

```sh
pnpm build:business
pnpm --dir apps/web exec playwright test -c playwright.config.mts ic-delete-scope.spec.mts ic-archive-multi.spec.mts
(cd apps/api && node --test --test-concurrency=1 test/canvas-http.test.mts test/canvas-reference-http.mts)
```

结果　Chromium 联合复跑 6 项通过，其中删除 4 项。后端画布与引用专项 26 项通过。独立页先验证删除两张保留第三张，正式项目列表首败为找不到「删除选中」。加入确认及逐项回执后，503 测试拦截器提前放行请求，改为只拦首次 DELETE 后通过。

- 原版 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/page.tsx` 提供删除选中和删除全部。按产品决定 A，打开确认框时固定工作空间内可见的活动画布 ID、名称和版本，列明范围、数量和对象。只读列表隐藏批量删除，不涉及节点清空。
- 测试夹具 `/canvas-batch.html` 和正式页 `/workbench/ic`、`/ic-001/canvas` 复用 canvas 客户端。相对 `/api/ic/canvas/{workspaceId}/canvases`，listCanvases 读列表，openCanvas 逐张 `GET /{id}`，版本一致才由 manageCanvas 携 expectedVersion 执行 `DELETE /{id}`。未新增批量删除路由、跨仓契约、资产清理或权限配置。
- 独立页和项目页三选二，先取消再确认，取消无删除。独立页刷新只剩未选项。项目页双击确认，第二项模拟一次 503，回执分别显示已删除和未删除。重试只请求失败项，删除请求顺序为 2、1、1。刷新仍能看到第三张。
- 归档页确认全部两张期间，另一路改名一张并新建一张。仅原版本未变化的画布收到 DELETE，列表回读保留改名项和新建项。只读账号两处均无批删入口。后端专项核对跨空间 404、只读 403、重启后版本只增加一次、删除源画布后独立副本仍可用。
- [全部确认](ic-delete-scope/scope.png) 和 [部分失败](ic-delete-scope/retry.png)。文件见 `git show --name-only 62b13ea89b41d00fa46d8b7a2213a970e6b6c37a`，可单独回退该提交，保留多选导出。未再改 CanvasArchiveWorkspace。
- 使用 pstack 行为测试、幂等与产物核验、Matt implement/tdd、finesse-ui 和 verify-optisensus，frame-smith 仅参考动效。只用合成账号、隔离工作空间和本机平台模拟，拦截外联。未回放原版，未连真实 COS，未用生产或付费服务。仅本地提交，留组合全量验证及业务签收，未推送或运行远端 CI。

两票组合　`pnpm architecture` 初次超时，复验发现 CanvasBatch 函数过长，拆分后通过，可维护性提醒 0，新增重复率 0.00%。`pnpm affected --plan` 指向全量验证，按 t1fx 分工由组合批次统一跑 `pnpm verify`。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
