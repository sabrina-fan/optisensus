'use client'

import { ShotTray } from './ShotTray.tsx'
import { isCaptureNode } from './document.ts'
import { readCaptureLineage } from './lineage.ts'
import { cameraCapturePlan, selectedCameraIds } from './project.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

function CaptureGuard({ reason }: { reason: string | null }) {
  const blocked = reason !== null
  return (
    <div
      className={blocked ? styles.guardBlocked : styles.guardClear}
      data-testid="director-capture-guard"
      data-state={blocked ? 'blocked' : 'clear'}
    >
      {blocked ? `已阻止截图写回：${reason}` : '模型与机位就绪，可截图写回画布'}
    </div>
  )
}

function CaptureStatus({ state, text }: { state: string; text: string }) {
  return (
    <div
      className={styles.captureStatus}
      data-testid="director-capture-status"
      data-state={state}
      role="status"
    >
      {text}
    </div>
  )
}

function LatestCapture({ controller }: { controller: DirectorLabController }) {
  const shots = controller.document.nodes.filter(
    (node) =>
      isCaptureNode(node) &&
      (!controller.document.directorId || node.metadata.sourceNodeId === controller.document.directorId),
  )
  const latestNode = shots[shots.length - 1]
  const latest = latestNode ? readCaptureLineage(latestNode) : null
  if (!latest || !latestNode) return null
  return (
    <div
      className={styles.lastCapture}
      data-testid="director-last-capture"
      data-shot-id={latestNode.id}
      data-revision={latest.directorRevision}
      data-camera-name={latest.cameraName}
      data-sha256={latest.sha256}
    >
      <strong>最新写回：{latest.title}</strong>
      <span>{latest.summary}</span>
      <span className={styles.mono}>
        {latest.width}×{latest.height} · {latest.bytes} 字节 · {latest.mediaKey}
      </span>
    </div>
  )
}

export function CapturePanel({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  const active = project.cameras.find((camera) => camera.id === project.activeCameraId)
  const plan = active ? cameraCapturePlan(project, active.id) : null
  const blocked = controller.captureBlockedReason !== null
  const disabled = blocked || controller.capturing || !controller.hydrated
  const selected = selectedCameraIds(project).length
  const batchDisabled = disabled || !selected
  const specText = plan
    ? `输出：${plan.filename} · ${plan.width}×${plan.height} · ${plan.camera.name} · 工程 v${project.revision}`
    : '输出：无机位'
  return (
    <section className={styles.sidePanel} data-testid="director-capture-panel">
      <div className={styles.sectionHead}>
        <h3>取景截图与写回</h3>
        <span className={styles.muted}>PNG 校验后写回</span>
      </div>
      <p className={styles.mono} data-testid="director-capture-spec">
        {specText}
      </p>
      <ShotTray controller={controller} disabled={disabled} />
      {controller.document.directorId && (
        <button
          type="button"
          disabled={disabled}
          className={styles.secondaryButton}
          onClick={() => void controller.actions.capture('save')}
        >
          保存工程与机位
        </button>
      )}
      <CaptureGuard reason={controller.captureBlockedReason} />
      <button
        type="button"
        className={styles.captureButton}
        data-testid="director-capture"
        disabled={disabled}
        onClick={() => void controller.actions.capture()}
      >
        {controller.capturing ? '正在取景并校验 PNG…' : '截图当前机位并写回画布'}
      </button>
      {/* 保留对话框末端的焦点，模型就绪时只改变能否执行。 */}
      <button
        type="button"
        className={styles.secondaryButton}
        aria-disabled={batchDisabled}
        onClick={() => {
          if (!batchDisabled) void controller.actions.capture('batch')
        }}
      >
        批量截图并写回（{selected}）
      </button>
      <CaptureStatus state={controller.captureState.state} text={controller.captureState.text} />
      <LatestCapture controller={controller} />
    </section>
  )
}
