'use client'

import { useLayoutEffect } from 'react'
import {
  completeFirstSegmentUpload,
  extractNarrationTailFrame,
  errorMessageOf,
} from '../../../../../../lib/narration-client.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask } from './authoring-scope.ts'
import type { LatestRequestTicket } from './latest-request.ts'
import { useLatestRequest } from './use-latest-request.ts'
import type { SegmentReviewRuntime } from './segment-review-actions.ts'

function currentVersion(runtime: SegmentReviewRuntime) {
  const first = runtime.data?.segments.find((s) => s.index === 0)
  return first?.versions.find((v) => v.isActive && v.versionId === first.activeVersionId)
}

export function useCurrentTail(runtime: SegmentReviewRuntime, task: JmTask | null) {
  const active = currentVersion(runtime)
  const revision = useLatestRequest()
  useLayoutEffect(
    () => () => revision.invalidate(),
    [active?.versionId, revision, runtime.canWrite, task?.id, task?.version],
  )
  if (!runtime.canWrite || task?.kind !== 'narration' || !active || runtime.data?.taskId !== task.id)
    return null

  const busy = [runtime.action, runtime.busy, runtime.upload].some(Boolean)
  return async () => {
    if (busy) return
    const { scope: authoring, workspaceId, projectId, setAction, setNotice, onChanged } = runtime
    let request: LatestRequestTicket | null = null
    await runAuthoringTask({
      scope: authoring,
      key: 'review-current-tail',
      exclusive: true,
      start: () => {
        setAction('tail')
        setNotice(null)
      },
      work: async (lease) => {
        request = revision.begin()
        if (!authoring.isActive(lease) || !revision.isCurrent(request)) return null
        const bound = await completeFirstSegmentUpload(workspaceId, projectId, task.id, {
          expectedVersion: task.version,
          segmentVersionId: active.versionId,
          sha256: active.sha256,
        })
        if (!authoring.isActive(lease) || !revision.isCurrent(request)) return null
        if (bound.task.id !== task.id) throw new Error('绑定任务不一致，请刷新后重试')
        const result = await extractNarrationTailFrame(workspaceId, projectId, task.id, bound.task.version)
        if (!authoring.isActive(lease) || !revision.isCurrent(request)) return null
        if (!matchesTail(result, task.id, active.sha256)) throw new Error('尾帧来源不一致，请刷新后重试')
        return result
      },
      success: async (result) => {
        if (!result || !request || !revision.isCurrent(request)) return
        setNotice({
          tone: 'ok',
          text:
            '已绑定首段 v' + active.versionNumber + (result.cache_hit ? '，已复用尾帧' : '，已提取 PNG 尾帧'),
        })
        await onChanged()
      },
      failure: async (error) => {
        if (!request || !revision.isCurrent(request)) return
        setNotice({ tone: 'error', text: errorMessageOf(error) })
        await onChanged()
      },
      finish: () => setAction(null),
    })
  }
}

function matchesTail(
  result: Awaited<ReturnType<typeof extractNarrationTailFrame>>,
  taskId: string,
  sha256: string,
) {
  return result.task.id === taskId && result.tail_frame.cache?.source_sha256 === sha256
}
