'use client'

import { useRef, useState } from 'react'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import {
  fetchNarrationEditScript,
  restartNarrationTask,
  saveNarrationAsTemplate,
} from '../../../../../../lib/narration-round-client.ts'
import type {
  JmEditScript,
  JmRoundDownload,
  JmRoundHistory,
} from '../../../../../../lib/narration-round-types.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { downloadRoundMedia, downloadRoundRecord, triggerBlobDownload } from './narration-round-downloads.ts'
import { newRequestKey, restartBodyOf } from './narration-round-request.ts'

export type RoundActionContext = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  setNotice: (notice: NarrationNotice | null) => void
  onRestarted: (task: JmTask) => Promise<void>
  onTaskSynced: (task: JmTask) => Promise<void>
  setRounds: (rounds: JmRoundHistory[]) => void
  onRestartStarted: () => void
}

async function runRoundAction(
  work: () => Promise<void>,
  setWorking: (working: boolean) => void,
  setNotice: (notice: NarrationNotice | null) => void,
): Promise<void> {
  setWorking(true)
  setNotice(null)
  try {
    await work()
  } catch (error) {
    setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    setWorking(false)
  }
}

async function exportTaskScript(ctx: RoundActionContext): Promise<void> {
  const task = ctx.currentTask
  if (!task) return
  const result: JmEditScript = await fetchNarrationEditScript(ctx.workspaceId, ctx.projectId, task.id)
  triggerBlobDownload(
    new Blob([JSON.stringify(result.export, null, 2)], { type: 'application/json' }),
    result.fileName,
  )
  ctx.setNotice({ tone: 'ok', text: `已导出剪辑稿（v${task.version}）` })
}

async function saveTaskTemplate(ctx: RoundActionContext): Promise<void> {
  const task = ctx.currentTask
  if (!task) return
  const result = await saveNarrationAsTemplate(ctx.workspaceId, ctx.projectId, task.id)
  await ctx.onTaskSynced(result.task)
  ctx.setNotice({ tone: 'ok', text: `已保存为素材模板（${result.library.name}）` })
}

async function confirmTaskRestart(ctx: RoundActionContext, key: string): Promise<void> {
  const task = ctx.currentTask
  if (!task) return
  const result = await restartNarrationTask(ctx.workspaceId, ctx.projectId, task.id, restartBodyOf(task, key))
  ctx.setRounds(result.rounds)
  ctx.onRestartStarted()
  await ctx.onRestarted(result.task)
  ctx.setNotice({
    tone: 'ok',
    text: `已在当前任务开始第${result.task.round_number}轮（v${result.task.version}），上一轮已归入历史`,
  })
}

async function downloadRoundItem(
  ctx: RoundActionContext,
  round: JmRoundHistory,
  item: JmRoundDownload,
): Promise<void> {
  const task = ctx.currentTask
  if (!task) return
  const fileName =
    item.kind === 'record'
      ? await downloadRoundRecord({
          workspaceId: ctx.workspaceId,
          projectId: ctx.projectId,
          taskId: task.id,
          round,
        })
      : await downloadRoundMedia({
          workspaceId: ctx.workspaceId,
          projectId: ctx.projectId,
          taskId: task.id,
          round,
          download: item,
        })
  ctx.setNotice({ tone: 'ok', text: `已下载第${round.roundNumber}轮 ${fileName}` })
}

export function useTaskRoundActions(props: {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  setNotice: (notice: NarrationNotice | null) => void
  onRestarted: (task: JmTask) => Promise<void>
  onTaskSynced: (task: JmTask) => Promise<void>
  setRounds: (rounds: JmRoundHistory[]) => void
}) {
  const [working, setWorking] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const requestKeyRef = useRef<string | null>(null)
  const ctx: RoundActionContext = {
    ...props,
    onRestartStarted: () => {
      setConfirming(false)
      requestKeyRef.current = null
    },
  }
  const execute = (work: () => Promise<void>): void => {
    void runRoundAction(work, setWorking, props.setNotice)
  }
  const exportScript = (): void => execute(() => exportTaskScript(ctx))
  const saveTemplate = (): void => execute(() => saveTaskTemplate(ctx))
  const openRestart = (): void => {
    if (!props.currentTask) return
    requestKeyRef.current ??= newRequestKey(props.currentTask)
    setConfirming(true)
  }
  const cancelRestart = (): void => {
    setConfirming(false)
    requestKeyRef.current = null
  }
  const confirmRestart = (): void => {
    const task = props.currentTask
    if (!task) return
    const key = requestKeyRef.current ?? newRequestKey(task)
    requestKeyRef.current = key
    execute(() => confirmTaskRestart(ctx, key))
  }
  const download = (round: JmRoundHistory, item: JmRoundDownload): void =>
    execute(() => downloadRoundItem(ctx, round, item))
  return {
    working,
    confirming,
    exportScript,
    saveTemplate,
    openRestart,
    cancelRestart,
    confirmRestart,
    download,
  }
}
