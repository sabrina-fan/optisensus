# IC-BOARD-PANELS · 侧栏偏好与画布信息

[原票与交付记录](../issues/IC-BOARD-PANELS.md) · 实现 SHA `facdeffc26ea66264967512077118fb988a76976`

先验 `apps/web/test/ic-board.html`，再验 `/ic-001/canvas`。合成账号、隔离 PostgreSQL、拦截外联。两端共用 `openCanvas` 读取画布和 `saveCanvasDocument` 写入文档。

首败　HTML 等待「返回画布编辑区」超时，React 收起刷新后找不到「展开图层」。见本工作树 `.cache/board/panels-{html,react}-red.log`。

复跑　`apps/web/test/ic-board-panels.spec.mts` 通过。切号偏好隔离，调宽后节点定位准确。切换节点与图片信息保留媒体，关闭帮助恢复焦点。UI-004 导入后收起宽 1440，显式展开恢复侧栏 312、画布 1128。展开及收起共六组端口命中、拖线和键盘操作通过，最小间距 21.36 像素。

组合版本 `facdeffc26ea66264967512077118fb988a76976` 的定向回归见 `.cache/board/board-final.log`（整组 7/7）。端口测量见 `.cache/ui-004/ports.json`。未运行原版、生产或付费联调。

![节点信息与侧栏](IC-BOARD-PANELS/panels.png)

![801 像素宽收起态](IC-BOARD-PANELS/ports-801.png)

![801 × 600 短屏收起态](IC-BOARD-PANELS/ports-short.png)

版本　facdeffc2

结果　导入后恢复侧栏状态，展开和收起均能连接端口，UI-004 两项通过。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
