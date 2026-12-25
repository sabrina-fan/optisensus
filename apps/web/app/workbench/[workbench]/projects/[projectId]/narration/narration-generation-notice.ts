import { generationStatusLabel } from '../../../../../../lib/jm-generation-format.ts'
import type {
  JmGenerationAttempt,
  JmGenerationAttemptStatus,
  JmGenerationMode,
} from '../../../../../../lib/jm-generation-types.ts'

export type NarrationGenerationNotice = {
  tone: 'ok' | 'error'
  text: string
}

type NoticeBuilder = (attempt: JmGenerationAttempt, mode: JmGenerationMode) => NarrationGenerationNotice

const ERROR_STATUSES = new Set<JmGenerationAttemptStatus>([
  'failed',
  'uncertain',
  'cancelled',
  'stopped',
  'superseded',
])

function segmentLabel(attempt: JmGenerationAttempt): string {
  return `第${attempt.segmentIndex}段`
}

function modeLabel(mode: JmGenerationMode): string {
  return mode === 'replace' ? '替换' : '生成'
}

function reasonOf(attempt: JmGenerationAttempt): string {
  return attempt.errorMessage ?? attempt.errorCode ?? '未知错误'
}

function replayedNotice(attempt: JmGenerationAttempt, mode: JmGenerationMode): NarrationGenerationNotice {
  return {
    tone: ERROR_STATUSES.has(attempt.status) ? 'error' : 'ok',
    text: `已重放${segmentLabel(attempt)}${modeLabel(mode)}结果（${generationStatusLabel(attempt.status)}）`,
  }
}

function succeededNotice(attempt: JmGenerationAttempt, mode: JmGenerationMode): NarrationGenerationNotice {
  return {
    tone: 'ok',
    text: `${segmentLabel(attempt)}${modeLabel(mode)}完成，已创建成片版本 v${attempt.versionNumber ?? '?'}（${attempt.resolution}）`,
  }
}

function progressNotice(attempt: JmGenerationAttempt, mode: JmGenerationMode): NarrationGenerationNotice {
  return {
    tone: 'ok',
    text: `${segmentLabel(attempt)}${modeLabel(mode)}已提交，供应商任务号与调用记录已保存，请稍后查单`,
  }
}

function failedNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  return { tone: 'error', text: `${segmentLabel(attempt)}生成失败：${reasonOf(attempt)}` }
}

function uncertainNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  return {
    tone: 'error',
    text: `${segmentLabel(attempt)}结果待核对：${reasonOf(attempt)}，请使用原授权查单`,
  }
}

const ATTEMPT_NOTICES: Record<JmGenerationAttemptStatus, NoticeBuilder> = {
  succeeded: succeededNotice,
  submitting: progressNotice,
  pending: progressNotice,
  running: progressNotice,
  failed: (attempt) => failedNotice(attempt),
  uncertain: (attempt) => uncertainNotice(attempt),
  stopped: (attempt) => ({
    tone: 'error',
    text: `${segmentLabel(attempt)}生成已停止，后续段不会再派发`,
  }),
  cancelled: (attempt) => ({ tone: 'error', text: `${segmentLabel(attempt)}生成已取消` }),
  superseded: (attempt) => ({
    tone: 'error',
    text: `${segmentLabel(attempt)}旧生成结果已被新版本替代，未覆盖当前成片`,
  }),
}

export function attemptNotice(
  attempt: JmGenerationAttempt,
  replayed: boolean,
  mode: JmGenerationMode,
): NarrationGenerationNotice {
  if (replayed) return replayedNotice(attempt, mode)
  return ATTEMPT_NOTICES[attempt.status](attempt, mode)
}

function refreshProgressNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  return {
    tone: 'ok',
    text: `查单结果：${segmentLabel(attempt)}仍在生成（${generationStatusLabel(attempt.status)}），供应商任务号已保留`,
  }
}

function refreshUncertainNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  return {
    tone: 'error',
    text: `查单结果：${segmentLabel(attempt)}结果仍待核对（${reasonOf(attempt)}）`,
  }
}

const REFRESH_NOTICES: Partial<Record<JmGenerationAttemptStatus, NoticeBuilder>> = {
  succeeded: (attempt) => ({
    tone: 'ok',
    text: `查单成功：${segmentLabel(attempt)}生成完成，成片版本 v${attempt.versionNumber ?? '?'}（${attempt.resolution}）`,
  }),
  submitting: refreshProgressNotice,
  pending: refreshProgressNotice,
  running: refreshProgressNotice,
  uncertain: refreshUncertainNotice,
  superseded: (attempt) => ({
    tone: 'error',
    text: `查单结果：${segmentLabel(attempt)}旧生成结果已被新版本替代`,
  }),
}

function refreshFallbackNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  const detail = attempt.errorMessage ? `（${attempt.errorMessage}）` : ''
  return {
    tone: 'error',
    text: `查单结果：${segmentLabel(attempt)}${generationStatusLabel(attempt.status)}${detail}`,
  }
}

export function refreshNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  const builder = REFRESH_NOTICES[attempt.status]
  if (builder) return builder(attempt, 'generate')
  return refreshFallbackNotice(attempt)
}

export function failureNotice(status: number, message: string): NarrationGenerationNotice {
  return {
    tone: 'error',
    text: status === 0 ? `${message}（可重试并复用同一幂等键）` : message,
  }
}

export function stopNotice(stopReason: string | null): NarrationGenerationNotice {
  return {
    tone: 'ok',
    text: stopReason ? `已停止生成（${stopReason}），后续段不会再派发` : '已停止生成，后续段不会再派发',
  }
}
