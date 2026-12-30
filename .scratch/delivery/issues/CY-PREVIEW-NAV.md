# CY-PREVIEW-NAV · 镜头定位和全屏预览

**What to build:** 从图书口播镜头定位时间线，全屏预览后按 Esc 回到同一位置。

**Blocked by:** CY-001

**Status:** done

**负责人**　t1g5（父终端 t1fx）

**验收证据**　evidence/CY-PREVIEW-NAV.md

**原任务归属**　CY-PREVIEW-NAV

**增量覆盖**　CY-001

**产品追溯**　13 14 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 17](../follow-up/asset-library/README.md)

**复用核对**　原版工程预览控件与现有剪辑时间线。与 CY-LAYER-REPLACE 协调预览组件写入。

**改动边界**　仅负责定位、全屏和焦点恢复。复用播放器，不重做分层替换或渲染。

## 验收标准

- [x] 点击多个镜头，核对时间线、选中镜头和预览帧。选择变化时迟到预览不能覆盖。
- [x] 退出全屏保留时间和选中项，浏览器拒绝全屏仍可预览，不保存无关工程修订。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。
