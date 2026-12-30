# IC-PANORAMA-FULLSCREEN · 全景沉浸查看与退出

2026-12-30 · t1fz → t1fx · `work/parity-pano` · IC-004 已完成。基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`，本地实现 `a23a9832a9278f4d10340f613ccdc1476efea3df`。

版本　a23a9832a9278f4d10340f613ccdc1476efea3df

复跑　见下方复跑命令。

结果　前端与客户端 11 项、后端 4 项通过。

## 复现与决定

只读对照 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/` 下的 `components/canvas-node.tsx:669`、`components/canvas-panorama-viewer.tsx:212–245` 和 `[id]/canvas-client-page.tsx:5352–5378`。原版可双击或点按钮打开页内全景，继续旋转。未运行原版。

基线导入合成 grid.png 归档，选中图片节点，按 Enter 打开属性并勾选全景图。中心像素为白色，等待“沉浸式查看”5 秒后报 element(s) not found。首次业务失败见本树 `.cache/pano/baseline.log`。此前启动缺 Prisma 和 API 构建产物，构建工作区依赖后消除。

`apps/web/app/ic-001/canvas/BoardInspector.tsx` 接入 `panorama-immersive.ts` 和 `PanoramaPreview.module.css`。沿用 `use-panorama-pixels.ts` 的图源、摘要和授权检查。模态层仅使用已验证像素，退出时返回视角草稿，图源失效时清除画面。没有新增接口、授权、数据库、计费或跨仓变更。

## 入口与副作用

- 独立 HTML 由 `apps/web/test/support/panorama-immersive-html.mts` 在隔离浏览器提供同源 `/panorama.html` 测试入口。与正式画布共用合成账号、归档、查看器和 `canvasMedia.archivedImage`。仅一次 GET `/api/ic/canvas/{workspace}/canvases/{canvas}/media/preview?version=1&nodeId=view`。禁用系统全屏后拖动，Esc 退出，水平角从零变负。
- React 入口 `/ic-001/canvas?workspaceId={workspace}`。禁用系统全屏，按钮进入、拖动、Esc 退出、双击再进、退出按钮返回。焦点回到入口，节点仍选中且边界未移动。查看期间画布请求为零，服务端回读未变。应用并保存才 PUT 画布的 `/document`，刷新后预览像素一致。在查看中导航到另一个空画布，旧节点和弹层均消失。
- 查看中撤权并触发窗口聚焦复核，预览透明，沉浸画布宽度归零，原地址返回 403。迟到的跨账号响应不绘制。错图、旧版本 412、重定向均拒绝，重新进入后恢复。后端 HTTP 验证无效视角不改旧记录，重启及导出回读保持原图与参数。

![独立 HTML 旋转后](ic-panorama-fullscreen/html.png)

![正式画布沉浸查看](ic-panorama-fullscreen/immersive.png)

![退出后保留视角](ic-panorama-fullscreen/returned.png)

## 复跑

在仓库根目录准备锁定依赖后运行。

```sh
pnpm build:business
pnpm --dir apps/web exec playwright test ic-003-board-panorama.spec.mts business-ic-canvas-panorama.spec.mts --reporter=line --global-timeout=200000
(cd apps/api && node ../../tools/dev/node-test.mts --test-timeout=120000 test/canvas-camera-panorama.test.mts test/canvas-camera-panorama-http.test.mts)
pnpm architecture
pnpm typecheck
pnpm --dir apps/web typecheck
pnpm migration:gate IC-004
```

- 模拟客户端 4 项、离线 Chromium 画布 7 项、API 4 项通过。使用合成素材、隔离 PostgreSQL、本地 Web 与 API、平台模拟服务，浏览器拦截外联。未进行生产联调、付费任务或原版动态回放。
- 架构初查三处函数过长，拆分后新增可维护性提醒为零。类型、提交钩子通过。IC-004 六条登记样例一致，沉浸路径另由上述浏览器测试覆盖。
- `pnpm affected --plan` 选择全量。`pnpm affected` 触发的 verify 运行 `d82b0d4012274656b26d3867ae30f791` 中四域清单检查超时。契约单跑该项通过，服务端边界用例超时。组合全量由 t1fx 统一验收。
- 读取 pstack 入口及 principle-test-behavior-not-implementation、principle-prove-it-works，按 Matt implement、tdd 从公开行为复现并检查产物。finesse-ui 用于界面与焦点，frame-smith 仅参考动效，verify-optisensus 用于离线复验，按 code-review 自查范围和规范。
- 串行复验 `pnpm exec vitest run tools/dev/business-api.test.mts -t '服务端边界仅支持服务端行|四域清单与实际浏览器分包'`，两项通过，耗时 26.15 秒。该次只运行这两项，未重跑完整 verify。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
