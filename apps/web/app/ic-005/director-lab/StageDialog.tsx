'use client'

import { useLayoutEffect, useRef, type ReactNode, type KeyboardEvent } from 'react'
import { AssetPanel } from './AssetPanel.tsx'
import { CameraPanel } from './CameraPanel.tsx'
import { CapturePanel } from './CapturePanel.tsx'
import { MoviePanel } from './MoviePanel.tsx'
import { MotionPanel } from './MotionPanel.tsx'
import { ScenePanel } from './ScenePanel.tsx'
import { StageViewport } from './StageViewport.tsx'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

function cycleFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return
  const dialog = event.currentTarget
  const controls = Array.from(
    dialog.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]'),
  ).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled,[inert] *') && el.checkVisibility())
  const first = controls[0]
  const last = controls.at(-1)
  const boundary = event.shiftKey ? first : last
  if (document.activeElement !== boundary && controls.some((el) => el === document.activeElement)) return
  event.preventDefault()
  const target = event.shiftKey ? last : first
  ;(target ?? dialog).focus()
}

type DialogProps = { controller: DirectorLabController; saveStatus?: ReactNode }
export function StageDialog({ controller, saveStatus }: DialogProps) {
  const { project } = controller
  const busy = controller.capturing || controller.loading
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onKeyDown={cycleFocus}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) controller.closeStage()
      }}
      className={styles.overlay}
      data-testid="director-overlay"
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
        <StageHeader saveStatus={saveStatus} controller={controller} busy={busy} />
        <StageContent controller={controller} />
      </div>
    </dialog>
  )
}
function StageHeader({ controller, busy, saveStatus }: DialogProps & { busy: boolean }) {
  const { project } = controller
  return (
    <header className={styles.dialogHeader}>
      <div>
        <p className={styles.eyebrow}>
          三维导演台 · {project.schema} · 工程 v{project.revision}
        </p>
        <h2 className={styles.dialogTitle}>角色、模型与机位取景</h2>
        {controller.document.directorId && (
          <p className={styles.meta}>
            节点 {controller.document.directorId} · {saveStatus}
          </p>
        )}
        {controller.actionError && <p role="alert">{controller.actionError}</p>}
      </div>
      <div className={styles.dialogActions}>
        {controller.video.encoding && (
          <button type="button" className={styles.secondaryButton} onClick={controller.video.cancel}>
            取消导出
          </button>
        )}
        {controller.tray.canCancel && (
          <button type="button" className={styles.secondaryButton} onClick={controller.tray.cancel}>
            取消取景
          </button>
        )}
        <span className={styles.meta} data-testid="director-project-meta">
          工程 v{project.revision} · {project.assets.length} 素材 · {project.objects.length} 对象 ·{' '}
          {project.cameras.length} 机位
        </span>
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="director-close"
          disabled={busy}
          onClick={controller.closeStage}
        >
          返回画布
        </button>
      </div>
    </header>
  )
}
function StageContent({ controller }: { controller: DirectorLabController }) {
  return (
    <div className={styles.stageLayout} inert={controller.capturing}>
      <div className={styles.stageMain}>
        <StageViewport controller={controller} />
        <MotionPanel controller={controller} />
        <ScenePanel controller={controller} />
        <AssetPanel controller={controller} />
      </div>
      <aside className={styles.stageSide}>
        <CameraPanel controller={controller} />
        <MoviePanel controller={controller} />
        <CapturePanel controller={controller} />
      </aside>
    </div>
  )
}
