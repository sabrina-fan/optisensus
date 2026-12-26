import { isIdentifier } from '../access-policy.ts'
import { findAnimationRecipe } from '../animation/recipes.ts'
import { EditRevisionError } from './errors.ts'
import { assertNoForbiddenShellInValue } from './shell-guard.ts'
import type {
  EditRevisionRecord,
  PatchModelTrace,
  RecipePatchDiffEntry,
  RecipePatchOperation,
  RecipePatchOutput,
  RevisionAssetSnapshot,
  RevisionRecipeSnapshot,
} from './types.ts'

export const RECIPE_PATCH_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'operations'],
  properties: {
    summary: { type: 'string', minLength: 1, maxLength: 300 },
    operations: {
      type: 'array',
      minItems: 1,
      maxItems: 5,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op'],
        properties: {
          op: { type: 'string', enum: ['set_title', 'set_timeline', 'replace_asset'] },
          value: { type: 'string', minLength: 1, maxLength: 120 },
          width: { type: 'integer', minimum: 2, maximum: 1920 },
          height: { type: 'integer', minimum: 2, maximum: 1920 },
          fps: { type: 'integer', minimum: 1, maximum: 30 },
          frames: { type: 'integer', minimum: 1, maximum: 60 },
          assetId: { type: 'string', minLength: 1, maxLength: 128 },
          versionId: { type: 'string', minLength: 1, maxLength: 128 },
        },
      },
    },
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidPatch(message: string): never {
  throw new EditRevisionError('EDIT_REVISION_PATCH_INVALID', message)
}

function parseExactKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) invalidPatch(`补丁包含未允许的字段：${extra.join(',')}`)
}

function parseSetTitle(record: Record<string, unknown>): RecipePatchOperation {
  parseExactKeys(record, ['op', 'value'])
  if (typeof record.value !== 'string') invalidPatch('set_title 缺少有效字符串 value')
  const trimmed = record.value.trim()
  if (trimmed.length === 0 || trimmed.length > 120) invalidPatch('标题长度须在 1～120 个字符之间')
  return { op: 'set_title', value: trimmed }
}

function optionalInt(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    invalidPatch(`set_timeline 字段 ${key} 必须是整数`)
  }
  return value
}

function parseSetTimeline(record: Record<string, unknown>): RecipePatchOperation {
  parseExactKeys(record, ['op', 'width', 'height', 'fps', 'frames'])
  const width = optionalInt(record, 'width')
  const height = optionalInt(record, 'height')
  const fps = optionalInt(record, 'fps')
  const frames = optionalInt(record, 'frames')
  if (width === undefined && height === undefined && fps === undefined && frames === undefined) {
    invalidPatch('set_timeline 至少需要指定一个时间线字段')
  }
  return {
    op: 'set_timeline',
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(fps === undefined ? {} : { fps }),
    ...(frames === undefined ? {} : { frames }),
  }
}

function parseReplaceAsset(record: Record<string, unknown>): RecipePatchOperation {
  parseExactKeys(record, ['op', 'assetId', 'versionId'])
  if (!isIdentifier(record.assetId) || !isIdentifier(record.versionId)) {
    invalidPatch('replace_asset 必须包含合法 assetId 与 versionId')
  }
  return { op: 'replace_asset', assetId: record.assetId, versionId: record.versionId }
}

function parseOperation(raw: unknown): RecipePatchOperation {
  if (!isRecord(raw) || typeof raw.op !== 'string') invalidPatch('补丁操作必须为对象且包含 op')
  if (raw.op === 'set_title') return parseSetTitle(raw)
  if (raw.op === 'set_timeline') return parseSetTimeline(raw)
  if (raw.op === 'replace_asset') return parseReplaceAsset(raw)
  throw new EditRevisionError('EDIT_REVISION_SHELL_FORBIDDEN', `已拒绝不支持的操作「${raw.op}」`)
}

function unwrapStructured(output: unknown): Record<string, unknown> {
  if (!isRecord(output)) invalidPatch('模型响应缺少结构化补丁对象')
  const candidate = isRecord(output.structured) ? output.structured : output
  return candidate
}

export function parseRecipePatchOutput(output: unknown): RecipePatchOutput {
  assertNoForbiddenShellInValue(output)
  const payload = unwrapStructured(output)
  parseExactKeys(payload, ['summary', 'operations'])
  if (
    typeof payload.summary !== 'string' ||
    payload.summary.trim().length === 0 ||
    payload.summary.length > 300
  ) {
    invalidPatch('补丁缺少有效摘要 summary')
  }
  if (
    !Array.isArray(payload.operations) ||
    payload.operations.length === 0 ||
    payload.operations.length > 5
  ) {
    invalidPatch('补丁 operations 须包含 1～5 项受控操作')
  }
  const operations = payload.operations.map(parseOperation)
  return { summary: payload.summary.trim(), operations }
}

export function assertSelectedAsset(
  operations: readonly RecipePatchOperation[],
  selected: PatchModelTrace['replacementAsset'],
) {
  for (const op of operations) {
    if (
      op.op === 'replace_asset' &&
      (op.assetId !== selected?.assetId || op.versionId !== selected.versionId)
    ) {
      throw new EditRevisionError('EDIT_REVISION_PATCH_INVALID', '补丁只能使用本次指定的替换素材版本')
    }
  }
}

export type PatchDraft = {
  title: string
  output: { width: number; height: number; fps: number; frames: number }
  asset: RevisionAssetSnapshot
}

type RecipeLimits = NonNullable<ReturnType<typeof findAnimationRecipe>>['limits']

function isValidTimelineSize(output: PatchDraft['output'], limits: RecipeLimits): boolean {
  const withinBounds =
    output.width >= limits.minDimension &&
    output.width <= limits.maxWidth &&
    output.height >= limits.minDimension &&
    output.height <= limits.maxHeight
  const evenAndPixels =
    output.width % 2 === 0 && output.height % 2 === 0 && output.width * output.height <= limits.maxPixels
  return withinBounds && evenAndPixels
}

function isValidTimelineClock(output: PatchDraft['output'], limits: RecipeLimits): boolean {
  const validFps = output.fps >= limits.minFps && output.fps <= limits.maxFps
  const validFrames = output.frames >= limits.minFrames && output.frames <= limits.maxFrames
  return validFps && validFrames && output.frames / output.fps <= limits.maxDurationSeconds + 1e-9
}

function checkTimelineLimits(output: PatchDraft['output']): void {
  const recipe = findAnimationRecipe('card-motion', 1)
  if (!recipe) invalidPatch('未找到受控动画配方')
  if (!isValidTimelineSize(output, recipe.limits) || !isValidTimelineClock(output, recipe.limits)) {
    invalidPatch('补丁时间线参数超出动画配方允许范围')
  }
}

function applyTimelineOp(
  output: PatchDraft['output'],
  op: Extract<RecipePatchOperation, { op: 'set_timeline' }>,
): void {
  if (op.width !== undefined) output.width = op.width
  if (op.height !== undefined) output.height = op.height
  if (op.fps !== undefined) output.fps = op.fps
  if (op.frames !== undefined) output.frames = op.frames
}

function applyReplaceAssetOp(
  op: Extract<RecipePatchOperation, { op: 'replace_asset' }>,
  resolvedAsset?: RevisionAssetSnapshot,
): RevisionAssetSnapshot {
  if (!resolvedAsset || resolvedAsset.assetId !== op.assetId || resolvedAsset.versionId !== op.versionId) {
    invalidPatch('替换素材尚未通过项目权限与版本校验')
  }
  return { ...resolvedAsset }
}

export function applyOperationsToDraft(
  base: RevisionRecipeSnapshot,
  operations: readonly RecipePatchOperation[],
  resolvedAsset?: RevisionAssetSnapshot,
): PatchDraft {
  let title = base.title
  const output = {
    width: base.timeline.width,
    height: base.timeline.height,
    fps: base.timeline.fps,
    frames: base.timeline.frames,
  }
  let asset: RevisionAssetSnapshot = { ...base.inputAsset }
  for (const op of operations) {
    if (op.op === 'set_title') title = op.value
    else if (op.op === 'set_timeline') applyTimelineOp(output, op)
    else asset = applyReplaceAssetOp(op, resolvedAsset)
  }
  checkTimelineLimits(output)
  return { title, output, asset }
}

const TIMELINE_LABELS: Readonly<Record<'width' | 'height' | 'fps' | 'frames', string>> = {
  width: '画幅宽度',
  height: '画幅高度',
  fps: '帧率',
  frames: '总帧数',
}

function timelineDiffs(before: PatchDraft['output'], after: PatchDraft['output']): RecipePatchDiffEntry[] {
  const fields: readonly ('width' | 'height' | 'fps' | 'frames')[] = ['width', 'height', 'fps', 'frames']
  const diffs: RecipePatchDiffEntry[] = []
  for (const field of fields) {
    if (before[field] !== after[field]) {
      diffs.push({
        field: `timeline.${field}`,
        label: TIMELINE_LABELS[field],
        before: String(before[field]),
        after: String(after[field]),
      })
    }
  }
  return diffs
}

export function computeRecipePatchDiff(
  base: RevisionRecipeSnapshot,
  operations: readonly RecipePatchOperation[],
  resolvedAsset?: RevisionAssetSnapshot,
): RecipePatchDiffEntry[] {
  const draft = applyOperationsToDraft(base, operations, resolvedAsset)
  const diffs: RecipePatchDiffEntry[] = []
  if (draft.title !== base.title) {
    diffs.push({ field: 'title', label: '标题', before: base.title, after: draft.title })
  }
  diffs.push(...timelineDiffs(base.timeline, draft.output))
  if (draft.asset.versionId !== base.inputAsset.versionId) {
    diffs.push({
      field: 'asset.versionId',
      label: '输入素材',
      before: `${base.inputAsset.fileName} (${base.inputAsset.versionId})`,
      after: `${draft.asset.fileName} (${draft.asset.versionId})`,
    })
  }
  return diffs
}

export function assertRevisionFresh(
  current: { revision: number; flowVersion: number },
  expected: { expectedRevision: number; expectedFlowVersion: number },
): void {
  if (
    current.revision !== expected.expectedRevision ||
    current.flowVersion !== expected.expectedFlowVersion
  ) {
    throw new EditRevisionError(
      'EDIT_REVISION_STALE',
      `当前修订已更新至 R${current.revision}（流程 v${current.flowVersion}），已拒绝过期修订操作。`,
    )
  }
}

export function assertCanUndo(
  revisions: readonly EditRevisionRecord[],
  expected: { expectedRevision: number; expectedFlowVersion: number },
  currentFlowVersion?: number,
): EditRevisionRecord {
  const latest = revisions.at(-1)
  if (!latest) throw new EditRevisionError('EDIT_REVISION_CANNOT_UNDO', '没有可撤销的修订记录')
  assertRevisionFresh(
    { revision: latest.revision, flowVersion: currentFlowVersion ?? latest.flowVersion },
    expected,
  )
  if (latest.revision <= 1 || latest.parentRevision === null) {
    throw new EditRevisionError('EDIT_REVISION_CANNOT_UNDO', '当前已是初始修订，无法继续撤销')
  }
  const parent = revisions.find((entry) => entry.revision === latest.parentRevision)
  if (!parent) {
    throw new EditRevisionError('EDIT_REVISION_CANNOT_UNDO', '找不到要恢复的上一修订记录')
  }
  return parent
}
