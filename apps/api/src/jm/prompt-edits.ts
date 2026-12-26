import type { ModelParameterFieldView } from '../mp-005-views.ts'
import { activeGenerationRecord } from './generation-types.ts'
import { JmError } from './errors.ts'
import {
  codePointLength,
  JM_MAX_PROMPT_CHARS,
  JM_PROMPT_TEXT_BUDGET,
  JM_SEGMENT_MAX_SECONDS,
  JM_SEGMENT_MIN_SECONDS,
  normalizePromptText,
  utf16Length,
  validatePromptBudget,
} from './prompt-budget.ts'
import { prepareAutomaticPrompts, promptOverride, type PromptTaskContext } from './prompt-rules.ts'
import type { JmPromptHistoryEntry, JmSegment } from './types.ts'

type PromptEditInput = { index: number; text: string }

export type PromptSegmentView = {
  index: number
  text: string
  duration: number
  speech_rate: number | null
  manual: boolean
  status: string
  prompt: string
  prompt_override: string | null
  auto_prompt: string
  is_custom: boolean
  utf16_length: number
  code_point_length: number
  remaining_utf16: number
  uses_first_segment_tail_frame: boolean
  editable: boolean
}

export type PromptChangeRecord = {
  segmentIndex: number
  previousOverride: string | null
  previousPrompt: string | null
  nextOverride: string | null
  reason: 'edit' | 'reset'
}

export type ApplyPromptEditsResult = {
  changed: boolean
  segments: JmSegment[]
  changes: PromptChangeRecord[]
}

export type ApiLimitModelInput = {
  profileKey: string
  displayName: string
  configVersion: number
  parameters: Record<string, ModelParameterFieldView>
}

export type ApiLimitComparison = {
  local: {
    min_duration_sec: number
    max_duration_sec: number
    integer_duration: true
    prompt_max_utf16: number
    provider_web_max_utf16: number
    tail_frame_format: 'png'
    tail_frame_min_width: number
    tail_frame_min_height: number
    aspect_ratio: '9:16'
    first_segment_resolution: '720p'
    following_segment_resolution: '480p'
  }
  simulator: {
    source: string
    min_duration_sec: number
    max_duration_sec: number
    integer_duration: true
    prompt_max_utf16: null
    supported_resolutions: string[]
    supported_aspect_ratios: string[]
    portrait_480p_pixels: [number, number]
    portrait_720p_pixels: [number, number]
  }
  selected_model: {
    profile_key: string
    display_name: string
    config_version: number
    prompt_max_length: number | null
    min_duration_sec: number | null
    max_duration_sec: number | null
  } | null
  live_api: {
    status: 'unverified'
    note: string
  }
  differences: string[]
}

const BUSY_STATUSES = new Set(['submitted', 'submitting', 'uncertain'])
const MAX_HISTORY_ENTRIES = 20

function textOf(segment: JmSegment): string {
  return typeof segment.text === 'string' ? segment.text : ''
}

function indexOf(segment: JmSegment, fallback: number): number {
  return typeof segment.index === 'number' && Number.isInteger(segment.index) ? segment.index : fallback
}

function countByText(segments: readonly JmSegment[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const segment of segments) {
    const key = textOf(segment)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

export function carryPromptOverrides(
  previous: readonly JmSegment[],
  next: readonly JmSegment[],
): JmSegment[] {
  if (previous.length === next.length) {
    return next.map((segment, i) => {
      const override = previous[i]?.prompt_override
      if (typeof override === 'string' && override.length > 0)
        return { ...segment, prompt_override: override }
      return { ...segment }
    })
  }
  const oldCounts = countByText(previous)
  const newCounts = countByText(next)
  const uniqueOverrides = new Map<string, string>()
  for (const segment of previous) {
    const text = textOf(segment)
    const override = segment.prompt_override
    if (
      typeof override === 'string' &&
      override.length > 0 &&
      oldCounts.get(text) === 1 &&
      newCounts.get(text) === 1
    ) {
      uniqueOverrides.set(text, override)
    }
  }
  return next.map((segment) => {
    const override = uniqueOverrides.get(textOf(segment))
    return override === undefined ? { ...segment } : { ...segment, prompt_override: override }
  })
}

export function refreshSegmentPrompts(task: PromptTaskContext): JmSegment[] {
  const automatic = prepareAutomaticPrompts(task)
  return task.segments.map((segment, i) => {
    const normalized: JmSegment = { ...segment, index: indexOf(segment, i + 1) }
    return { ...normalized, prompt: promptOverride(normalized) ?? automatic(normalized, i) }
  })
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function parseEditEntry(raw: unknown, maxIndex: number, seen: Set<number>): PromptEditInput {
  const record = recordOf(raw)
  if (!record) throw new JmError('INVALID_JM_INPUT', '提示词分段数据无效', 'invalid_jm_input')
  const { index, text } = record
  const validIndex = typeof index === 'number' && Number.isInteger(index) && index >= 1 && index <= maxIndex
  if (!validIndex || seen.has(index) || typeof text !== 'string') {
    throw new JmError('INVALID_JM_INPUT', '提示词编号或内容无效', 'invalid_jm_input')
  }
  seen.add(index)
  return { index, text }
}

function locateTargetPosition(
  segments: readonly JmSegment[],
  previous: readonly JmSegment[],
  edit: PromptEditInput,
  resized: boolean,
): number | null {
  if (!resized) {
    const at = segments.findIndex((segment, i) => indexOf(segment, i + 1) === edit.index)
    if (at < 0) throw new JmError('INVALID_JM_INPUT', '提示词编号或内容无效', 'invalid_jm_input')
    return at
  }
  const oldText = textOf(previous[edit.index - 1] as JmSegment)
  const oldMatches = previous.filter((segment) => textOf(segment) === oldText).length
  const nextMatches = segments.filter((segment) => textOf(segment) === oldText)
  if (oldMatches !== 1 || nextMatches.length !== 1) {
    if (edit.text.trim().length === 0) return null
    throw new JmError(
      'JM_SEGMENTS_INVALID',
      `重新分段后无法定位第${edit.index}段的提示词。请先保存提示词，或先恢复该段自动提示词再重新分段。`,
    )
  }
  return segments.findIndex((segment) => textOf(segment) === oldText)
}

export function promptBusy(task: PromptTaskContext, segment: JmSegment, position: number) {
  if (typeof segment.status === 'string' && BUSY_STATUSES.has(segment.status)) return true
  if (task.kind !== 'narration' || !task.generationState) return false
  return activeGenerationRecord(task.generationState)?.position === position
}

function resolveValidatedEdit(
  task: PromptTaskContext,
  position: number,
  segment: JmSegment,
  edit: PromptEditInput,
): { target: number | null; normalized: string; unchanged: boolean } {
  if (promptBusy(task, segment, position)) {
    throw new JmError('JM_SEGMENT_BUSY', `第${edit.index}段正在等待已提交结果，取回结果后可修改提示词重做`)
  }
  const normalized = normalizePromptText(edit.text)
  const current = typeof segment.prompt_override === 'string' ? segment.prompt_override : ''
  if (normalized === current) return { target: edit.index, normalized, unchanged: true }
  if (normalized.length > 0) validatePromptBudget(normalized)
  return { target: edit.index, normalized, unchanged: false }
}

function applyValidatedEdit(
  automatic: ReturnType<typeof prepareAutomaticPrompts>,
  nextSegments: JmSegment[],
  item: { position: number; normalized: string },
): PromptChangeRecord {
  const segment = nextSegments[item.position] as JmSegment
  const previousOverride = typeof segment.prompt_override === 'string' ? segment.prompt_override : null
  const previousPrompt = typeof segment.prompt === 'string' ? segment.prompt : null
  const nextOverride = item.normalized.length > 0 ? item.normalized : null
  if (nextOverride !== null) segment.prompt_override = nextOverride
  else delete segment.prompt_override
  segment.prompt = nextOverride ?? automatic(segment, item.position)
  return {
    segmentIndex: indexOf(segment, item.position + 1),
    previousOverride,
    previousPrompt,
    nextOverride,
    reason: nextOverride === null ? 'reset' : 'edit',
  }
}

// A combined save may resize or rewrite the script. Never silently drop a
// manual prompt or attach it to different speech without an explicit edit.
function checkUneditedOverrides(
  previous: readonly JmSegment[],
  next: readonly JmSegment[],
  edited: ReadonlySet<number>,
) {
  const resized = previous.length !== next.length
  const oldCounts = countByText(previous)
  const newCounts = countByText(next)
  for (const [i, segment] of previous.entries()) {
    if (!promptOverride(segment) || edited.has(i + 1)) continue
    const text = textOf(segment)
    const retained = resized
      ? oldCounts.get(text) === 1 && newCounts.get(text) === 1
      : textOf(next[i]!) === text
    if (!retained)
      throw new JmError(
        'JM_SEGMENTS_INVALID',
        `第${i + 1}段的台词分配已变化。请同时更新该段自定义提示词，或点“恢复自动提示词”后再保存。`,
      )
  }
}

function editableSegments(task: PromptTaskContext, previous: readonly JmSegment[]) {
  const nextSegments = task.segments.map((segment) => ({ ...segment }))
  if (previous.length !== task.segments.length && task.kind === 'narration') {
    // Manual rows can retain a positional override. A resized save may
    // inherit only overrides with a unique match on both sides.
    for (const segment of nextSegments) delete segment.prompt_override
    return carryPromptOverrides(previous, nextSegments)
  }
  return nextSegments
}

export function applyPromptEdits(
  task: PromptTaskContext,
  rawEdits: unknown,
  previousInput?: readonly JmSegment[],
): ApplyPromptEditsResult {
  const previous = previousInput ?? task.segments
  if (!Array.isArray(rawEdits) || rawEdits.length > previous.length) {
    throw new JmError('INVALID_JM_INPUT', '提示词分段数据无效', 'invalid_jm_input')
  }
  const seen = new Set<number>()
  const parsed = rawEdits.map((entry) => parseEditEntry(entry, previous.length, seen))
  const resized = previous.length !== task.segments.length
  const nextSegments = editableSegments(task, previous)
  const pending: { position: number; normalized: string }[] = []

  // Validate every edit before mutating any segment so out-of-range edits preserve all old values.
  for (const edit of parsed) {
    const position = locateTargetPosition(nextSegments, previous, edit, resized)
    if (position === null) continue
    const checked = resolveValidatedEdit(task, position, nextSegments[position] as JmSegment, edit)
    if (!checked.unchanged) pending.push({ position, normalized: checked.normalized })
  }
  if (previousInput && task.kind === 'narration') checkUneditedOverrides(previous, task.segments, seen)
  if (pending.length === 0) return { changed: false, segments: nextSegments, changes: [] }
  const automatic = prepareAutomaticPrompts(task)
  const changes = pending.map((item) => applyValidatedEdit(automatic, nextSegments, item))
  return { changed: true, segments: nextSegments, changes }
}

export function appendPromptHistory(
  existing: readonly JmPromptHistoryEntry[],
  changes: readonly PromptChangeRecord[],
  meta: { version: number; actorUserId: string; at: string },
): JmPromptHistoryEntry[] {
  const added: JmPromptHistoryEntry[] = changes.map((change) => ({
    version: meta.version,
    segmentIndex: change.segmentIndex,
    previousOverride: change.previousOverride,
    previousPrompt: change.previousPrompt,
    nextOverride: change.nextOverride,
    reason: change.reason,
    actorUserId: meta.actorUserId,
    at: meta.at,
  }))
  return [...added, ...existing].slice(0, MAX_HISTORY_ENTRIES)
}

export function buildPromptSegmentsView(task: PromptTaskContext): PromptSegmentView[] {
  const automatic = prepareAutomaticPrompts(task)
  return task.segments.map((segment, i) => {
    const index = indexOf(segment, i + 1)
    const normalized: JmSegment = { ...segment, index }
    const auto = automatic(normalized, i)
    const override = promptOverride(segment)
    const effective = override ?? auto
    const status = typeof segment.status === 'string' ? segment.status : 'draft'
    const count = utf16Length(effective)
    return {
      index,
      text: textOf(segment),
      duration: typeof segment.duration === 'number' ? segment.duration : JM_SEGMENT_MIN_SECONDS,
      speech_rate: typeof segment.speech_rate === 'number' ? segment.speech_rate : null,
      manual: segment.manual === true,
      status,
      prompt: effective,
      prompt_override: override,
      auto_prompt: auto,
      is_custom: override !== null,
      utf16_length: count,
      code_point_length: codePointLength(effective),
      remaining_utf16: JM_PROMPT_TEXT_BUDGET - count,
      uses_first_segment_tail_frame: task.kind !== 'tour' && i > 0,
      editable: !promptBusy(task, segment, i),
    }
  })
}

function modelLimitsOf(model: ApiLimitModelInput | undefined): ApiLimitComparison['selected_model'] {
  if (!model) return null
  const promptField = model.parameters.prompt
  const durationField = model.parameters.durationSec ?? model.parameters.duration
  return {
    profile_key: model.profileKey,
    display_name: model.displayName,
    config_version: model.configVersion,
    prompt_max_length: typeof promptField?.maxLength === 'number' ? promptField.maxLength : null,
    min_duration_sec: typeof durationField?.min === 'number' ? durationField.min : null,
    max_duration_sec: typeof durationField?.max === 'number' ? durationField.max : null,
  }
}

function modelLimitDifferences(selected: ApiLimitComparison['selected_model']): string[] {
  if (selected === null) return []
  const diffs: string[] = []
  if (selected.prompt_max_length !== null && selected.prompt_max_length !== JM_PROMPT_TEXT_BUDGET) {
    diffs.push(
      `当前所选模型 ${selected.profile_key} 配置提示上限 ${selected.prompt_max_length}，与本地 ${JM_PROMPT_TEXT_BUDGET} 不一致。`,
    )
  }
  const minDiff = selected.min_duration_sec !== null && selected.min_duration_sec !== JM_SEGMENT_MIN_SECONDS
  const maxDiff = selected.max_duration_sec !== null && selected.max_duration_sec !== JM_SEGMENT_MAX_SECONDS
  if (minDiff || maxDiff) {
    diffs.push(
      `当前所选模型 ${selected.profile_key} 配置时长范围 ${selected.min_duration_sec ?? '未设'}～${selected.max_duration_sec ?? '未设'} 秒，与本地 5～30 秒不同。`,
    )
  }
  return diffs
}

export function buildApiLimitComparison(model?: ApiLimitModelInput): ApiLimitComparison {
  const selected = modelLimitsOf(model)
  const differences = [
    '本地约束为 5～30 秒整秒；仓内 Seedance 模拟器允许 1～30 秒整秒。',
    '本地提示词安全上限为 14,500 个 UTF-16 单元（原版网页上限 15,000）；仓内模拟器仅校验非空，未设长度上限。',
    '仓内模拟器 480p 9:16 像素表为 496×864、720p 9:16 为 720×1280；本地尾帧提取要求首段至少 720×1280 同尺寸 PNG。',
    '真实火山引擎 Seedance API 尚未授权联调，其实际提示词上限、样片/普通时长下限、真人 asset:// 与无水印条件均待核验。',
    ...modelLimitDifferences(selected),
  ]
  return {
    local: {
      min_duration_sec: JM_SEGMENT_MIN_SECONDS,
      max_duration_sec: JM_SEGMENT_MAX_SECONDS,
      integer_duration: true,
      prompt_max_utf16: JM_PROMPT_TEXT_BUDGET,
      provider_web_max_utf16: JM_MAX_PROMPT_CHARS,
      tail_frame_format: 'png',
      tail_frame_min_width: 720,
      tail_frame_min_height: 1280,
      aspect_ratio: '9:16',
      first_segment_resolution: '720p',
      following_segment_resolution: '480p',
    },
    simulator: {
      source: 'apps/api/test/support/mp-005-simulator-seedance.mts',
      min_duration_sec: 1,
      max_duration_sec: 30,
      integer_duration: true,
      prompt_max_utf16: null,
      supported_resolutions: ['480p', '720p', '1080p'],
      supported_aspect_ratios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
      portrait_480p_pixels: [496, 864],
      portrait_720p_pixels: [720, 1280],
    },
    selected_model: selected,
    live_api: {
      status: 'unverified',
      note: '离线洁净室未连接真实火山引擎 Seedance API；需按 ENG-RIGHTS 获准后再核对实际接口限制。',
    },
    differences,
  }
}
