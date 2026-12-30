# SH-MEDIA-SAVE · 临时媒体保存为项目版本

**What to build:** 项目实际使用的临时媒体和生成结果保存为授权项目资产，重开时不依赖过期地址。

**Blocked by:** BASE-005、SH-007

**Status:** done

**验收证据**　evidence/SH-MEDIA-SAVE.md

**负责人**　t1g4

**写入文件**　Optisensus/.scratch/delivery/issues/SH-MEDIA-SAVE.md、Optisensus/apps/api/package.json、Optisensus/apps/api/test/media-save.test.mts、Optisensus/apps/web/app/workbench/DeliveryUploadForm.tsx、Optisensus/apps/web/lib/delivery-archives-state.ts、Optisensus/apps/web/lib/delivery-upload-state.ts、Optisensus/apps/web/test/media-save.spec.mts

**原任务归属**　SH-MEDIA-SAVE

**增量覆盖**　SH-002、SH-007

**产品追溯**　G·持久化 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 04](../follow-up/asset-library/README.md)

**复用核对**　复用已有入库流程及 SH-007 交付回执。先查各入口是否已经返回持久资产版本。

**改动边界**　项目保存确认、失败恢复和版本绑定。已持久化媒体直接复用，不增加任意外链抓取能力。

## 验收标准

- [x] 用授权临时媒体完成保存，旧 URL 失效后重开仍能读取原版本。原本有资产版本的结果不得二次上传。
- [x] 模拟写入失败、晚到回执及用户换素材，重试不覆盖新选择，不生成重复引用或再次计费。
- [x] 核对项目保存不会自动加入公共库，越权来源拒绝且不产生可用副本。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 本地交付记录

t1g4，work/parity-media，基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`。本票提交用 `git log -1 --format=%H -- apps/web/test/media-save.spec.mts` 查找。未推送。回退时按该提交整体回退，已保存版本不受影响。

- 原版只读核对 InfiniteCanvas upstream/web/src/services/file-storage.ts 的临时预览与持久写入、CY-Studio/app/web/book-studio.js 的成片下载、即梦自动生成工作台/app/unified-save.js 的保存确认。按产品决定 G、L 验证项目私有版本，未运行原版或新增外链抓取、公共库发布、目录或节点生成功能。
- 复用 BASE-005 的 asset-upload.ops.ts 完成校验、版本引用与续签。IC canvas-derive-delivery.ts 校验来源与写回版本，CY editor-delivery/export-run.ts 校验输入版本并持有导出，JM jm/final-composition-publish.ts 将成片版本传给 archiveFinalVersion。SH-007 delivery-uploads.ts 已有版本仅申请持有，交付清单记录版本与摘要。服务端实现与契约沿用。新增 API 测试拒绝夹带外链、外部版本和发布指令。
- 先用同源测试宿主 /media-save/index.html 加载 host.js、shared.js 的 delivery，再从 IC 画布交付归档、CY 剪辑和 JM 口播作品交付提交同一合成文件。两端共用 delivery-client.ts。浏览器路径 /api/workbench/workspaces/{ws}/workbenches/{ic|cy|jm}/projects/{project}/deliveries，API 前缀 /v1/workbench。POST 创建，GET /{id} 回读，POST /{id}/retry 补传，GET /{id}/manifest 核对版本与 SHA-256。无新增操作或生产 HTML 路由。
- 首败见 .cache/media-{red,retry-red,late-red}.log。两次独立保存丢回执后上传 3 次，补传再失败误报成功，修改交付类型后旧回执清空选择。现同次选择保留幂等键，按提交对象隔离回执，切项目重建表单。补传按归档状态和清单确认。三台各两次保存仅上传和持有各两次，同键重放清单与版本一致。切项目保留新文件且无旧归档，改为分段视频后按新类型提交，连续失败后第三次成功。
- 离线复跑先安装锁定依赖并构建 database、API、Web，执行 `node tools/dev/business-api.mts`、`pnpm --dir apps/web exec playwright test media-save.spec.mts --workers=1`。外联拦截，.cache/media-both.log 通过，截图 .cache/sh-007/media-{html,react}-{ic,cy,jm}.png 和 media-retry.png。原 delivery.spec.mts、business-delivery.spec.mts、business-fields-shared-delivery.spec.mts 共 8 项通过，含只读拒绝、旧授权到期续签与实际下载。
- 执行 `node --test apps/api/test/media-save.test.mts apps/web/test/delivery-{route,model}.test.mts` 9 项通过。apps/api 下用 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/{assets-http,delivery-http,delivery-domain}.test.mts` 与同参数 `test/{canvas-derive-http,editor-delivery-http,jm-final-composition-http}.test.mts` 通过，见 .cache/assets.log、results.log。隔离数据库与模拟平台覆盖来源授权、旧引用、幂等、未决改稿、换片及重开。未进行真实 COS、付费计量、生产联调或原版回放。新公共库跨票集成归主线程。
- 门禁记录见本树 .cache/。pnpm test、pnpm affected --plan 在高负载下超时，串行复跑通过，见 test2.log、plan2.log。pnpm typecheck 通过，见 types2.log。附加 UI 回归 13/14，即梦带看 generation/submit 503 后单独复跑通过，见 media.log、jm-replay.log。pnpm affected 首次进入全量时报告测试宿主 4 处不安全类型操作，已改用 unknown 和显式接口。pnpm architecture 指出用例过长，已拆分版本比对与迟到回执操作。架构复跑通过，见 arch3.log。affected2.log 发现工单缺负责人和写入文件，已补齐。组合版门禁和缺陷登记由 t1fx 核对。
