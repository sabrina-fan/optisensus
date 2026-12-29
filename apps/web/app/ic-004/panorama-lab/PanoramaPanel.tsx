'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { PanoramaSourceRow } from './PanoramaSourceRow.tsx'
import { PanoramaTransfer } from './PanoramaTransfer.tsx'
import { PanoramaViewInputs } from './PanoramaViewInputs.tsx'
import { PanoramaViewer } from './PanoramaViewer.tsx'
import { zoomPanoramaView } from './panorama-view.ts'
import { usePanoramaSession } from './use-panorama-session.ts'
import styles from './PanoramaLab.module.css'

export function PanoramaPanel() {
  const session = usePanoramaSession()
  const preview = {
    label: '全景预览',
    children: (
      <PanoramaViewer
        source={session.source}
        view={session.view}
        onViewChange={(next) => {
          session.applyView(next)
        }}
      />
    ),
  }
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
      <WorkspaceLayout
        variant="editor"
        label="图源与视角"
        tools={preview}
        toolbar={
          <header className={styles.panelHeader}>
            <h1>全景图与镜头</h1>
            <span className={styles.muted}>拖拽旋转 · 滚轮缩放 · 视角按图源保存在本机</span>
          </header>
        }
        actions={
          <PanoramaTransfer source={session.source} view={session.view} onImported={session.adoptImported} />
        }
      >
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
      </WorkspaceLayout>
    </section>
  )
}
