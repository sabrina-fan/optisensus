import type { Dispatch, SetStateAction } from 'react'
import {
  jimengIssue,
  applyVideoSubmitResult,
  type VideoFailureInfo,
} from '../../../../../../lib/video-generation-tasks.ts'
import type {
  VideoGenerationResult,
  VideoNotice,
  VideoSubmitResult,
  VideoTaskRecord,
} from '../../../../../../lib/video-generation-types.ts'

type SubmissionOutcomeDeps = {
  replaceTask: (taskId: string, update: (task: VideoTaskRecord) => VideoTaskRecord, token?: number) => boolean
  setNotice: Dispatch<SetStateAction<VideoNotice | null>>
  reloadAssets: () => Promise<void>
}

export function nowIso(): string {
  return new Date().toISOString()
}

function submitResultNotice(result: VideoSubmitResult): VideoNotice {
  const issue = jimengIssue(result.invocation)
  if (issue) return { tone: 'error', text: issue.message }
  if (result.invocation.status === 'succeeded') {
    return {
      tone: 'ok',
      text: result.replayed ? '回执重放，视频已归档且未重复扣费。' : '视频生成完成，已归档为版本化视频资产。',
    }
  }
  if (result.invocation.status === 'failed') {
    return { tone: 'error', text: '视频生成失败，任务已保留错误与用量记录。' }
  }
  if (result.invocation.status === 'cancelled') {
    return { tone: 'error', text: '视频生成任务已取消。' }
  }
  return {
    tone: 'ok',
    text: `视频生成任务已受理（${result.invocation.invocationId}），可查询进度。`,
  }
}

export function submitErrorNotice(failure: VideoFailureInfo): VideoNotice {
  const uncertain = failure.status === 0 || (failure.status !== undefined && failure.status >= 500)
  return {
    tone: 'error',
    text: uncertain
      ? `提交回执未确认：${failure.message}。任务已保留同一幂等键，可恢复提交，不会重复扣费。`
      : `视频生成提交失败：${failure.message}`,
  }
}

export function collectResultNotice(status: string): VideoNotice | null {
  if (status === 'succeeded') {
    return { tone: 'ok', text: '查单成功，视频已归档为版本化视频资产。' }
  }
  if (status === 'failed') {
    return { tone: 'error', text: '查单返回：视频生成失败，可查看错误并重新生成。' }
  }
  if (status === 'cancelled') {
    return { tone: 'error', text: '查单返回：视频生成任务已取消。' }
  }
  return null
}

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled'])

function receiptTimeOrder(current: string, next: string): number | null {
  const currentTime = Date.parse(current)
  const nextTime = Date.parse(next)
  if (!Number.isFinite(currentTime) || !Number.isFinite(nextTime)) return null
  return Math.sign(nextTime - currentTime)
}

// 同一任务可能同时从任务面板与账单原单更新，旧回执不得把已完成结果退回生成中。
export function receiptWouldRegress(task: VideoTaskRecord, result: VideoGenerationResult): boolean {
  if (!task.invocation) return false
  const order = receiptTimeOrder(task.invocation.updatedAt, result.invocation.updatedAt)
  if (order === -1) return true
  if (order === 1) return false
  return TERMINAL_STATUSES.has(task.status) && !TERMINAL_STATUSES.has(result.invocation.status)
}

export function applySubmissionOutcome(
  deps: SubmissionOutcomeDeps,
  taskId: string,
  result: VideoSubmitResult,
  token?: number,
): boolean {
  if (!deps.replaceTask(taskId, (task) => applyVideoSubmitResult(task, result, nowIso()), token)) return false
  deps.setNotice(submitResultNotice(result))
  if (result.invocation.status === 'succeeded') void deps.reloadAssets()
  return true
}
