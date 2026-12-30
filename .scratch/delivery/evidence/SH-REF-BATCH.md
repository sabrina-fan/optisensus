# SH-REF-BATCH · 批量导入对标资料

版本　2026-12-30，t1fy，work/parity-refbatch。基线 e56dfdea8 快进至 PUBLISH f14a48ebe、ENTRY d5611e6ec。交付版本为本文件首次提交。

复跑　重门禁经 t1fx 串行锁运行，浏览器用同源合成账号和测试数据库，外联拦截，中台模拟。以下命令从仓库根运行。

- `node tools/dev/business-api.mts`、`pnpm build:business`、`pnpm architecture`、`pnpm typecheck`、`pnpm check`。
- `pnpm --dir apps/web exec playwright test -c playwright.config.mts reference-batch-file reference-batch-html business-ic-canvas-package-zip`。
- `REF_BATCH_BUNDLE=1 pnpm --dir apps/web exec playwright test -c playwright.config.mts reference-batch-html reference-batch-linked reference-entry.spec.mts`。
- `node --test --test-timeout=130000 --test-concurrency=1 apps/api/test/reference-entry-http.test.mts`、`node --test apps/web/test/manuscript-parse.test.mts apps/web/test/reference-entry-input.test.mts`。

结果　解析、独立 HTML 和 IC ZIP 19 项，正式包 HTML 与双端联验含单条回归 7 项，两组均含独立 HTML 4 项。HTTP 5 项、稿件和单条输入 6 项通过。正式包登记 1209 项操作，28 项缺口均不涉及批量和单条资料。架构可维护性提醒 0，类型和质量检查通过。

- SH-002、CY-005。只读核对 `references/CY-Studio/app/web/app.js` 的对标查找占位及参考片入口。产品决定 K 新增离线批导，不运行原版。首次 CSV 引号换行样例未得到映射行，缺来源曾提示三个字段，换空间和工作台曾复用同一编号，等价时区曾漏判重复。修正后原用例通过。首次架构发现解析类型循环，移除反向依赖后复测。临时补丁缺客户端登记和前置可维护性问题，换正式依赖后均通过。
- 可写单条登记页进入 `/asset-catalog/reference-batch.html`、`/asset-catalog/reference-batch`，携带 workspaceId、workbench。独立 HTML 同源注入登录上下文，加载正式 host.js、shared.js 和分块。React 复用 CatalogScope。两端使用 referenceBatch 和 referenceEntry.saveReference，服务端仍由 saveReference 调用 parseReferenceInput。前缀 `/api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog`，POST `/references`，读回 GET `/{id}/reference`，直连测试 API 使用 /v1 前缀。
- 先 HTML 后 React。同账号 CSV、XLSX、JSON 各四行，取消零写，确认仅发两条。真实保存第二条后模拟回执丢失，仅补发第二条并返回相同 ID。跨格式重开共 13 次 POST 仅两条私有、待核实资料。核对标题、摘要、来源、时区、原文或链接、用途。异参重放 409，缺来源 400，异账号读写被拒，目录无新增。浏览器零外联，模型操作为零，登记未触发计费或抓取。
- 模拟 503 后仅重试失败行，修正文件重选跳过成功行。校验缺字段、类型、重复行、只读、切号清空、写前失权、390 像素宽度。按空间、工作台和规范化内容生成请求编号，由服务端按账号隔离。仅支持 UTF-8 CSV、JSON 对象数组及 XLSX 首表文本，5 MB、500 条、64 列。ZIP 最多 256 项，单项解压 6 MB、累计 16 MB。拒绝重名路径、外部关系、伪造解压长度，公式按行报错。
- 使用 pstack 边界、幂等、行为测试、证据与基础原则，Matt implement/tdd、finesse-ui、verify-optisensus。frame-smith 仅参考动效。未接生产、付费、真实外站或真实中台。未新增数据库权限、跨仓契约或迁移。`pnpm affected --plan` 指向全量，affected 和 verify 由 t1fx 组合执行。

[独立 HTML](SH-REF-BATCH/html.png) · [正式 React](SH-REF-BATCH/react.png)
