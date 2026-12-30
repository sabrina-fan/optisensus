# SH-LIB-PRIVATE · 个人库保存与跨项目重用

**What to build:** 在个人库保存一份项目素材，在另一个有权限的项目里找到并使用固定版本。

**Blocked by:** SH-LIB-FOUNDATION

**Status:** done

**验收证据**　evidence/SH-LIB-PRIVATE.md

**原任务归属**　SH-LIB-PRIVATE

**增量覆盖**　SH-002、IC-011

**产品追溯**　G·入库 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 01](../follow-up/asset-library/README.md)

**复用核对**　IC-011 已区分条目和资产版本。复用个人库、现有 COS 资产与引用保护。

**改动边界**　负责个人条目保存、检索和跨项目选用，复用基础票的身份映射。只维护目录自身的选择入口，各台选择器由 SH-LIB-PICK 适配。

## 验收标准

- [x] 使用两账号和两个项目，验证默认私有、搜索、分类及删除一条不影响另一条合法引用。
- [x] 同一保存请求重试不重复入库。主动另存可建独立条目，重开后仍指向相同版本。
- [x] 用旧项目复验，来源不明的存量素材保留原可见范围，不因文件内容相同合并所有者。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 2026-12-30 个人库联验

基线 7edc5e8a4，work/parity-lib，t1g3。POST entries 首败 404，持有失败曾返回 500，生成结果曾返回 403。复用已登记上传与本人已确认生成回执，拒绝他人和待核结果。回放、并发重试、独立另存、查询、目标副本和移除由 asset-catalog-http.test.mts 复验。

同源独立 HTML 先行，React 后验。asset-catalog.spec.mts 覆盖保存、重开、搜索、选用和移除。shared.assetCatalog.save、select、remove 已登记。测试使用合成媒体和本地模拟中台，未覆盖真实中台或生产。原版只读，组合验证由 t1fx 汇总。
