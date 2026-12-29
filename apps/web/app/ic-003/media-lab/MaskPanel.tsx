'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'

import { MASK_SOURCE_LABEL } from './mask-drawing.ts'
import { MaskBrushTools, MaskPreviewTools, MaskReadouts, MaskStageView, MaskZoomTools } from './MaskParts.tsx'
import { PanelHeader, PanelHint } from './PanelChrome.tsx'
import { useMaskController } from './use-mask-controller.ts'
import styles from './MaskPanel.module.css'

export function MaskPanel() {
  const controller = useMaskController()
  const size = controller.imageSize
  return (
    <section className={styles.panel} data-testid="mask-panel" data-source={controller.source}>
      <WorkspaceLayout
        variant="canvas"
        label="蒙版画布"
        toolbar={
          <>
            <PanelHeader
              title="蒙版绘制与预览"
              meta={
                <>
                  底图：<span data-testid="mask-image-name">{MASK_SOURCE_LABEL[controller.source]}</span> ·{' '}
                  <span data-testid="mask-image-size">
                    {size === null ? '加载中…' : `${size.width} × ${size.height} px`}
                  </span>
                </>
              }
            />
            <PanelHint>
              缩放后仍按原图像素写入蒙版。绘制/擦除使用圆头笔刷；撤销、重做与像素计数基于同一张原始分辨率画布。切换底图会清空蒙版与历史，绝不复用旧坐标。
            </PanelHint>
          </>
        }
      >
        <div className={styles.maskLayout}>
          <MaskStageView controller={controller} />
          <div className={styles.maskRail}>
            <MaskZoomTools controller={controller} />
            <MaskBrushTools controller={controller} />
            <MaskPreviewTools controller={controller} />
            <MaskReadouts controller={controller} />
          </div>
        </div>
      </WorkspaceLayout>
    </section>
  )
}
