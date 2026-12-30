# IC-ARCHIVE-MULTI · 多选画布导出 ZIP 并导回

版本　t1g1 在 `work/parity-archive` 从 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64` 实现，提交 `8f8ff4480a08b670536cda6f1614a146f3611dfb`。复核 `ff19042cb` 与 `334198308`，只调用前者交接的画布客户端，后者为 IC-015 下载授权。

复跑　离线依赖和测试 PostgreSQL 就绪后，在仓库根目录运行下列命令。浏览器用 Chromium、合成账号和本地平台模拟服务，拦截外联。

```sh
pnpm build:business
pnpm --dir apps/web exec playwright test -c playwright.config.mts ic-archive-multi.spec.mts business-ic-canvas-package
pnpm --dir apps/web exec playwright test -c playwright.config.mts ui-ic-canvas-archive ic-001b-canvas-archive
(cd apps/api && node --test --test-concurrency=1 test/canvas-archive.test.mts test/canvas-archive-http.test.mts)
```

结果　打包专项 18 项、后端归档 12 项、含本票 2 项的列表和单画布回归 14 项通过。单画布旧测试会重写本机 IC-001-B 截图，本次保留原证据。首轮环境缺 Prisma 产物，构建 database 后解决。独立页导入后曾在列表回读前勾选，现等待回读结束。随后独立页通过，正式项目列表等待复选框超时。接入后两处正式列表均通过。

- 依据为 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/page.tsx` 的导出选中，以及产品决定 01。原版过滤项目列表，Web 按产品决定取勾选顺序。先验独立夹具 `/canvas-batch.html`，再验 `/workbench/ic` 和 `/ic-001/canvas`，两处均带相同 workspaceId。
- 三张中先选合成配音 1 再选 2，顺序与最近列表相反。JSON 和 ZIP 仅含这两个 ID。每张 6 个节点、2 条连线、4 个媒体文件，包内 8 条路径互异，逐文件校验 SHA-256。导回只提交一次，新 ID 均独立，逐张刷新重开并核对摘要。原有专项另核分组、撤权、跨标签重复、缺件报告和写入失败补偿。项目页注入一次 503，保留文件重试，刷新只新增一份。
- 复用 `apps/web/lib/business-api/ic.ts` 导出的 canvas、canvasPackage。相对 `/api/ic/canvas/{workspaceId}/canvases`，listCanvases 读列表，exportCanvasPackage 调用 `POST /export`，exportCanvasSelectionArchive 复核权限、版本并逐张 `GET /{id}/archive`，importCanvasArchive 调用 `POST /archive/import`。保留原单画布导入面板，未新增服务、契约、数据库权限或计量。
- 文件见 `git show --name-only 8f8ff4480`。两票共用 CanvasBatch，回退时先回退删除票，再回退本票。CanvasArchiveWorkspace 的 detail 透传已交接 t1g2。
- [独立页](ic-archive-multi/html.png)、[项目列表](ic-archive-multi/projects.png)、[归档列表](ic-archive-multi/archive.png) 来自两票联合复跑。使用 pstack 行为测试与结果核验、Matt implement/tdd、finesse-ui、verify-optisensus，frame-smith 仅参考动效。
- 仅本地提交。原版只读核对，未运行原版、真实 COS、生产或付费服务。类型及提交钩子通过。全量验证、组合签收、推送及远端 CI 均不在这份离线结论内。

两票组合　`pnpm architecture` 初次超时，复验发现 CanvasBatch 函数过长，拆分后通过，可维护性提醒 0，新增重复率 0.00%。`pnpm affected --plan` 指向全量验证，按 t1fx 分工由组合批次统一跑 `pnpm verify`。

多选导出与 ZIP 回导重开通过。取件后撤权、换号和版本变化均阻止下载，增量复跑 5/5。JSON 清单回导仍仅覆盖独立页。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
