'use client'

import { useEffect, useState } from 'react'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import { fetchNarrationRounds } from '../../../../../../lib/narration-round-client.ts'
import type { JmRoundHistory } from '../../../../../../lib/narration-round-types.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { useTaskRoundActions } from './task-round-actions.ts'
import { useLatestRequest } from './use-latest-request.ts'
import { RestartConfirm, RoundHistoryCard, RoundPanelActions } from './TaskRoundParts.tsx'
import styles from './narration.module.css'

export type TaskRoundPanelProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  setNotice: (notice: NarrationNotice | null) => void
  onRestarted: (task: JmTask) => Promise<void>
  onTaskSynced: (task: JmTask) => Promise<void>
}

function useRoundHistory(
  workspaceId: string,
  projectId: string,
  currentTask: JmTask | null,
  setNotice: (notice: NarrationNotice | null) => void,
) {
  const [rounds, setRounds] = useState<JmRoundHistory[]>([])
  const [loaded, setLoaded] = useState(false)
  const taskId = currentTask?.id ?? null
  const roundKey = currentTask?.round_key ?? ''
  const requests = useLatestRequest()
  useEffect(() => {
    if (!taskId) {
      requests.invalidate()
      setRounds([])
      setLoaded(false)
      return
    }
    const ticket = requests.begin()
    setLoaded(false)
    void fetchNarrationRounds(workspaceId, projectId, taskId)
      .then((view) => {
        if (!requests.isCurrent(ticket)) return
        setRounds(view.rounds)
        setLoaded(true)
      })
      .catch((error: unknown) => {
        if (!requests.isCurrent(ticket)) return
        setRounds([])
        setLoaded(true)
        setNotice({ tone: 'error', text: errorMessageOf(error) })
      })
    return () => {
      requests.invalidate()
    }
  }, [projectId, requests, roundKey, setNotice, taskId, workspaceId])
  return { rounds, loaded, setRounds }
}

export function TaskRoundPanel(props: TaskRoundPanelProps) {
  const { workspaceId, projectId, currentTask, canWrite, busy, setNotice } = props
  const { rounds, loaded, setRounds } = useRoundHistory(workspaceId, projectId, currentTask, setNotice)
  const actions = useTaskRoundActions({ ...props, setRounds })
  if (!currentTask) return null
  const disabled = busy || actions.working
  return (
    <section className={styles.sectionBlock} data-testid="narration-task-round-panel">
      <div className={styles.subHead}>
        <h3>剪辑稿导出与同任务重新制作</h3>
        <span className={styles.badge}>第{currentTask.round_number}轮</span>
      </div>
      <RoundPanelActions
        task={currentTask}
        canWrite={canWrite}
        disabled={disabled}
        onExport={actions.exportScript}
        onSaveTemplate={actions.saveTemplate}
        onOpenRestart={actions.openRestart}
      />
      {actions.confirming ? (
        <RestartConfirm
          task={currentTask}
          working={actions.working}
          onConfirm={actions.confirmRestart}
          onCancel={actions.cancelRestart}
        />
      ) : null}
      <RoundHistoryCard
        task={currentTask}
        rounds={rounds}
        loaded={loaded}
        working={actions.working}
        onDownload={actions.download}
      />
    </section>
  )
}
