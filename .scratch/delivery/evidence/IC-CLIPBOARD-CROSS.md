# IC-CLIPBOARD-CROSS · 跨画布节点复制粘贴

版本　Optisensus 候选 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`；实现提交 `e9a0098fb`、`12247e40e`、`a93abcc0b`、`befdc7d7f`、`6bc02a540`、`ab7c4eb1e`、`12ac27ddd`。未推送、未部署、未操作生产或付费服务，未修改 `references/`。

复跑　`pnpm verify full`（483 项、迁移 22 项、浏览器 4 项）、`pnpm test:behavior`（74 项、816 条）、`pnpm formal`、`pnpm test:containers`、`pnpm migration:gate IC-CLIPBOARD-CROSS`、API 画布定向 24 项、`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/web/test/ic-002-clipboard-browser.test.mts`（2/2）、`pnpm --dir apps/web exec playwright test -c playwright.config.mts business-ic-clipboard.spec.mts`（3/3）。证据日志位于 `.cache/final-integrate/` 和候选工作树 `.cache/verify/`。

结果　跨画布令牌、源快照、节点/分组/内部连线重映射、24 小时过期、刷新后粘贴、同键幂等与 CAS、撤权/跨空间/跨账号拒绝、素材固定版本和待重选状态均通过；三宽双主题、键盘焦点、目标画布只读和源素材变动均未产生错误写入、任务或预留。严格迁移门禁 `IC-CLIPBOARD-CROSS` 通过，全局 71/78 一致并保留 3 项未授权回放、4 项待定。

## 范围与实现

- 服务端从已保存的源画布读取所选节点、分组和相对位置，生成不可猜测的 24 小时令牌快照；浏览器系统剪贴板只存令牌，不保存完整画布 JSON 或媒体字节。
- 快照只保留授权所需字段，重建节点、分组和内部连线 ID；指向选区外的连线、运行中任务号、供应商凭据、签名下载地址、错误堆栈和临时执行状态均不进入快照。
- 所有业务 API 请求由共享客户端 `apps/web/lib/ic/canvas/canvas-clipboard-client.ts` 发出；请求登记、客户端清单、覆盖表与模拟场景均纳入业务 API 探针。
- 数据库新增 `canvas_clipboard_snapshot` 与 `canvas_clipboard_paste_receipt` 两表及迁移 `20270101170000_ic_canvas_clipboard`；表权限只授运行时角色所需操作，四文件登记与 SQL 所有权扫描修正随同一产品校验。

## 首次失败与修复

- [首次 HTTP 失败](IC-CLIPBOARD-CROSS/first-fail.txt)：复制快照请求返回 `400 INVALID_CANVAS_INPUT`，未达到 24 小时令牌语义；随后修正请求策略与参数校验。
- 开发中另见 API `TypeScript TS2353` 查询选项不兼容、所有权扫描拒绝两表、旧浏览器断言仍期待“仅可在复制时的画布”错误提示；均按新契约修正并保留失败记录。
- API 定向 24 项、Web 实页 2 项与 Playwright 3 项复跑全部通过；拓扑与 CAS 用例验证同一 `expectedVersion` 只产生一份副本，冲突不留下部分节点。

## 验收覆盖

- API：24 小时快照、选中组和内部引用重映射、并发幂等、目标版本 CAS、重复粘贴独立副本、撤销重做；伪造令牌、跨账号、跨空间、目标只读、源删除/撤权、过期与冲突全部拒绝且目标无写入、无任务、无预留、无账本流水。
- 素材：归档素材按 `assetId`/`versionId` 固定保存；复制后撤权或换版时显示待处理，不扩权、不静默换版，仍保留原件和同画布既有行为。
- 实页：390/820/1440 与双主题、跨标签页/刷新粘贴、键盘焦点、错误提示、可访问名称与请求次数；[390 浅色](IC-CLIPBOARD-CROSS/cross-390-light.png)、[820 浅色](IC-CLIPBOARD-CROSS/cross-820-light.png)、[1440 浅色](IC-CLIPBOARD-CROSS/cross-1440-light.png)、[1440 深色](IC-CLIPBOARD-CROSS/cross-1440-dark.png) 和 [请求记录](IC-CLIPBOARD-CROSS/requests.json)。

## 证据与边界

- 正式门禁：`pnpm check` 6070 JS/TS/40 Python 通过；`ARCH_BASE=a9251ccfa pnpm architecture --fitness` 39 项测试、`newDebt=0`；`pnpm knip`、`pnpm formal`、`pnpm test:containers` 与 `pnpm verify full` 通过。
- 同一提交包含表登记与 SQL 扫描器对 `IS DISTINCT FROM` 变量和 `jsonb_array_elements(...)` 的识别修复，并保留子查询与真实表边界拦截。
- 仅在本机临时 PostgreSQL、合成画布与 Chromium 验证；未联真实生产、真实付费模型或跨浏览器矩阵。另有既有 `ui-004-canvas-browser` 测试将旧版全宽画布宽度等同于视口，当前拆分侧栏后得到 1145/1440；该测试不属于本次 P0 门禁，未改测试或放宽断言，留待 UI-004 后续随设计稿更新。
