import { roundHalfEven, splitScript, weightedCount, type PlannedSegment } from './balanced-segments.ts'
import { JmError } from './errors.ts'
import { JM_DURATION_SOURCES, type JmDurationSource, type JmTiming } from './types.ts'

export type PlanScriptInput = {
  benchmarkSeconds?: number | undefined
  script: string
  speed: number
  durationSource: JmDurationSource
  expectedSeconds: number | null
}

export type ScriptPlan = {
  segments: PlannedSegment[]
  timing: JmTiming
}

function planFailure(message: string): never {
  throw new JmError('JM_PLAN_FAILED', message)
}

function validDurationSource(value: unknown): value is JmDurationSource {
  return typeof value === 'string' && (JM_DURATION_SOURCES as readonly string[]).includes(value)
}

type TotalSelection = {
  label: string
  requested: number | undefined
}

function initialTotal(input: PlanScriptInput): TotalSelection {
  if (!validDurationSource(input.durationSource)) planFailure('时长来源无效')
  const expected = input.expectedSeconds
  if (expected !== null && expected !== undefined && expected !== ('' as unknown) && expected !== 0) {
    return { label: '按指定总时长', requested: Number(expected) }
  }
  if (input.durationSource !== 'text' && input.benchmarkSeconds !== undefined) {
    return { label: '按对标视频时长', requested: input.benchmarkSeconds }
  }
  if (input.durationSource === 'benchmark') {
    planFailure('请先上传对标视频，或选择按文案语速估算')
  }
  return { label: '按文案与正常语速估算', requested: undefined }
}

function clampTotal(
  requested: number | undefined,
  natural: number,
  label: string,
): { total: number | undefined; label: string } {
  if (requested === undefined) return { total: undefined, label }
  if (!Number.isFinite(requested) || requested <= 0 || requested > 6000) {
    planFailure('预计总时长须大于0且不超过6000秒')
  }
  const clamped = Math.max(natural / 1.12, Math.min(requested, natural / 0.88))
  const adjusted = Math.abs(clamped - requested) > 0.5
  return { total: clamped, label: adjusted ? `${label}，已按自然语速调整` : label }
}

function microAdjust(
  total: number | undefined,
  natural: number,
  words: number,
  speed: number,
  label: string,
): { total: number | undefined; label: string } {
  const planned = total ?? natural
  const candidate = Math.floor(planned / 30) * 30
  const gap = planned - candidate
  const nearBoundary = candidate >= 30 && gap > 0 && gap <= Math.min(2, planned * 0.03)
  const naturalRate = candidate > 0 ? words / candidate : Number.POSITIVE_INFINITY
  const rateFits = naturalRate >= 0.88 * speed && naturalRate <= 1.12 * speed
  if (!nearBoundary || !rateFits) return { total, label }
  return { total: candidate, label: label.includes('调整') ? label : `${label}，已按自然语速微调` }
}

export function planScript(input: PlanScriptInput): ScriptPlan {
  const selection = initialTotal(input)
  const speed = Number(input.speed)
  if (!Number.isFinite(speed) || speed < 2 || speed > 9) planFailure('语速须为2—9字/秒')
  const words = weightedCount(input.script)
  const natural = words / speed
  const clamped = clampTotal(selection.requested, natural, selection.label)
  const adjusted = microAdjust(clamped.total, natural, words, speed, clamped.label)
  const segments = splitScript({
    text: input.script,
    seconds: 30,
    speed,
    totalSeconds: adjusted.total ?? null,
  })
  const suffix = segments.some((segment) => segment.ending_compaction) ? '，末句已合并，语速小幅优化' : ''
  const totalSeconds = segments.reduce((sum, segment) => sum + segment.duration, 0)
  return {
    segments,
    timing: {
      source: `${adjusted.label}${suffix}，完整句子优先`,
      total_seconds: totalSeconds,
      segments: segments.length,
      speech_rate: roundHalfEven(words / totalSeconds, 2),
    },
  }
}
