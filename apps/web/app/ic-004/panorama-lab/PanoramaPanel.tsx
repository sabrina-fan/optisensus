'use client'

import { PanoramaSourceRow } from './PanoramaSourceRow.tsx'
import { PanoramaTransfer } from './PanoramaTransfer.tsx'
import { PanoramaViewInputs } from './PanoramaViewInputs.tsx'
import { PanoramaViewer } from './PanoramaViewer.tsx'
import { zoomPanoramaView } from './panorama-view.ts'
import { usePanoramaSession } from './use-panorama-session.ts'
import styles from './PanoramaLab.module.css'

export function PanoramaPanel() {
  const session = usePanoramaSession()
  return (
    <section
      className={styles.panel}
      data-testid="panorama-panel"
      data-source={session.source.key}
      data-yaw={session.view.yaw}
      data-pitch={session.view.pitch}
      data-fov={session.view.fov}
      data-hydrated={session.hydrated ? 'true' : 'false'}
    >
      <div className={styles.panelHeader}>
        <div>
          <p className={styles.step}>STEP 01 · PANORAMA VIEWER</p>
          <h2 className={styles.panelTitle}>全景图浏览与视角参数</h2>
        </div>
        <span className={styles.pill}>等距柱状投影 · 视角绑定图源</span>
      </div>
      <p className={styles.panelHint}>
        拖拽画布旋转，滚轮或按钮缩放（fov 25～110）；也可输入精确视角。视角按图源保存在本机
        localStorage，替换图源只读取新图源记录，不覆盖原图源视角。
      </p>
      <div className={styles.panoramaGrid}>
        <PanoramaViewer
          source={session.source}
          view={session.view}
          onViewChange={(next) => {
            session.applyView(next)
          }}
        />
        <div className={styles.controlsColumn}>
          <PanoramaSourceRow
            source={session.source}
            feedback={session.sourceFeedback}
            onReplace={session.replaceSource}
          />
          <PanoramaViewInputs
            view={session.view}
            onApply={session.applyView}
            onZoom={(delta) => {
              session.applyView(zoomPanoramaView(session.view, delta))
            }}
          />
        </div>
      </div>
      <PanoramaTransfer source={session.source} view={session.view} onImported={session.adoptImported} />
    </section>
  )
}
