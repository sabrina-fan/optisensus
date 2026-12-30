# IC-BOARD-PANELS · 侧栏偏好与画布信息显示

**What to build:** 恢复侧栏状态、面板调宽、节点信息、图片信息开关和快捷键帮助。

**Blocked by:** IC-002、IC-012

**Status:** done

**验收证据**　evidence/IC-BOARD-PANELS.md

**原任务归属**　IC-BOARD-PANELS

**增量覆盖**　IC-002、IC-012

**产品追溯**　04 06 07 08 09 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 14](../follow-up/asset-library/README.md)

**复用核对**　原版画布工具条和缩放控件。已有快捷键与历史命令，核实等价入口。

**改动边界**　合并到画布功能页重设计，保留原偏好范围。纯本地动作不增加网络接口。

## 验收标准

- [x] 收起刷新再展开，切号不串用。拖动宽度后仍能准确定位节点。
- [x] 切换节点查看信息，切换图片信息不改变媒体内容。帮助列表与快捷键一致，输入框内不误触，关闭后恢复焦点。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## t1g2 交付记录

基线 4d9b4313，IC-002、IC-012。原版 canvas-client-page.tsx:683–685、5629 和 canvas-node.tsx:946。独立 HTML 首败缺收起入口，React 首败刷新丢失收起状态。账号与画布隔离保存本地偏好，首次采用 sidePanel，调宽范围 280–480 像素。图片信息随文档保存并可撤销。

ic-board.html 与 /ic-001/canvas 共用 GET /api/workbench 会话、canvas.openCanvas、saveCanvasDocument。合成 PostgreSQL 和本地对象存储，拦截外联。ic-board-panels.spec.mts 通过切号、刷新、拖宽、节点切换、图片显隐、帮助与焦点。UI-004 基线展开宽 1145，补验展开和收起、801 临界及短屏的端口命中。证据 .cache/board/panels.png、.cache/ui-004/ports.json。

同批收敛前两票行数和复杂度，补验个人素材撤销后不提交引用。原版只读，未做生产或付费联调。公共登记与全量 verify 由 t1fx 负责。
