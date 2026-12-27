'use client'

import { AssetPanel } from './AssetPanel.tsx'
import { CameraPanel } from './CameraPanel.tsx'
import { CapturePanel } from './CapturePanel.tsx'
import { StageViewport } from './StageViewport.tsx'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

export function StageDialog({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  return (
    <div
      className={styles.overlay}
      data-testid="director-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="三维导演台"
    >
      <div
        className={styles.dialog}
        data-testid="director-stage"
        data-ready={controller.stageReady ? 'true' : 'false'}
        data-view={controller.viewMode}
        data-active-camera={project.activeCameraId}
        data-revision={project.revision}
        data-schema={project.schema}
        data-restored={controller.restored ? 'true' : 'false'}
        data-objects={project.objects.length}
        data-cameras={project.cameras.length}
        data-assets={project.assets.length}
      >
        <header className={styles.dialogHeader}>
          <div>
            <p className={styles.eyebrow}>
              三维导演台 · {project.schema} · 工程 v{project.revision}
            </p>
            <h2 className={styles.dialogTitle}>角色、模型与机位取景</h2>
            {controller.document.directorId && (
              <p className={styles.meta}>
                节点 {controller.document.directorId} ·
                截图时自动保存，也可单独保存机位。关闭会丢弃未保存的修改。
              </p>
            )}
            {controller.actionError && <p role="alert">{controller.actionError}</p>}
          </div>
          <div className={styles.dialogActions}>
            <span className={styles.meta} data-testid="director-project-meta">
              工程 v{project.revision} · {project.assets.length} 素材 · {project.objects.length} 对象 ·{' '}
              {project.cameras.length} 机位
            </span>
            <button
              type="button"
              className={styles.secondaryButton}
              data-testid="director-close"
              disabled={controller.capturing || controller.loading}
              onClick={controller.closeStage}
            >
              返回画布
            </button>
          </div>
        </header>
        <StageContent controller={controller} />
      </div>
    </div>
  )
}
function StageContent({ controller }: { controller: DirectorLabController }) {
  return (
    <div className={styles.stageLayout} inert={controller.capturing}>
      <div className={styles.stageMain}>
        <StageViewport controller={controller} />
        <AssetPanel controller={controller} />
      </div>
      <aside className={styles.stageSide}>
        <CameraPanel controller={controller} />
        <CapturePanel controller={controller} />
      </aside>
    </div>
  )
}
