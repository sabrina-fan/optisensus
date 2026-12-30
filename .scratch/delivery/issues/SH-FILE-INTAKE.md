# SH-FILE-INTAKE · 统一文件上传和逐项重试

**What to build:** 用户在素材入口点击、批选、拖入文件或粘贴图片，查看进度，单独重试失败项。

**Blocked by:** BASE-005、SH-LIB-PRIVATE

**Status:** done

**验收证据**　evidence/SH-FILE-INTAKE.md

**原任务归属**　SH-FILE-INTAKE

**增量覆盖**　SH-002

**产品追溯**　F · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 03](../follow-up/asset-library/README.md)

**复用核对**　复用已存在的文件选择、上传意图、分片、完成确认和拒绝语义。核对现有拖放入口。

**改动边界**　共用上传控件和已支持的图片、视频、音频等文件导入。排除匿名托管、画布节点令牌粘贴和新存储系统。

## 验收标准

- [x] 混选支持和不支持的文件，逐项显示进度与错误。粘贴文本或节点令牌不触发图片上传。
- [x] 模拟断流后仅重试失败项，成功项不重传。回执丢失先核对，切号后不能复用旧授权。
- [x] 分别验证保存到个人库和当前项目，重开可用，失败不能显示保存成功。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 本地交付记录

基线 7edc5e8a4，依赖 e56dfdea8，work/parity-intake，t1g4。提交用 git log -1 --format=%H -- apps/web/test/file-intake-linked.spec.mts 查找。按本票提交整体回退，保留 PRIVATE 和既有项目版本。

原版只读核对 InfiniteCanvas 的 canvas-client-page.tsx、CY-Studio 的 app/web/app.js、即梦的 app/index.html。按决定 F 保留点击、批选、拖放、图片粘贴和逐项重试。排除匿名托管、节点令牌、目录导入、新存储和公共发布。

同源 /asset-catalog/index.html 先验，React /asset-catalog?workbench=cy&workspaceId=… 后验。两端共用 shared.fileIntake.mountFileIntake。复用 BASE-005 项目 assets/uploads 的 POST、GET /{id}、POST /{id}/grant 与 /complete，按摘要核验缺片、回读项目引用和平台版本。另存复用 shared.assetCatalog.save POST asset-catalog/entries。操作登记在 business-api/coverage/shared.json。

首败见 .cache/intake 下 red.log、focus-red.log、private-red.log、project4.log，分别缺选择、焦点、逐项入库和 React 入口。模拟覆盖混选、进度、拖放、粘贴、切号、撤权、错版与拒绝。离线 CY 中断后分片顺序 1、2、1、2，两个文件创建和完成各两次，持有四次。完成和入库各丢一次回执，重试无重复上传或重复条目。React 重开核对版本和摘要，两端切项目清空，只读上传返回 403 且存储计数不变。

构建 database、API、Web 后，apps/api 下用 node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/assets-http.test.mts test/asset-catalog-http.test.mts 复跑 9 项通过。旧 Prisma 缺模型见 api2.log，复跑见 api3.log。apps/web 下用 pnpm exec playwright test file-intake.spec.mts file-intake-linked.spec.mts asset-catalog.spec.mts --workers=1 复验。日志和截图见 .cache/intake 的 regression.log、linked.log、linked-html.png、linked-react.png。

仅用合成素材、隔离数据库、本地平台替身并拦截外联。IC 和 JM 上传入口为模拟验证。未运行原版、真实 COS、生产或付费任务。affected --plan 回退全量，组合 verify 由 t1fx 汇总。

pnpm test、业务 API 审计、文档检查通过。架构首报参数数目和复杂度超限，拆分上传会话、资产、版本与引用校验后 pnpm architecture、pnpm typecheck 和 Web 构建复跑通过，见 .cache/intake 下 checks.log、arch.log、checks2.log、arch2.log、docs.log。最终浏览器复跑见 final.log。
