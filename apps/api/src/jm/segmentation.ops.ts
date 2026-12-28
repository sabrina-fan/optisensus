import { JmError } from './errors.ts'
import { applyManualSegments, preserveManualSegments, type ManualSegmentInput } from './manual-segments.ts'
import { planScript } from './script-planning.ts'
import type { JmDurationSource, JmSegment, JmTiming } from './types.ts'

export const JM_LOCKED_MESSAGE = '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留'
export const JM_CALIBRATE_LOCKED_MESSAGE = '已有生成记录，不能重新规划语速'
const EMPTY_SCRIPT_MESSAGE = '请先输入或提取口播文案'
const CLEAR_WITH_SEGMENTS_MESSAGE = '当前已有分段，不能通过清空整篇文案覆盖；原内容已保留'

export type PlannedTaskOutput = {
  segments: JmSegment[]
  timing: JmTiming
}

export type PlanTaskInput = {
  benchmarkSeconds?: number | undefined
  script: string
  speed: number
  durationSource: JmDurationSource
  expectedSeconds: number | null
  previous: readonly JmSegment[]
}

function asTaskSegments(segments: readonly object[]): JmSegment[] {
  return segments.map((segment) => ({ ...segment }) as unknown as JmSegment)
}

export function planTaskSegments(input: PlanTaskInput): PlannedTaskOutput {
  if (input.script.trim().length === 0) {
    throw new JmError(
      'JM_PLAN_FAILED',
      input.previous.length > 0 ? CLEAR_WITH_SEGMENTS_MESSAGE : EMPTY_SCRIPT_MESSAGE,
    )
  }
  const base = planScript({
    benchmarkSeconds: input.benchmarkSeconds,
    script: input.script,
    speed: input.speed,
    durationSource: input.durationSource,
    expectedSeconds: input.expectedSeconds,
  })
  const preserved = preserveManualSegments({
    script: input.script,
    previous: input.previous,
    base,
    speed: input.speed,
  })
  return {
    segments: asTaskSegments(preserved.segments),
    timing: preserved.timing,
  }
}

export type ExtendedUpdateInput = {
  script: string
  speed: number
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  segments?: readonly ManualSegmentInput[]
}

export type ExtendedUpdateOutput = {
  script: string
  segments: JmSegment[]
  durationSource: JmDurationSource
  expectedSeconds: number | null
  timing: JmTiming | null
}

type TaskTimingState = {
  benchmarkSeconds?: number | undefined
  script: string
  speed: number
  durationSource: JmDurationSource
  expectedSeconds: number | null
  segments: readonly JmSegment[]
  timing: JmTiming | null
}

function manualUpdateOutcome(
  task: TaskTimingState,
  input: ExtendedUpdateInput,
): { script: string; segments: JmSegment[]; timing: JmTiming | null; changed: boolean } | null {
  if (input.segments === undefined) return null
  const result = applyManualSegments({
    oldSegments: task.segments,
    oldScript: task.script,
    nextScript: input.script,
    changedScript: input.script !== task.script,
    provided: input.segments,
  })
  if (!result.changed) return null
  return { script: result.script, segments: result.segments, timing: result.timing, changed: true }
}

function timingFieldsOf(
  task: TaskTimingState,
  input: ExtendedUpdateInput,
): { durationSource: JmDurationSource; expectedSeconds: number | null } {
  const durationSource = input.durationSource ?? task.durationSource
  const expectedSeconds = input.expectedSeconds !== undefined ? input.expectedSeconds : task.expectedSeconds
  return { durationSource, expectedSeconds }
}

function timingChanged(
  task: TaskTimingState,
  input: ExtendedUpdateInput,
  timing: { durationSource: JmDurationSource; expectedSeconds: number | null },
): boolean {
  return (
    input.speed !== task.speed ||
    timing.durationSource !== task.durationSource ||
    timing.expectedSeconds !== task.expectedSeconds
  )
}

function shouldReplan(
  task: TaskTimingState,
  input: ExtendedUpdateInput,
  timing: { durationSource: JmDurationSource; expectedSeconds: number | null },
  hasManual: boolean,
): boolean {
  if (hasManual) return false
  if (input.script !== task.script) return true
  if (timingChanged(task, input, timing)) return true
  return task.segments.length === 0
}

function replannedUpdate(
  task: TaskTimingState,
  input: ExtendedUpdateInput,
  timing: { durationSource: JmDurationSource; expectedSeconds: number | null },
): ExtendedUpdateOutput {
  const { durationSource, expectedSeconds } = timing
  if (input.script.trim().length === 0) {
    if (task.segments.length > 0) {
      throw new JmError('JM_PLAN_FAILED', CLEAR_WITH_SEGMENTS_MESSAGE)
    }
    return { script: input.script, segments: [], durationSource, expectedSeconds, timing: null }
  }
  const planned = planTaskSegments({
    script: input.script,
    speed: input.speed,
    durationSource,
    expectedSeconds,
    benchmarkSeconds: task.benchmarkSeconds,
    previous: task.segments,
  })
  return {
    script: input.script,
    segments: planned.segments,
    durationSource,
    expectedSeconds,
    timing: planned.timing,
  }
}

export function prepareExtendedUpdate(
  task: TaskTimingState,
  input: ExtendedUpdateInput,
): ExtendedUpdateOutput {
  const timing = timingFieldsOf(task, input)
  const manual = manualUpdateOutcome(task, input)
  if (manual !== null) {
    return {
      script: manual.script,
      segments: manual.segments,
      ...timing,
      timing: manual.timing,
    }
  }
  if (shouldReplan(task, input, timing, false)) return replannedUpdate(task, input, timing)
  return {
    script: input.script,
    segments: task.segments.map((segment) => ({ ...segment })),
    ...timing,
    timing: task.timing,
  }
}

export function manualSegmentsUpdate(
  task: TaskTimingState,
  provided: readonly ManualSegmentInput[],
): { changed: boolean; script: string; segments: JmSegment[]; timing: JmTiming } {
  const result = applyManualSegments({
    oldSegments: task.segments,
    oldScript: task.script,
    nextScript: task.script,
    changedScript: false,
    provided,
  })
  return {
    changed: result.changed,
    script: result.script,
    segments: result.segments,
    timing: result.timing,
  }
}

export function replanStoredTask(task: TaskTimingState): PlannedTaskOutput {
  return planTaskSegments({
    script: task.script,
    speed: task.speed,
    durationSource: task.durationSource,
    expectedSeconds: task.expectedSeconds,
    benchmarkSeconds: task.benchmarkSeconds,
    previous: task.segments,
  })
}
