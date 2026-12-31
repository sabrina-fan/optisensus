# IC-MANIFEST-IMPORT · v3 JSON 清单回导

版本　t1g1 在 `work/third-manifest-1230` 从 `2a9ce232ebc98443e68555f868d026a27ec81da0` 实施。前置 IC-ARCHIVE-MULTI 已签收。历史工程页面由 PL-HISTORY-IMPORT 交付，IC 两处列表负责链接。

复跑　按锁定工具链离线安装后，在隔离工作树执行。重项由 t1fx 的 gate.py 串行。

```sh
pnpm run doctor
NEXT_TELEMETRY_DISABLED=1 pnpm build:business
(cd apps/api && node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=150000 test/ic-manifest-import.test.mts test/canvas-http.test.mts test/canvas-archive-http.test.mts)
pnpm --dir apps/web exec playwright test -c playwright.config.mts --global-timeout=240000 ic-manifest-import ic-archive-multi business-ic-canvas-package
node tools/dev/business-api.mts
pnpm architecture
pnpm typecheck
pnpm affected --plan
```

结果　仅合成账号、隔离 PostgreSQL、本机模拟平台和 Chromium，拦截浏览器外联。原版只读核对 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/` 下 `page.tsx:37` 与 `utils/canvas-export.ts:30`。原版从 ZIP 读取 projects.json 和媒体，独立清单回导依第三批决定 A 新增。

- 首败时带 requestId 的请求返回 400，未进入媒体持有。补齐可选回执键后按平台桩的 503 故障验证回滚。独立 HTML 成功后同一用例在正式项目列表找不到「导入 JSON 清单」，接入两处列表后复跑。
- [独立 HTML](ic-manifest-import/html-selection.png) 使用同源夹具 `/ic-manifest.html`，再验 [项目列表](ic-manifest-import/projects-selection.png) `/workbench/ic?workspaceId=…` 与 [画布库](ic-manifest-import/sidebar.png) `/ic-001/canvas?workspaceId=…`。同账号从两张画布选合成配音 6，核对 6 节点、2 连线、4 媒体，打开副本并刷新，逐份预览比对 SHA-256。每处只新增一个 ID，源画布回读不变。只读用户隐藏入口。历史链接按空间编码并带 workbench=ic，独立页指向 /history-import/index.html，正式页指向 /history-import。
- 两端复用 `ic.canvasPackage.importCanvasPackage`，对 `/api/ic/canvas/{workspaceId}/canvases/import` 发送 POST。清单只传所选项目和 requestId。取消零导入。模拟 201 后断流，双击只发一次，重试先用 `ic.canvas.listCanvases` 查列表，再用原键和相同正文取回副本。未带键的旧包接口和 ZIP 入口保留。
- 服务端以当前 IC 写权限、源画布文件、有效引用和平台版本核验。只读 403，错误版本、缺媒体、摘要或引用篡改、同 SHA 无授权均拒绝。持有中源版本变动回收新增引用和持有。同键并发只建一份，四个版本各新增一个持有，零上传。同键改名 412。显式引用更换引用 ID 并保留版本，删除原件后副本仍可预览。
- 使用 Matt implement/tdd、pstack 边界、行为测试和幂等分项、finesse-ui 及项目验收技能。覆盖登记使用 t1fx 补丁。无数据库、跨仓或计费契约变动。回退本票提交时保留后续同路径其他票改动。
- 未运行原版、生产、真实对象存储或付费服务。未模拟多 API 进程同时抢单或进程在引用登记与建画布之间中止。组合全量验证与地图登记归 t1fx。仅本地交付，未推送，未验远端 CI。

定向结果　API 16 项、Web 25 项通过。首次架构检查报告函数长度与复杂度，提取列表操作、媒体检查及测试步骤后复跑可维护性提醒 0。测试夹具工作台类型收窄到 ic 后，API 专测两项、类型检查及架构通过。业务 API 清单静态审计通过，页面场景另由 Playwright 实跑。affected 计划为全量，交 t1fx 统一执行。
