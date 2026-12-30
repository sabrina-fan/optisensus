# IC-POPOST-SCENES · Popost 文案分镜与镜头排序

版本　2026-12-30，t1fz → t1fx，Optisensus `work/parity-popost`，基线 `5023793a751456828023328ae02286dab86f4bf6`。实现与本记录同一提交，依赖 IC-014。

复跑　仓库根目录按下方命令执行。重型检查通过父终端指定的 gate.py 串行执行，浏览器仅允许本地测试服务。

结果　IC-014 场景 6/6、导入 5/5、模型 6/6、后端 15/15 通过。迁移门禁 IC-014 登记样例 7 条一致。架构检查、根目录和 Web 类型检查、Web 构建通过。最终浏览器日志见本树 `.cache/popost/signed.log` 和 `.cache/popost/import-signed.log`。

初次验证中，空清单面板仍保留占位，改为核对空状态与镜头记录。原有宽度回归发现 1440 × 844 下编辑标题顶部位于 911 像素处。把前后移动与选镜放在同一行，文案框移至列表之后，原测试在 1440、820、390 宽度及亮暗主题下均通过。架构初查两个组件函数过长，拆分摘要和未保存判断后新增提醒为零。

## 复现与实现

- 原版只读依据为 IC-R0250、IC-R0252。核对 `references/InfiniteCanvas/portable/web/.next/static/chunks/app/(user)/popost/page-0aa5b831732da18d.js:1` 的拆分、替换确认和前后移动，以及同一 chunks 目录 `3432-70fa71f42b1f1f2c.js:1` 的换行、标点、标题分隔和时长行为。未运行原版。按票维持 12 镜及 4000 字限制，不扩展合并、主题或模型。
- 基线在 `/workbench/ic/projects/{projectId}/popost?workspaceId={workspaceId}` 输入三行文案，单行“图文说明”将其合并。等待 5 秒找不到拆分按钮，页面快照仅有选镜与增删，无前移或后移。本树日志 `.cache/popost/red.log`。
- `apps/web/lib/ic/popost/scenes.ts` 按行拆分，长行优先在自然停顿处分镜，保护 Unicode 代理对。原版允许空标题，当前服务端要求非空，故无标题长段使用镜头编号，旁白取原文。前后移按整个镜头对象操作，首尾不越界。两者只更新本地草稿。
- Popost 页面改动为 SceneEditorPanel、SceneScript、SpecFields、popost.module.css、popost-workspace-actions、PopostWorkspace 和 RenderPanel。新建页的默认两镜视为示例。已有编排须确认重拆，保留原工程，另建草稿并清空旧素材、预览、清单选择及下载授权。未保存草稿重拆后支持恢复上一步。重排未保存时禁止按旧版本生成。未新增服务、客户端操作、权限、数据库登记或跨仓依赖。

## 两端与产物

独立 HTML 由 `apps/web/test/support/ic-014-scenes-html.mts` 在同源 `/popost-scenes.html` 提供测试入口。先用三行文案建 v1，正午前移后保存 v2，回读顺序，再以旧 v1 写入得到 POPOST_VERSION_CONFLICT。正式 React 使用同一合成账号及文案。同用 `apps/web/lib/popost-client.ts`，业务入口为 `ic.popost`。基址 `/api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/popost`，沿用 POST /projects、GET 和 PATCH /projects/{id}、POST /projects/{id}/previews 与 /renders 以及已有下载授权。

| 核验       | 实际结果                                                                                                                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首拆、重拆 | 空白禁用。长行不截断，13 镜、4001 字及控制字符拒绝，原镜头不变。取消保留配音和下载，确认后创建新工程，重开原 v2 仍有三镜及其素材。                                                                 |
| 选镜与移动 | 晨雾、正午、暮色分别 1、2、3 秒，绑定红、绿、蓝背景和 330、660、990 Hz 配音。选镜不排序。中间镜头移到两端再回到第一位，标题、正文、旁白、时长、画面和配音版本均随镜头。拆分和排序各自零 API 请求。 |
| 版本与权限 | PATCH 携带 expectedVersion 1 和完整新序。第二页错版保存失败仍保留输入。刷新重开顺序一致。只读禁改，切号读写旧工程返回 404，原版本未变，撤权读写返回 403。待删除素材不能生成预览。                  |
| 显式生成   | 双击预览只有一次 POST，执行中禁用重拆及移动。整片一次 POST。三镜使用已上传配音。预览联系表、ZIP 清单及实际 MP4 顺序均为正午、晨雾、暮色。                                                          |
| 解码       | FFprobe 回读 180 × 320，6 秒，180 帧。按镜头 60、30、90 帧，FFmpeg 在 1、2.5、4.5 秒采得 RGB (0,254,0)、(252,0,0)、(0,0,253)。                                                                     |

![独立 HTML 回读](ic-popost-scenes/html.png)

![正式页移动并跟随选中镜头](ic-popost-scenes/moved.png)

![预览联系表](ic-popost-scenes/preview.png)

![导出 MP4 第 30、75、135 帧，按零起始计数](ic-popost-scenes/frames.png)

## 命令与边界

```sh
pnpm run doctor
pnpm build:business
pnpm architecture
pnpm typecheck
pnpm --dir apps/web typecheck
pnpm migration:gate IC-014
pnpm affected --plan
(cd apps/api && node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/popost-domain.test.mts test/popost-http.test.mts test/popost-license-http.test.mts)
(cd apps/web && node ../../tools/dev/node-test.mts --test-timeout=60000 test/popost-model.test.mts)
IC014_EVIDENCE_DIR=.cache/popost/results pnpm --dir apps/web exec playwright test ic-014-popost.spec.mts --trace=off --global-timeout=260000
IC014_EVIDENCE_DIR=.cache/popost/results pnpm --dir apps/web exec playwright test ui-ux-popost-import.spec.mts --trace=off --global-timeout=260000
```

隔离 Chromium、本地 Web、API、临时 PostgreSQL、模拟平台和合成素材。成片由本地实际渲染与解码。未做原版回放、真实模型、生产或付费联调。`affected --plan` 指向全量，父终端 t1fx 统一在组合批次运行完整 verify。

读取 pstack 入口和 principle-foundational-thinking、principle-test-behavior-not-implementation、principle-prove-it-works。按 Matt implement、tdd 用公开入口先复现再补齐，finesse-ui 核对布局，frame-smith 仅参考动效，verify-optisensus 用于离线复验，按 code-review 自查范围和规格，未派生代理。
