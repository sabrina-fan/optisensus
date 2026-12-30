# IC-BOARD-QUICKADD · 空白处双击添加

[原票与交付记录](../issues/IC-BOARD-QUICKADD.md) · 实现 SHA `3f64e40b455152f5aab8ef02cec681d50aa72539`

先验 `apps/web/test/ic-board.html`，再验 `/ic-001/canvas`。合成账号、隔离 PostgreSQL、拦截外联。两端共用 `openCanvas` 读取画布和 `saveCanvasDocument` 写入文档。

首败　HTML 等待「添加文本」超时，React 双击后等待菜单「取消」超时。见本工作树 `.cache/board/quickadd-{html,react}-red.log`。

复跑　`apps/web/test/ic-board-quickadd.spec.mts` 通过。缩放平移后双击空白处，落点正确且只创建一次。取消、节点双击、只读操作均未误建。导入与个人素材插入可撤销，保存重开未带入已撤销的引用。

组合版本 `facdeffc26ea66264967512077118fb988a76976` 的定向回归见 `.cache/board/board-final.log`（整组 7/7）。未运行原版、生产或付费联调。

![指针菜单](IC-BOARD-QUICKADD/quickadd.png)
