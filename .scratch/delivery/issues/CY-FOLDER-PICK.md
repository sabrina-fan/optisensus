# CY-FOLDER-PICK · 本地目录预览与按需上传

**What to build:** 连接文件夹后本地搜索、筛选、预览，只上传明确导入或实际使用的文件。

**Blocked by:** CY-002

**Status:** done

**验收证据**　evidence/CY-FOLDER-PICK.md

**负责人**　t1g0（work/parity-folder）

**写入文件**　Optisensus/.scratch/delivery/issues/CY-FOLDER-PICK.md、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/library/LocalSelection.tsx、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-folder-grid.ts、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-folder-source.ts、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-folder.css、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/library/local-folder.ts、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/library/useLocalSelectionState.ts、Optisensus/apps/web/test/cy-folder-pick.spec.mts、Optisensus/apps/web/test/support/cy-002-library-web-flow.mts、Optisensus/apps/web/test/support/cy-folder-pick.html

**原任务归属**　CY-FOLDER-PICK

**增量覆盖**　CY-002

**产品追溯**　H · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 05](../follow-up/asset-library/README.md)

**复用核对**　CY-002 已有目录重选和差异比对。原版 editor-library.js 含重扫和解除连接。

**改动边界**　目录授权、浏览器本地索引、个人选取与现有上传入口。排除后台监听、整盘同步、静默本地写入。

## 验收标准

- [x] 选含多种文件的目录，查看网络记录，预览不传内容、目录清单或绝对路径。拖入两项只传两项。
- [x] 可用时记住授权并重扫。权限过期提示重新授权，不支持时回退普通文件或目录选择。
- [x] 解除连接后本机原件不变、远端已导入项目可重开。网页通过项目文件和下载入口取回成果。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 2026-12-30 本地交付记录

- t1g0 在 `work/parity-folder` 独占本票，基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`。前置 CY-002 已完成。t1fx 交接 `cy-002-library-web-flow.mts` 的显式比对动作，原断言保留。提交可用 `git log -1 --format=%H -- .scratch/delivery/issues/CY-FOLDER-PICK.md` 核对。
- 只读对照 `references/CY-Studio/app/web/editor-library.js` 第 35–52、84–94、193–214 行的连接、重扫、解除、筛选、预览和使用。按决定 H 改为浏览器本地索引，按账号和项目保存目录句柄，重开须主动重扫。普通文件和目录可直接重选。无后台监听、全盘同步或原件写入。
- 基线首败见本机 `.cache/folder/red`。选择目录即 POST 清单。现仅显式全量比对发送整份相对路径与摘要，导入时只比对所选。独立 HTML `apps/web/test/support/cy-folder-pick.html` 由 Vite 在测试同源挂载，正式入口为 `/workbench/cy/projects/{projectId}/library?workspaceId={workspaceId}`。两端复用 `apps/web/lib/library-client.ts` 的 `libraryBasePath`、`compareLibraryFiles`、`uploadLibraryFile`、`listLibraryItems`，对应 POST `/selection/compare`、POST 和 GET `/items`。无新接口、表、跨仓依赖或计量。
- 先验 HTML 后验 React。隔离 PostgreSQL、业务 API、模拟存储和拦外联 Chromium，使用同一合成账号样例和两段 FFmpeg 视频。空项目重扫、搜索、筛选和图片视频预览零 HTTP 请求。拖入两项仅两条相对路径、两次存储上传，解除后项目重开保留两项。已有项目进入视口会独立读取远端首帧，未把这些 GET 归为本地扫描。模拟比对 403 无上传，重试成功。浏览器隔离目录与 IndexedDB 验证记忆、拒绝后重新授权与解除。权限结果由测试注入，未操作系统原生弹窗。
- 复跑在 `apps/web` 执行 `pnpm exec playwright test -c playwright.config.mts cy-folder-pick.spec.mts cy-002-library.spec.mts ui-ux-library-copy.spec.mts -g '本地搜索|网页选择文件|只读先'`。实测两端、原目录重选及只读通过，截图 `.cache/folder/HTML.png`、`.cache/folder/React.png`。另跑 Web 的 `ui-cy-library-state.test.mts`、`cy-016-delivery-browser.test.mts` 及 API 的 `library-{compare,http,selection}.test.mts`，覆盖权限隔离、输入拒绝、失败补偿、重放、自动选镜及既有成片、字幕、工程包下载。未运行原版、生产、付费或真实中台联调。
- Matt implement、tdd 与 pstack 行为测试、边界校验和实物验证用于首败及请求核验。按 finesse-ui 延续素材库布局，frame-smith 仅参考动效。按 verify-optisensus 离线复验，按 code-review 自查范围和规范。Web 构建及类型通过。affected 选择全量，首次检查期间输入变动中止。按 t1fx 安排由组合批次统一复跑完整 verify。
- 架构首轮提示函数过长及分支复杂，拆分后在指定串行锁下运行 `pnpm architecture` 通过，新增重复率 0%，提醒 0。首次并发检查出现 Git 超时和依赖扫描失败，串行 `pnpm migration:gate CY-002` 退出 0，仅覆盖登记样例。保留 in-progress 待组合验证。
