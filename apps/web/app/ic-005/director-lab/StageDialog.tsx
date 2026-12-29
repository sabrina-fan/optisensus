'use client'

import { useLayoutEffect, useRef, type ReactNode, type KeyboardEvent } from 'react'
import { AssetPanel } from './AssetPanel.tsx'
import { CameraPanel } from './CameraPanel.tsx'
import { CaptureActions, CapturePanel } from './CapturePanel.tsx'
import { MoviePanel } from './MoviePanel.tsx'
import { MotionPanel } from './MotionPanel.tsx'
import { ScenePanel } from './ScenePanel.tsx'
import { StageViewport } from './StageViewport.tsx'
import type { DirectorLabController } from './use-director-lab.ts'
import { ObjectEditor } from './ObjectEditor.tsx'
import { itemKey, sceneItems } from './object-actions.ts'
import layout from './StageLayout.module.css'
import styles from './DirectorLab.module.css'

function cycleFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab' || event.currentTarget.querySelector('dialog[open]')) return
  const dialog = event.currentTarget
  if (document.activeElement?.matches('[tabindex="-1"][id^="stage-"]')) return
  const controls = Array.from(
    dialog.querySelectorAll<HTMLElement>('button,input,select,textarea,summary,a[href],[tabindex]'),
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
        if (!busy && e.target === e.currentTarget)
          controller.tray.requestClose(controller.closeStage, controller.captureBlockedReason)
      }}
      className={layout.overlay}
      data-testid="director-overlay"
      aria-modal="true"
      aria-label="三维导演台"
    >
      <div
        className={layout.stage}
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
  const { project, actions, video, tray } = controller
  const selected = sceneItems(project).find((item) => itemKey(item) === actions.selection[0])
  return (
    <header className={layout.header}>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="director-close"
        disabled={busy}
        onClick={() => controller.tray.requestClose(controller.closeStage, controller.captureBlockedReason)}
      >
        返回画布
      </button>
      <strong className={layout.selection}>
        {actions.selection.length > 1
          ? `已选 ${actions.selection.length} 项`
          : (selected?.name ?? '三维导演台')}
      </strong>
      <span className={layout.meta} data-testid="director-project-meta">
        工程 v{project.revision} · {project.assets.length} 素材 · {project.objects.length} 对象 ·{' '}
        {project.cameras.length} 机位
      </span>
      {controller.document.directorId && <div className={layout.save}>{saveStatus}</div>}
      {video.encoding && (
        <button type="button" className={styles.secondaryButton} onClick={video.cancel}>
          取消导出
        </button>
      )}
      {tray.canCancel && (
        <button type="button" className={styles.secondaryButton} onClick={tray.cancel}>
          取消取景
        </button>
      )}
      {controller.actionError && <div role="alert">{controller.actionError}</div>}
    </header>
  )
}

const tools = [
  ['objects', '对象'],
  ['add', '添加'],
  ['properties', '属性'],
  ['camera', '机位'],
  ['scene', '场景'],
  ['motion', '轨道'],
  ['shots', '暂存'],
  ['video', '视频'],
] as const

function StageTools({ controller }: DialogProps) {
  return (
    <nav className={layout.tools} aria-label="导演台工具">
      {tools.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-controls={'stage-' + id}
          onClick={() => {
            const panel = document.getElementById('stage-' + id)
            panel?.scrollIntoView({ block: 'start' })
            panel?.focus({ preventScroll: true })
          }}
        >
          {label}
          {id === 'shots' && controller.tray.shots.length > 0 && <sup>{controller.tray.shots.length}</sup>}
        </button>
      ))}
    </nav>
  )
}

function StageContent({ controller }: DialogProps) {
  return (
    <div className={layout.workspace} inert={controller.capturing}>
      <StageViewport controller={controller} />
      <StageTools controller={controller} />
      <div className={layout.panels}>
        <AssetPanel controller={controller} />
        <aside className={layout.inspector} aria-label="导演台检查器">
          <div id="stage-properties" tabIndex={-1}>
            <ObjectEditor controller={controller} />
          </div>
          <div id="stage-camera" tabIndex={-1}>
            <CameraPanel controller={controller} />
          </div>
          <div id="stage-scene" tabIndex={-1}>
            <ScenePanel controller={controller} />
          </div>
          <div id="stage-shots" tabIndex={-1}>
            <CapturePanel controller={controller} />
          </div>
          <div id="stage-video" tabIndex={-1}>
            <MoviePanel controller={controller} />
          </div>
        </aside>
        <div className={layout.timeline} id="stage-motion" tabIndex={-1}>
          <MotionPanel controller={controller} />
        </div>
      </div>
      <CaptureActions controller={controller} />
    </div>
  )
}
