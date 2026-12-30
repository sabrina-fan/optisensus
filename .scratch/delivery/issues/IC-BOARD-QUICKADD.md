# IC-BOARD-QUICKADD · 双击画布空白处创建节点

**What to build:** 缩放或平移画布后双击空白处，在该点打开创建菜单并放置节点。

**Blocked by:** IC-003

**Status:** done

**验收证据**　evidence/IC-BOARD-QUICKADD.md

**原任务归属**　IC-BOARD-QUICKADD

**增量覆盖**　IC-003

**产品追溯**　05 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 15](../follow-up/asset-library/README.md)

**复用核对**　原版空白处创建菜单使用画布坐标。复用现有节点创建、上传和素材选择命令。

**改动边界**　画布指针处理、菜单与撤销。保留既有工具栏入口。

## 验收标准

- [x] 双击空白处选择类型，节点落在点击位置。取消不写入，重复点击不会创建两次。
- [x] 双击已有节点、拖动画布、只读状态不误建。通过上传或素材入口创建的节点可撤销。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## t1g2 交付记录

基线 4d9b4313，IC-003。原版 infinite-canvas.tsx:156 排除节点与连线。独立 HTML 首败缺少添加入口，React 首败缺少指针菜单。复用 Creator、attach 和历史命令。

本地合成账号与 PostgreSQL，拦截外联。ic-board.html 和 /ic-001/canvas 共用 canvas.openCanvas、saveCanvasDocument，GET 画布和 PUT /document。ic-board-quickadd.spec.mts 通过落点、取消、重复点击、导入撤销、只读和重开。截图 .cache/board/quickadd.png。

未运行原版、生产或付费联调。公共登记与集成签收由 t1fx 核对。
