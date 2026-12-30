# IC-POPOST-SCENES · Popost 文案分镜与镜头排序

**What to build:** 在 IC-014 原场景工程支持从文案拆分分镜，已有内容经确认后重新拆分并保留原工程。支持选中镜头前移、后移，保存后按新顺序预览与交付。

**Blocked by:** IC-014

**Status:** in-progress

**负责人**　t1fz（work/parity-popost）

**复用核对**　复用 IC-014 的 Popost 草稿、popost-client.ts、版本校验、授权、预览、整片渲染和下载管线。拆分与移动只更新本地编排，不新增模型调用。

**验收证据**　evidence/IC-POPOST-SCENES.md

**写入文件**　Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/popost、Optisensus/apps/web/lib/ic/popost/scenes.ts、Optisensus/apps/web/test/ic-014-popost.spec.mts、Optisensus/apps/web/test/support/ic-014-scenes-flow.mts、Optisensus/apps/web/test/support/ic-014-scenes-html.mts、Optisensus/apps/web/test/support/ic-014-scenes-output.mts、Optisensus/.scratch/delivery/issues/IC-POPOST-SCENES.md、Optisensus/.scratch/delivery/evidence/IC-POPOST-SCENES.md、Optisensus/.scratch/delivery/evidence/ic-popost-scenes

**原任务归属**　IC-POPOST-SCENES

**增量覆盖**　IC-014

**反查依据**　IC-R0250、IC-R0252。只读原版 references/InfiniteCanvas/portable/web/.next/static/chunks/app/(user)/popost/page-0aa5b831732da18d.js 第 1 行，核对拆分文案、重新拆分与确认、前移和后移事件。禁止运行或复制原版。

**缺口与边界**　e7cec629f 的 SceneEditorPanel、popost-workspace-actions 和 SceneNavigator 已有增删和选镜，未找到上述重排与重拆。实施前从实际入口核对并记录首败，等价能力复用。沿用现有草稿、模型授权、计量、场景保存、重开与输出管线。按原行为区分本地操作和显式生成，不新增付费调用。保持资源上限，不扩展到逐镜合并或主题调整。独立于原 32 票。

## 验收标准

- [x] 以内容、时长、旁白和素材明显不同的三镜验证中间镜头前移和后移，身份、选择、配音和素材随镜头移动。首尾越界不改变数据，选镜本身不改变顺序，纯本地操作无网络副作用。
- [x] 首拆、重拆取消、确认、失败和超限分别验证。不得静默截断或覆盖旧稿，原工程可重开。旧回执不得污染新稿，重复点击不新增派单或计费。
- [x] 独立 HTML 与正式页复用同一业务客户端，核对保存请求、版本冲突、刷新重开、预览、导出与实际成片镜头次序。核验只读、撤权、切号、过期素材和错版拒绝。
- [x] 按[增量签收清单](../increment-acceptance.md)交付命令、首败、修后复跑、截图及产物核对。隔离合成数据和模拟模型，保留已有 IC-014 回归。

## 交付记录

2026-12-30 · [复现、回归与实测截图](../evidence/IC-POPOST-SCENES.md)。待 t1fx 组合批次全量验证。
