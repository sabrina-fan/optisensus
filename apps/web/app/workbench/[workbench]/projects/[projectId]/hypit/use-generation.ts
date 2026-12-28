'use client'

import { useEffect, useRef, useState } from 'react'
import { requestVideo, type Project } from '../../../../../../lib/hypit.ts'
import {
  collectVideoGeneration,
  fetchVideoReadGrant,
  submitVideoGeneration,
  confirmVideoGeneration,
  videoPath,
  recoverVideoGeneration,
  videoClientErrorOf,
} from '../../../../../../lib/video-generation-client.ts'
import { isPendingTask, type DraftController } from './use-draft.ts'

type QueryContext = {
  project: Project
  state: DraftController
  start: boolean
  runId: number
  runRef: { current: number }
  track: (value: boolean) => void
}

async function runGenerationQuery({ project, state, start, runId, runRef, track }: QueryContext) {
  const { draft, items, patch, action, show } = state
  await action(start ? '正在提交视频' : '正在查询视频', async () => {
    const previous = start ? null : draft.task
    const request = start ? requestVideo(draft, items) : (previous?.request ?? requestVideo(draft, items))
    const path = videoPath(project.workspaceId, project.projectId)
    const send = async () => {
      const confirmation = await confirmVideoGeneration(path, request)
      if (runId !== runRef.current) throw new Error('已停止生成')
      patch({ task: { request, status: 'submitting' } })
      return submitVideoGeneration(path, request, confirmation)
    }
    const response = await (
      previous
        ? previous.id
          ? collectVideoGeneration(project.workspaceId, project.projectId, previous.id)
          : recoverVideoGeneration(path, request)
        : send()
    ).catch((error: unknown) => {
      const failure = videoClientErrorOf(error)
      if (!previous && runId === runRef.current && failure.status >= 400 && failure.status < 500)
        patch({ task: null })
      throw failure
    })
    if (runId !== runRef.current) return
    const { status, invocationId: id } = response.invocation
    patch({ task: { id, status, request, result: response.registered[0] } })
    track(['running', 'pending'].includes(status))
    show('视频任务 · ' + status)
  })
}

export function useGeneration(project: Project, state: DraftController) {
  const { draft, patch, show, busy } = state
  const [tracking, track] = useState(false)
  const [poll, setPoll] = useState(0)
  const runRef = useRef(0)
  const queryRef = useRef<(start: boolean) => Promise<void>>(async () => undefined)
  const task = draft.task

  async function query(start: boolean) {
    const runId = ++runRef.current
    await runGenerationQuery({ project, state, start, runId, runRef, track })
  }
  queryRef.current = query

  useEffect(() => {
    if (!tracking || !task?.id || busy) return
    const timer = setTimeout(() => {
      setPoll((value) => value + 1)
      void queryRef.current(false)
    }, 5000)
    return () => clearTimeout(timer)
  }, [tracking, task?.id, busy, poll])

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
    videoReceipt(
      key: string,
      result: import('../../../../../../lib/video-generation-types.ts').VideoGenerationResult,
    ) {
      if (task?.request.idempotencyKey !== key) return
      runRef.current += 1
      const { status, invocationId: id } = result.invocation
      patch({ task: { request: task.request, id, status, result: result.registered[0] } })
      track(['running', 'pending'].includes(status))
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
function download(project: Project, { draft: { task }, action, show }: DraftController) {
  return action('申请下载授权', async () => {
    const output = task?.result
    if (!output) return
    const grant = await fetchVideoReadGrant(
      project.workspaceId,
      project.projectId,
      output.assetId,
      output.version.versionId,
      'transfer',
    )
    const link = document.createElement('a')
    link.href = grant.url
    link.download = output.version.fileName
    link.rel = 'noreferrer'
    link.click()
    show('已请求下载')
  })
}
