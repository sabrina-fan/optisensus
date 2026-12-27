'use client'

import { useEffect, useState } from 'react'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

function ForgetConfirm({ state, onCancel }: { state: StudioController; onCancel: () => void }) {
  return (
    <div className={styles.confirm} role="alertdialog" aria-labelledby="hypit-forget-title">
      <strong id="hypit-forget-title">不再跟踪这条任务？</strong>
      <p>服务端仍会继续生成，本页将不再保留任务进度。</p>
      <div className={styles.confirmActions}>
        <button type="button" onClick={state.forget}>
          不再跟踪
        </button>
        <button type="button" onClick={onCancel}>
          保留任务
        </button>
      </div>
    </div>
  )
}

type TaskButtonProps = {
  state: StudioController
  confirming: boolean
  setConfirming: (value: boolean) => void
  canWrite: boolean
}

type TaskButton = { key: string; label: string; disabled: boolean; run: () => void }

function taskButtons({ state, confirming, setConfirming, canWrite }: TaskButtonProps): TaskButton[] {
  const { draft, tracking, taskPending, pendingReplace, stop, continueQuery, download } = state
  const locked = !canWrite || Boolean(pendingReplace)
  const stopButton: TaskButton = { key: 'stop', label: '停止查询', disabled: locked, run: stop }
  if (tracking) return [stopButton]
  const buttons: TaskButton[] = []
  if (taskPending) {
    buttons.push({
      key: 'continue',
      label: '继续查询',
      disabled: locked || state.busy,
      run: () => void continueQuery(),
    })
  }
  if (!confirming) {
    buttons.push({ key: 'forget', label: '不再跟踪', disabled: locked, run: () => setConfirming(true) })
  }
  if (draft.task?.result) {
    buttons.push({
      key: 'download',
      label: '下载成片',
      disabled: state.busy || locked,
      run: () => void download(),
    })
  }
  return buttons
}

function TaskButtons(props: TaskButtonProps) {
  const buttons = taskButtons(props)
  return (
    <div className={styles.actions}>
      {buttons.map((button) => (
        <button key={button.key} type="button" disabled={button.disabled} onClick={button.run}>
          {button.label}
        </button>
      ))}
    </div>
  )
}

export function GenerationActions({ state, canWrite }: { state: StudioController; canWrite: boolean }) {
  const task = state.draft.task
  const [confirming, setConfirming] = useState(false)
  useEffect(() => setConfirming(false), [task?.id, task?.status])
  if (!task) return null
  return (
    <section className={styles.taskPanel} aria-label="视频任务">
      <p>任务状态 · {task.status}</p>
      <TaskButtons state={state} confirming={confirming} setConfirming={setConfirming} canWrite={canWrite} />
      {confirming ? <ForgetConfirm state={state} onCancel={() => setConfirming(false)} /> : null}
    </section>
  )
}
