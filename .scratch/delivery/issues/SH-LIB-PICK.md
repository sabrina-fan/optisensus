# SH-LIB-PICK · 三个工作台选用同一份素材

**What to build:** 在 IC、CY、JM 的现有选择器中查找个人或公共素材，并用于各自的项目。

**Blocked by:** SH-LIB-PUBLISH、CY-002、JM-008、IC-003、SH-002-P

**Status:** done

**验收证据**　evidence/SH-LIB-PICK.md

**原任务归属**　SH-LIB-PICK

**增量覆盖**　SH-002、IC-011、CY-002、JM-008

**产品追溯**　跨台选用 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 07](../follow-up/asset-library/README.md)

**复用核对**　复用 SH-002-P 预览、CY 选镜和 JM 参考用途校验。公共目录只提供授权候选。

**改动边界**　共用查询和目标授权，三台分别适配选择器。排除跨台工程传递、统一项目模型与复制源凭据。

## 验收标准

- [x] 同一视频分别建立画布节点、剪辑引用和即梦参考。仅开通一个工作台的用户也能独立完成操作。
- [x] 分别验证格式不符、角色只读、人物用途未授权、撤回后重新选用。公开可见不能代替生成授权。
- [x] 切换账号后清除旧预览与迟到回执，工作台间只经公开契约选用，原项目及账务不转移。
- [x] 公共层只暴露业务 API，工作台只适配本台数据。核对共享选择器采用同一条目版本且没有工作台间源码依赖。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 2026-12-30 三台选用联验

t1g0 在 work/parity-picker 从 e56dfdea8 开始，快进至 SH-LIB-PUBLISH f14a48ebe。对照原版 IC use-asset-store.ts、CY editor-library.js、JM asset_library.py 和 portrait_reference.py，只读核对，未运行快照。CY 空工程首测缺少「从素材库选用」。保留个人画布导入、CY 本地目录与 JM 任务参考上传。

- 独立 HTML 在 apps/web/test/support/asset-picker.html，先验格式、只读、撤回、同请求重试和切号清屏。再以相同单台账号、项目和公开 MP4 版本从 HTML 和 React 各选一次，目标各有两个新副本，逐项核对版本与源 SHA-256。来源工程仍只有原件。
- React 从 IC 创作工具明确选择可写项目，保存节点并刷新播放。画布 ID、只读写入和跨项目读取均被拒绝。CY 工程剪辑以副本建时间线，回读修订 0 和预览，再添加替换并重开修订 1。JM 服装与场景只列项目参考，重开可播放。撤回后旧页读取与详情均返回 404，副本仍可用。
- 复用 shared.assetCatalog 的 list、detail、read、select，对应 asset-catalog 下的目录、条目、read-grants 和 select。只传 reference，以目标 projects/{projectId}/assets 回读并单独签发版本预览。JM 人物 attach 拒绝，伪造上传完成和直接附版本生成均失败，任务参考、生成记录与模拟模型操作数不变。未新增服务、权限或跨仓契约。
- 联验发现关闭弹窗会中止工作台共享会话响应，改为独立限时读取并丢弃过期结果。Playwright 选用、IC-011、CY-002、JM-008 共 19 项通过，JM-008/010 HTTP 定向 4 项通过。Web 类型、架构检查通过。截图见本树 .cache/pick/ 下 HTML-{ic,cy,jm}-pick.png、React-{ic,cy,jm}-pick.png、reopened-ic.png、source-cy.png 和 jm-reference.png。
- 本地隔离数据库、模拟中台、合成视频，浏览器仅放行本机测试服务。未做原版运行回放、生产联调或付费操作。affected 计划为全量，组合 verify 和索引签收由 t1fx 汇总。
