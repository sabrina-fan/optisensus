'use client'

import { useLayoutEffect, useRef } from 'react'
import {
  completeFirstSegmentUpload,
  extractNarrationTailFrame,
  errorMessageOf,
} from '../../../../../../lib/narration-client.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import type { SegmentReviewRuntime } from './segment-review-actions.ts'

function currentVersion(runtime: SegmentReviewRuntime) {
  const first = runtime.data?.segments.find((s) => s.index === 0)
  return first?.versions.find((v) => v.isActive && v.versionId === first.activeVersionId)
}

export function useCurrentTail(runtime: SegmentReviewRuntime, task: JmTask | null) {
  const running = useRef(false)
  const epoch = useRef(0)
  const active = currentVersion(runtime)
  useLayoutEffect(
    () => () => {
      epoch.current++
    },
    [task?.id, task?.version, active?.versionId, runtime.canWrite],
  )
  if (!runtime.canWrite || task?.kind !== 'narration' || !active || runtime.data?.taskId !== task.id)
    return null

  const busy = [runtime.action, runtime.busy, runtime.upload].some(Boolean)
  return async () => {
    if (running.current || busy) return
    const started = epoch.current
    const current = () => started === epoch.current
    const { workspaceId, projectId, setAction, setNotice, onChanged } = runtime
    running.current = true
    setAction('tail')
    setNotice(null)
    try {
      const bound = await completeFirstSegmentUpload(workspaceId, projectId, task.id, {
        expectedVersion: task.version,
        segmentVersionId: active.versionId,
        sha256: active.sha256,
      })
      if (!current()) return
      if (bound.task.id !== task.id) throw new Error('绑定任务不一致，请刷新后重试')
      const result = await extractNarrationTailFrame(workspaceId, projectId, task.id, bound.task.version)
      if (!current()) return
      if (!matchesTail(result, task.id, active.sha256)) throw new Error('尾帧来源不一致，请刷新后重试')
      setNotice({
        tone: 'ok',
        text:
          '已绑定首段 v' + active.versionNumber + (result.cache_hit ? '，已复用尾帧' : '，已提取 PNG 尾帧'),
      })
      await onChanged()
    } catch (error) {
      if (!current()) return
      setNotice({ tone: 'error', text: errorMessageOf(error) })
      await onChanged()
    } finally {
      running.current = false
      setAction(null)
    }
  }
}

function matchesTail(
  result: Awaited<ReturnType<typeof extractNarrationTailFrame>>,
  taskId: string,
  sha256: string,
) {
  return result.task.id === taskId && result.tail_frame.cache?.source_sha256 === sha256
}
