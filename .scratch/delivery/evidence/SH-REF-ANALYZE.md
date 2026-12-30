# SH-REF-ANALYZE · 用已选对标资料生成创作建议

版本　2026-12-30，t1g8，work/parity-analyze。基线 e56dfdea8，依次快进 PUBLISH f14a48ebe 和 ENTRY d5611e6ec。实现与证据同一提交，用 `git log -1 --diff-filter=A -- .scratch/delivery/evidence/SH-REF-ANALYZE.md` 查版本。

复跑　按 t1fx 串行门禁构建 API 和 Web，运行以下定向命令。

- `cd apps/api && node ../../tools/dev/node-test.mts --test-timeout=180000 --test-concurrency=1 test/reference-entry-http.test.mts test/sh-ref-analyze.test.mts`
- `cd apps/api && node ../../tools/dev/node-test.mts --test-timeout=180000 --test-concurrency=1 test/cy-005-parity*.test.mts test/reference*http.test.mts`
- `pnpm --dir apps/web exec playwright test sh-ref-analyze.spec.mts reference-entry.spec.mts`
- `node --test apps/api/test/api-test-registry.test.mts apps/web/test/reference-entry-input.test.mts apps/web/test/web-test-registry.test.mts`
- `pnpm typecheck`、`pnpm architecture`、`node tools/dev/business-api.mts`。两端构建和重门禁经父终端串行锁。affected 计划要求全量，组合 verify 由 t1fx 负责。

结果　合成样例与测试数据库、本地模拟中台。API 本票 6 项、ENTRY 5 项、CY-005 和参考片回归 10 项通过。浏览器本票与 ENTRY 各 2 项，登记与输入 4 项。两端共用原件、模型档案、分析和草稿客户端。类型与架构通过，可维护性提醒为零。审计首轮指出两个未登记包装函数，改为两端直接调用已登记入口，复跑通过，共 1210 项操作，28 项既有缺口。

- 原版只读核对 `references/CY-Studio/app/book_research.py` 第 58–101 行。沿用未核实标识和视觉能力要求。按决定 K 不抓取链接、不搜索或登录。现有图书选题和 CY 参考片研究不能从三台个人库按用途分析。首败为普通个人视频冒充资料时 POST 404。独立 HTML 首败为文件缺失，先通过断线查单模拟再实现 React。
- 从详情“分析对标资料”进入 `/asset-catalog/analyze.html` 或 `/asset-catalog/analyze`，带 workspaceId、workbench、id 和可选 projectId。两端调用 `shared.referenceAnalysis.analyzeReference`，POST `/api/workbench/workspaces/{workspaceId}/workbenches/{workbench}/asset-catalog/{id}/analysis`，服务端前缀为 /v1。submit 要求主动确认费用，lookup 只查原单。标签页保留订单字段和正文哈希，不存原文和结果。
- 服务端限定本人、原命名空间、可写项目、精确用途 analysis、资料及媒体版本。拒绝链接空稿、用途不符、失权、版本冲突、跨账号、跨域、公开摘要和收藏。核对拒绝前后模拟模型提交、取帧、任务和账务。撤销工作台后查单与补交返回 403。移除原件后不再取帧。
- 复用 CY-005 探测和四帧采样，只收窄三处作用域参数。96 字节预览样例触发视觉帧限制，改用 256 字节合成帧复验。正文与本人内容入模，不发送记录链接和摘要。以 text.generate 固定档案和版本，媒体另需 vision.analyze。指令要求分析结构、节奏、卖点、切入点和镜头文案，按选择输出原创建议。模拟器只验请求和回执，未评价生成质量。
- 并发和丢响应复验仅一次模型提交、一个任务和一个用量 ID，费用与计算时长各预留和结算一次，两条复核记录金额变化均为零。重查及重放账本不变。视频重放不新增四帧。使用已有模型网关核价和结算，无新增数据库权限或跨仓契约。
- CY 同账号同版本先验 HTML，再从 React 查回同一单，显式新建后再提交。IC 选题、CY 分镜、JM 文案均保存到目标项目，回到已有 DraftPanel 修改第二版并刷新回读。浏览器拦截外联，模拟页面费用与建议为样例。未运行原版、真实中台、生产、付费或远端 CI。回退本提交保留既有草稿与账本。
- 使用 Matt implement/tdd、pstack 基础思考、边界、行为测试、幂等与实证分项、verify-optisensus、finesse-ui。frame-smith 仅参考动效。
- [HTML 模拟结果](SH-REF-ANALYZE/html.png) · [HTML 联验](SH-REF-ANALYZE/linked.png) · [React 联验](SH-REF-ANALYZE/react.png)
