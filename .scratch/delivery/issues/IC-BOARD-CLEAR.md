# IC-BOARD-CLEAR · 清空当前画布并恢复

**What to build:** 确认清空节点后可以恢复此前的画布内容。

**Blocked by:** IC-002

**Status:** done

**验收证据**　evidence/IC-BOARD-CLEAR.md

**原任务归属**　IC-BOARD-CLEAR

**增量覆盖**　IC-002

**产品追溯**　B · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 13](../follow-up/asset-library/README.md)

**复用核对**　复用现有画布撤销、历史状态和文档版本。

**改动边界**　画布编辑命令、确认和恢复。禁止删除画布项目或素材原件。

## 验收标准

- [x] 先取消再清空，恢复后核对节点、连线、分组和媒体引用。保存重开结果一致。
- [x] 只读角色无法执行，其他画布不受影响，旧版本冲突不静默覆盖。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## t1g2 交付记录

基线 4d9b4313，IC-002。原版 canvas-client-page.tsx:5232 二次确认。独立 HTML 和 React 首败均缺清空入口。复用画布历史，确认后移除节点、分组和连线，保存前可撤销。

ic-board.html 和 /ic-001/canvas 共用 canvas.openCanvas、saveCanvasDocument，GET 画布和 PUT /document。ic-board-clear.spec.mts 在隔离 PostgreSQL 验证取消、撤销恢复媒体及连线、保存重开、另一画布不变、旧版本 412 与只读 403。截图 .cache/board/clear.png。

合成素材，拦截外联。未运行原版、生产或付费联调。公共登记与集成签收由 t1fx 核对。
