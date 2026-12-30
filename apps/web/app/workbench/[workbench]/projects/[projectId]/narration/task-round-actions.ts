'use client'

import { createNarrationApi } from '../../../../../../lib/narration-api.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import {
  restartNarrationTask,
  saveNarrationAsTemplate,
} from '../../../../../../lib/narration-round-client.ts'
import type {
  JmEditScript,
  JmRoundDownload,
  JmRoundHistory,
} from '../../../../../../lib/narration-round-types.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask, type AuthoringLease, type AuthoringScope } from './authoring-scope.ts'
import { prepareRoundMediaDownload, prepareRoundRecordDownload } from '../../../../../../lib/jm-downloads.ts'
import { triggerBlobDownload } from './narration-round-downloads.ts'
import { newRequestKey, restartBodyOf } from './narration-round-request.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'

type RoundActionContext = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  onRestarted: (task: JmTask) => Promise<void>
  onTaskSynced: (task: JmTask) => Promise<void>
  setRounds: (rounds: JmRoundHistory[]) => void
  onRestartStarted: () => void
}

function currentTaskOf(ctx: RoundActionContext): JmTask {
  if (!ctx.currentTask) throw new Error('当前任务不存在，请重新打开任务。')
  return ctx.currentTask
}

function fetchTaskScript(ctx: RoundActionContext): Promise<JmEditScript> {
  const task = currentTaskOf(ctx)
  return createNarrationApi(ctx.workspaceId, ctx.projectId).editScript(task)
}

function saveTaskTemplate(ctx: RoundActionContext) {
  const task = currentTaskOf(ctx)
  return saveNarrationAsTemplate(ctx.workspaceId, ctx.projectId, task.id)
}

function confirmTaskRestart(ctx: RoundActionContext, key: string) {
  const task = currentTaskOf(ctx)
  return restartNarrationTask(ctx.workspaceId, ctx.projectId, task.id, restartBodyOf(task, key))
}

function downloadRoundItem(ctx: RoundActionContext, round: JmRoundHistory, item: JmRoundDownload) {
  const task = currentTaskOf(ctx)
  if (item.kind === 'record') {
    return prepareRoundRecordDownload({
      workspaceId: ctx.workspaceId,
      projectId: ctx.projectId,
      taskId: task.id,
      round,
    })
  }
  return prepareRoundMediaDownload({
    workspaceId: ctx.workspaceId,
    projectId: ctx.projectId,
    taskId: task.id,
    round,
    download: item,
  })
}

type RoundActionProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  setNotice: (notice: NarrationNotice | null) => void
  onRestarted: (task: JmTask) => Promise<void>
  onTaskSynced: (task: JmTask) => Promise<void>
  setRounds: (rounds: JmRoundHistory[]) => void
}

type RoundControl = {
  props: RoundActionProps
  authoring: AuthoringScope
  working: boolean
  confirming: boolean
  setWorking: (working: boolean) => void
  setConfirming: (confirming: boolean) => void
  requestKeyRef: { current: string | null }
}

function roundTaskScope(props: RoundActionProps) {
  const task = props.currentTask
  const taskId = task?.id ?? null
  const taskVersion = task?.version ?? 0
  const roundKey = task?.round_key ?? null
  return {
    taskId,
    taskVersion,
    roundKey,
    target: {
      workspaceId: props.workspaceId,
      projectId: props.projectId,
      taskId,
      taskVersion,
      roundKey,
    },
  }
}

function useRoundControl(props: RoundActionProps): RoundControl {
  const [working, setWorking] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const requestKeyRef = useRef<string | null>(null)
  const scope = roundTaskScope(props)
  const authoring = useAuthoringScope(scope.target)
  useLayoutEffect(() => {
    setWorking(false)
  }, [props.workspaceId, props.projectId, scope.taskId, scope.roundKey])
  useLayoutEffect(() => {
    setConfirming(false)
    requestKeyRef.current = null
  }, [props.workspaceId, props.projectId, scope.taskId, scope.taskVersion, scope.roundKey])
  return { props, authoring, working, confirming, setWorking, setConfirming, requestKeyRef }
}

function roundActionContext(control: RoundControl): RoundActionContext {
  const { props } = control
  const ctx: RoundActionContext = {
    workspaceId: props.workspaceId,
    projectId: props.projectId,
    currentTask: props.currentTask,
    onRestarted: props.onRestarted,
    onTaskSynced: props.onTaskSynced,
    setRounds: props.setRounds,
    onRestartStarted: () => {
      control.setConfirming(false)
      control.requestKeyRef.current = null
    },
  }
  return ctx
}

function runRoundAction<T>(
  control: RoundControl,
  key: string,
  work: () => Promise<T>,
  success: (result: T, lease: AuthoringLease) => void | Promise<void>,
): void {
  void runAuthoringTask({
    scope: control.authoring,
    key,
    exclusive: true,
    start: () => {
      control.setWorking(true)
      control.props.setNotice(null)
    },
    work,
    success,
    failure: (error) => control.props.setNotice({ tone: 'error', text: errorMessageOf(error) }),
    finish: () => control.setWorking(false),
  })
}

function exportScriptAction(control: RoundControl, ctx: RoundActionContext): void {
  const exportedTask = control.props.currentTask
  if (!exportedTask) return
  runRoundAction(
    control,
    'export-script',
    () => fetchTaskScript(ctx),
    (result) => {
      triggerBlobDownload(
        new Blob([JSON.stringify(result.export, null, 2)], { type: 'application/json' }),
        result.fileName,
      )
      control.props.setNotice({ tone: 'ok', text: `已导出剪辑稿（v${exportedTask.version}）` })
    },
  )
}

function saveTemplateAction(control: RoundControl, ctx: RoundActionContext): void {
  runRoundAction(
    control,
    'save-template',
    () => saveTaskTemplate(ctx),
    async (result, lease) => {
      control.authoring.transitionTask(lease, result.task)
      await ctx.onTaskSynced(result.task)
      if (!control.authoring.isActive(lease)) return
      control.props.setNotice({ tone: 'ok', text: `已保存为素材模板（${result.library.name}）` })
    },
  )
}

function openRestartAction(control: RoundControl): void {
  const task = control.props.currentTask
  if (!task) return
  control.requestKeyRef.current ??= newRequestKey(task)
  control.setConfirming(true)
}

function cancelRestartAction(control: RoundControl): void {
  control.setConfirming(false)
  control.requestKeyRef.current = null
}

function confirmRestartAction(control: RoundControl, ctx: RoundActionContext): void {
  const task = control.props.currentTask
  if (!task) return
  const key = control.requestKeyRef.current ?? newRequestKey(task)
  control.requestKeyRef.current = key
  runRoundAction(
    control,
    `restart-${task.id}`,
    () => confirmTaskRestart(ctx, key),
    async (result, lease) => {
      control.authoring.transitionTask(lease, result.task)
      ctx.setRounds(result.rounds)
      ctx.onRestartStarted()
      await ctx.onRestarted(result.task)
      if (!control.authoring.isTask(task.id)) return
      control.props.setNotice({
        tone: 'ok',
        text: `已在当前任务开始第${result.task.round_number}轮（v${result.task.version}），上一轮已归入历史`,
      })
    },
  )
}

function downloadRoundAction(
  control: RoundControl,
  ctx: RoundActionContext,
  round: JmRoundHistory,
  item: JmRoundDownload,
): void {
  runRoundAction(
    control,
    `download-${round.roundKey}-${item.kind}-${item.segmentIndex ?? 'full'}`,
    () => downloadRoundItem(ctx, round, item),
    (download) => {
      triggerBlobDownload(download.blob, download.fileName)
      control.props.setNotice({ tone: 'ok', text: `已下载第${round.roundNumber}轮 ${download.fileName}` })
    },
  )
}

export function useTaskRoundActions(props: RoundActionProps) {
  const control = useRoundControl(props)
  const ctx = roundActionContext(control)
  return {
    working: control.working,
    confirming: control.confirming,
    exportScript: () => exportScriptAction(control, ctx),
    saveTemplate: () => saveTemplateAction(control, ctx),
    openRestart: () => openRestartAction(control),
    cancelRestart: () => cancelRestartAction(control),
    confirmRestart: () => confirmRestartAction(control, ctx),
    download: (round: JmRoundHistory, item: JmRoundDownload) =>
      downloadRoundAction(control, ctx, round, item),
  }
}
