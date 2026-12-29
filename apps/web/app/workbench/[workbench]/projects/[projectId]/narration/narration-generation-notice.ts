import { generationStatusLabel, remakeCostText } from '../../../../../../lib/jm-generation-format.ts'
import type {
  JmGenerationAttempt,
  JmGenerationAttemptStatus,
  JmGenerationMode,
  JmRemakePreview,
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

export function stopNotice(stopReason: string | null, activeJimeng = false): NarrationGenerationNotice {
  if (activeJimeng) return { tone: 'ok', text: '已停止后续提交，已提交的即梦任务不可取消，请继续查询原单。' }
  return {
    tone: 'ok',
    text: stopReason ? `已停止生成（${stopReason}），后续段不会再派发` : '已停止生成，后续段不会再派发',
  }
}

export function remakePreviewNotice(preview: JmRemakePreview, cny = false): NarrationGenerationNotice {
  if (!preview.eligible) {
    const detail =
      preview.blockers.length > 0
        ? preview.blockers.map((blocker) => blocker.message).join('；')
        : '存在阻止项'
    return { tone: 'error', text: `第${preview.segmentIndex}段重做暂不可执行：${detail}` }
  }
  const current =
    preview.currentVersion === null ? '当前无成片' : `当前 v${preview.currentVersion.versionNumber}`
  return {
    tone: 'ok',
    text: `第${preview.segmentIndex}段重做预览：${current} → 新版本 v${preview.nextVersionNumber}，${remakeCostText(preview.cost, cny)}；确认后才会提交扣费，其他分段保持不变`,
  }
}

export function remakeSuccessNotice(attempt: JmGenerationAttempt): NarrationGenerationNotice {
  if (attempt.status === 'succeeded') {
    return {
      tone: 'ok',
      text: `第${attempt.segmentIndex}段重做完成，已创建成片版本 v${attempt.versionNumber ?? '?'}；旧版本保留，其他分段未改动，历史成片不会标为当前，请重新合成`,
    }
  }
  if (attempt.status === 'submitting' || attempt.status === 'pending' || attempt.status === 'running') {
    return {
      tone: 'ok',
      text: `第${attempt.segmentIndex}段重做已提交，供应商任务号与调用记录已保存，请稍后查单`,
    }
  }
  return attemptNotice(attempt, false, 'replace')
}

export function remakeFailureNotice(
  segmentIndex: number,
  info: { code: string | null; message: string },
): NarrationGenerationNotice {
  if (info.code === 'JM_REMAKE_PREVIEW_STALE') {
    return {
      tone: 'error',
      text: `第${segmentIndex}段重做预览已失效，请重新预览后再确认；旧版本与历史成片已保留`,
    }
  }
  const code = info.code === null ? '' : `${info.code}：`
  return {
    tone: 'error',
    text: `第${segmentIndex}段重做失败：${code}${info.message}；旧版本与历史成片已保留，不会覆盖当前成片或把历史片标为当前版本`,
  }
}

export function downloadNotice(segmentIndex: number, fileName: string): NarrationGenerationNotice {
  return { tone: 'ok', text: `已开始下载第${segmentIndex}段当前成片（${fileName}）` }
}

export function downloadFailureNotice(segmentIndex: number, message: string): NarrationGenerationNotice {
  return { tone: 'error', text: `第${segmentIndex}段成片下载失败：${message}` }
}
