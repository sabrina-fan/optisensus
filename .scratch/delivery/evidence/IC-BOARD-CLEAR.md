# IC-BOARD-CLEAR · 确认清空与整图撤销

[原票与交付记录](../issues/IC-BOARD-CLEAR.md) · 实现 SHA `8aaf90324848345296de86ee9c8ef64eff399319`

先验 `apps/web/test/ic-board.html`，再验 `/ic-001/canvas`。合成账号、隔离 PostgreSQL、拦截外联。两端共用 `openCanvas` 读取画布和 `saveCanvasDocument` 写入文档。

首败　HTML 和 React 均等待「清空画布」超时。见本工作树 `.cache/board/clear-{html,react}-red.log`。

复跑　`apps/web/test/ic-board-clear.spec.mts` 通过。先取消再确认清空，一步撤销恢复节点、分组、连线及媒体引用。保存重开结果一致，其他画布不变。旧版本写入返回 412，只读写入返回 403。

组合版本 `facdeffc26ea66264967512077118fb988a76976` 的定向回归见 `.cache/board/board-final.log`（整组 7/7）。未运行原版、生产或付费联调。

![清空确认框](IC-BOARD-CLEAR/clear.png)

版本　8aaf90324

结果　清空与整图撤销、取消及版本冲突通过。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
