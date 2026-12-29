'use client'

import { useEffect, useRef, useState } from 'react'
import { requestVideo, type Draft, type Project } from '../../../../../../lib/hypit.ts'
import {
  collectVideoGeneration,
  fetchVideoReadGrant,
  submitVideoGeneration,
  confirmVideoGeneration,
  videoPath,
  recoverVideoGeneration,
  videoClientErrorOf,
} from '../../../../../../lib/video-generation-client.ts'
import type {
  VideoGenerationRequestBody,
  VideoGenerationResult,
} from '../../../../../../lib/video-generation-types.ts'
import { isPendingTask, type DraftController } from './use-draft.ts'

type QueryContext = {
  project: Project
  state: DraftController
  start: boolean
  runId: number
  runRef: { current: number }
  scope: number
  track: (value: boolean) => void
}

type GenerationOperation = Parameters<Parameters<DraftController['action']>[1]>[0]
type GenerationResponse = Awaited<ReturnType<typeof collectVideoGeneration>>

function isCurrentGeneration(query: QueryContext, operation: GenerationOperation): boolean {
  return (
    query.runId === query.runRef.current && query.state.isScopeCurrent(query.scope) && operation.isActive()
  )
}

function isRejectedSubmission(task: Draft['task'], key: string, status: number): boolean {
  return task?.status === 'submitting' && task.request.idempotencyKey === key && status >= 400 && status < 500
}

async function requestGenerationResponse(
  query: QueryContext,
  operation: GenerationOperation,
  previous: Draft['task'],
  request: VideoGenerationRequestBody,
): Promise<GenerationResponse | null> {
  const { project } = query
  const path = videoPath(project.workspaceId, project.projectId)
  try {
    if (previous) {
      return previous.id
        ? await collectVideoGeneration(project.workspaceId, project.projectId, previous.id)
        : await recoverVideoGeneration(path, request)
    }
    const confirmation = await confirmVideoGeneration(path, request)
    if (!isCurrentGeneration(query, operation)) throw new Error('已停止生成')
    operation.patch({ task: { request, status: 'submitting' } })
    return await submitVideoGeneration(path, request, confirmation)
  } catch (error) {
    const failure = videoClientErrorOf(error)
    if (!isCurrentGeneration(query, operation)) return null
    if (!previous && isRejectedSubmission(operation.read().task, request.idempotencyKey, failure.status)) {
      operation.patch({ task: null })
    }
    throw failure
  }
}

async function runGenerationQuery(query: QueryContext, operation: GenerationOperation): Promise<void> {
  const draft = operation.read()
  const previous = query.start ? null : draft.task
  const request = previous?.request ?? requestVideo(draft, query.state.items)
  const response = await requestGenerationResponse(query, operation, previous, request)
  if (!response || !isCurrentGeneration(query, operation)) return
  const { status, invocationId: id } = response.invocation
  operation.patch({ task: { id, status, request, result: response.registered[0] } })
  query.track(['running', 'pending'].includes(status))
  operation.show('视频任务 · ' + status)
}

function useGenerationScopeInvalidation(project: Project, runRef: { current: number }) {
  useEffect(
    () => () => {
      runRef.current += 1
    },
    [project.projectId, project.storageKey, project.workspaceId, runRef],
  )
}

function useGenerationPolling(
  tracking: boolean,
  taskId: string | undefined,
  busy: boolean,
  queryRef: { current: (start: boolean) => Promise<void> },
) {
  const [poll, setPoll] = useState(0)
  useEffect(() => {
    if (!tracking || !taskId || busy) return
    const timer = setTimeout(() => {
      setPoll((value) => value + 1)
      void queryRef.current(false)
    }, 5000)
    return () => clearTimeout(timer)
  }, [tracking, taskId, busy, poll, queryRef])
}

export function useGeneration(project: Project, state: DraftController) {
  const { draft, patch, show, busy } = state
  const [tracking, track] = useState(false)
  const runRef = useRef(0)
  const queryRef = useRef<(start: boolean) => Promise<void>>(async () => undefined)
  const task = draft.task

  async function query(start: boolean) {
    if (state.isBusy()) return
    const scope = state.captureScope()
    const runId = ++runRef.current
    const query = { project, state, start, runId, runRef, scope, track }
    await state.action(start ? '正在提交视频' : '正在查询视频', (operation) =>
      runGenerationQuery(query, operation),
    )
  }
  queryRef.current = query

  useGenerationScopeInvalidation(project, runRef)
  useGenerationPolling(tracking, task?.id, busy, queryRef)

  function stop() {
    runRef.current += 1
    track(false)
    show('停止查询不会取消服务端生成，可稍后继续查询。')
  }

  function forget() {
    runRef.current += 1
    track(false)
    patch({ task: null })
    show('已不再跟踪该任务，服务端仍会继续生成')
  }

  return {
    videoReceipt(key: string, result: VideoGenerationResult) {
      const scope = state.captureScope()
      if (!state.isScopeCurrent(scope)) return
      const currentTask = state.read().task
      if (currentTask?.request.idempotencyKey !== key) return
      runRef.current += 1
      const { status, invocationId: id } = result.invocation
      const updated = state.update(
        (current) =>
          current.task?.request.idempotencyKey === key
            ? {
                ...current,
                task: { request: current.task.request, id, status, result: result.registered[0] },
              }
            : current,
        scope,
      )
      if (updated && state.isScopeCurrent(scope)) track(['running', 'pending'].includes(status))
    },
    tracking,
    taskPending: isPendingTask(draft),
    query,
    continueQuery: () => query(false),
    stop,
    forget,
    download: () => download(project, state),
  }
}
function download(project: Project, { action }: DraftController) {
  return action('申请下载授权', async (operation) => {
    const output = operation.read().task?.result
    if (!output) return
    const grant = await fetchVideoReadGrant(
      project.workspaceId,
      project.projectId,
      output.assetId,
      output.version.versionId,
      'transfer',
    )
    if (!operation.isActive()) return
    const link = document.createElement('a')
    link.href = grant.url
    link.download = output.version.fileName
    link.rel = 'noreferrer'
    link.click()
    operation.show('已请求下载')
  })
}
