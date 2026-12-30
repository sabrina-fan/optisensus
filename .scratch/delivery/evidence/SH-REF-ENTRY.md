# SH-REF-ENTRY · 单条对标资料

版本　2026-12-30，t1g5，work/parity-reference。基线 e56dfdea8，快进 SH-LIB-PUBLISH f14a48ebe 后联验。交付版本以本文件首次提交为准。

复跑　先构建 apps/api 和 apps/web，再运行以下命令。

- `node --test --test-timeout=130000 --test-concurrency=1 apps/api/test/reference-entry-http.test.mts`
- `node --test apps/web/test/reference-entry-input.test.mts apps/web/test/web-test-registry.test.mts`
- `pnpm --dir apps/web exec playwright test reference-entry.spec.mts asset-catalog.spec.mts`
- `pnpm typecheck`、`pnpm architecture`、`node tools/dev/business-api.mts`。重门禁经 t1fx 串行锁运行。

结果　合成样例经本地 HTTP 服务与测试数据库验证，模拟中台。HTTP 5 项、输入与测试登记 3 项、单条双端 2 项、目录回归 4 项通过。架构首次发现 3 处复杂度和 1 处长度超限，拆出校验和测试准备后复跑提醒为 0。类型通过。审计登记 1209 项操作，错误为空，28 项缺口不涉及本票。`pnpm affected --plan` 指向全量，由 t1fx 组合执行 verify。

- 原版只读核对 `references/CY-Studio/app/book_studio.py` 第 220–252 行及 CY-005 手动登记。保留来源、文案与待核标记。按产品决定 K 补个人目录的采集时间、用途和授权。首败 POST 返回 404，独立页文件缺失，独立页通过后正式页重开为 404。
- 从个人库进入 `/asset-catalog/reference.html` 或 `/asset-catalog/reference`，携带 workspaceId、workbench，详情增加 id。HTML 同源注入合成登录上下文后先验，React 复用 CatalogScope 和原登录守卫。两端共用 shared.referenceEntry 的 saveReference 和 readReference。路径前缀 `/api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog`，POST `/references`、GET `/{id}/reference`，服务端将 /api 换为 /v1。
- 文字、链接、图片和视频分别登记。媒体通过已有上传及个人库另存后绑定固定版本。默认私有，链接仅记录。拒绝伪造权限、借用、已移除媒体和失权重试。本人从 IC、JM 回读 CY 原件，其他账号不可读。同账号同键并发只写一次，异参冲突。登记未增加模拟中台请求。
- 双端同账号同输入，截断真实 201 回执后显示失败，保留草稿并按原键重试。四次提交只产生两条，交叉重开核对原文和媒体版本。切号清屏。勾选允许发布后仍需另行声明。公共页只显示核准摘要和公开信息，不能下载或查看原件。异账号收藏后撤回，收藏失去摘要和授权，本人仍能读原件。
- 浏览器拦截外联。未运行原版、真实中台、生产或付费任务，未验远端 CI。批导与分析入口由后续票各自引入。无数据库结构或跨仓契约变更，回退时先退依赖票，再撤销本提交，保留个人库数据。
- 使用 Matt implement/tdd、pstack 的基础思考、边界、行为测试、幂等和实证分项、verify-optisensus、finesse-ui。frame-smith 仅参考动效。
- [HTML 登记](SH-REF-ENTRY/html.png) · [HTML 原件](SH-REF-ENTRY/html-detail.png) · [HTML 公开](SH-REF-ENTRY/html-public.png) · [React 登记](SH-REF-ENTRY/react.png) · [React 原件](SH-REF-ENTRY/react-detail.png) · [React 公开](SH-REF-ENTRY/react-public.png)
