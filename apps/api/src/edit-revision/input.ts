import type { ModelSelectionInput } from '../model-selection.js'
import { isIdentifier } from '../access-policy.ts'
import { EditRevisionError } from './errors.ts'
import { assertNoForbiddenShellInPrompt } from './shell-guard.ts'
import type { LayoutPreview, AnnotationAttachmentKind, ConflictResolution } from './types.ts'

type RecordValue = Record<string, unknown>

export type AttachmentRequestInput = {
  id: string
  kind: AnnotationAttachmentKind
  frameJobId?: string
  assetId?: string
  versionId?: string
  sourceVersionId?: string
  seconds?: string
  width?: number
  height?: number
}

export type CreateAnnotationBody = {
  body: string
  targetRevision: number
  targetFlowVersion: number
  conflictResolution: ConflictResolution | null
  attachments: AttachmentRequestInput[]
}

export type GeneratePatchBody = {
  includeCurrentFrames?: true
  visionMode?: 'original'
  layoutPreview?: LayoutPreview
  templateId: string
  templateVersion: number
  profileKey: string
  parameters: Record<string, unknown>
  prompt: string
  annotationIds: string[]
  expectedRevision: number
  expectedFlowVersion: number
  idempotencyKey: string
  replacementAsset: { assetId: string; versionId: string } | null
}

export type ApplyPatchBody = {
  expectedRevision: number
  expectedFlowVersion: number
  note: string | null
}

export type RejectPatchBody = { reason: string }

export type UndoRevisionBody = {
  expectedRevision: number
  expectedFlowVersion: number
  reason: string
}

function isObject(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(message = '请求参数不合法'): never {
  throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', message)
}

function checkKeys(record: RecordValue, allowed: readonly string[]): void {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) invalid(`请求包含未允许字段：${extra.join(',')}`)
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) invalid(`${label}无效`)
  return value
}

function requiredId(value: unknown, label: string): string {
  if (!isIdentifier(value)) invalid(`${label}无效`)
  return value
}

function optionalId(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) return undefined
  return requiredId(value, label)
}

function conflictValue(value: unknown): ConflictResolution | null {
  if (value === undefined || value === null) return null
  if (value === 'switch_to_current' || value === 'keep_historical') return value
  invalid('conflictResolution 无效')
}

function parseAttachmentKind(value: unknown): AnnotationAttachmentKind {
  if (value === 'frame_job' || value === 'player_capture' || value === 'static') return value
  invalid('批注附件类型无效')
}

function parseOptionalSeconds(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string' && value.length <= 20) return value
  invalid('批注附件时间码无效')
}

function parseOptionalDimension(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined
  return positiveInt(value, label)
}

function parseAttachmentDimensions(
  raw: RecordValue,
  kind: AnnotationAttachmentKind,
): { width?: number; height?: number } {
  const width = parseOptionalDimension(raw.width, 'attachment.width')
  const height = parseOptionalDimension(raw.height, 'attachment.height')
  if (kind !== 'frame_job' && (width === undefined || height === undefined)) {
    invalid('图片附件必须包含 width 与 height')
  }
  return {
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  }
}

function parseAttachmentItem(raw: unknown): AttachmentRequestInput {
  if (!isObject(raw)) invalid('批注附件格式无效')
  checkKeys(raw, [
    'id',
    'kind',
    'frameJobId',
    'assetId',
    'versionId',
    'sourceVersionId',
    'seconds',
    'width',
    'height',
  ])
  const kind = parseAttachmentKind(raw.kind)
  const frameJobId = optionalId(raw.frameJobId, 'frameJobId')
  const assetId = optionalId(raw.assetId, 'assetId')
  const versionId = optionalId(raw.versionId, 'versionId')
  const sourceVersionId = optionalId(raw.sourceVersionId, 'sourceVersionId')
  const seconds = parseOptionalSeconds(raw.seconds)
  return {
    id: requiredId(raw.id, 'attachment.id'),
    kind,
    ...(frameJobId === undefined ? {} : { frameJobId }),
    ...(assetId === undefined ? {} : { assetId }),
    ...(versionId === undefined ? {} : { versionId }),
    ...(sourceVersionId === undefined ? {} : { sourceVersionId }),
    ...(seconds === undefined ? {} : { seconds }),
    ...parseAttachmentDimensions(raw, kind),
  }
}

export function parseCreateAnnotationBody(body: unknown): CreateAnnotationBody {
  if (!isObject(body)) invalid()
  checkKeys(body, ['body', 'targetRevision', 'targetFlowVersion', 'conflictResolution', 'attachments'])
  if (typeof body.body !== 'string' || body.body.trim().length === 0 || body.body.length > 14_000) {
    invalid('批注内容须在 1～14000 个字符之间')
  }
  if (!Array.isArray(body.attachments)) invalid('attachments 必须为数组')
  if (body.attachments.length > 3) {
    throw new EditRevisionError('EDIT_REVISION_ATTACHMENT_LIMIT', '每条批注最多绑定 3 张附件')
  }
  return {
    body: body.body.trim(),
    targetRevision: positiveInt(body.targetRevision, 'targetRevision'),
    targetFlowVersion: positiveInt(body.targetFlowVersion, 'targetFlowVersion'),
    conflictResolution: conflictValue(body.conflictResolution),
    attachments: body.attachments.map(parseAttachmentItem),
  }
}

function parseReplacementAsset(value: unknown): { assetId: string; versionId: string } | null {
  if (value === undefined || value === null) return null
  if (!isObject(value)) invalid('replacementAsset 格式无效')
  checkKeys(value, ['assetId', 'versionId'])
  return {
    assetId: requiredId(value.assetId, 'replacementAsset.assetId'),
    versionId: requiredId(value.versionId, 'replacementAsset.versionId'),
  }
}

function parseAnnotationIds(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 20) invalid('annotationIds 格式无效')
  return [...new Set(value.map((item) => requiredId(item, 'annotationId')))]
}

function parseParameters(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  if (!isObject(value)) invalid('parameters 必须为对象')
  return value
}

export function patchInputVersion(body: unknown): 1 | 2 {
  if (!isObject(body) || body.inputVersion === undefined) return 1
  if (body.inputVersion !== 2) invalid('不支持的改片输入版本')
  return 2
}

function parseFrameChoice(
  { includeCurrentFrames, visionMode }: RecordValue,
  version: 1 | 2,
): Pick<GeneratePatchBody, 'includeCurrentFrames' | 'visionMode'> {
  if (includeCurrentFrames === undefined && visionMode === undefined) return {}
  if (version !== 2) invalid()
  if (visionMode === 'original' && includeCurrentFrames === undefined) return { visionMode }
  if (includeCurrentFrames === true && visionMode === undefined) return { includeCurrentFrames }
  return invalid()
}

export function parseGeneratePatchBody(body: unknown, selection?: ModelSelectionInput): GeneratePatchBody {
  if (!isObject(body)) invalid()
  checkKeys(body, [
    'templateId',
    'templateVersion',
    'inputVersion',
    'includeCurrentFrames',
    'visionMode',
    'layoutPreview',
    'profileKey',
    'parameters',
    'prompt',
    'annotationIds',
    'expectedRevision',
    'expectedFlowVersion',
    'idempotencyKey',
    'replacementAsset',
  ])
  const version = patchInputVersion(body)
  const limit = version === 2 ? 14_000 : 4000
  if (typeof body.prompt !== 'string' || body.prompt.trim().length === 0 || body.prompt.length > limit) {
    invalid(`改片说明须在 1～${limit} 个字符之间`)
  }
  const prompt = body.prompt.trimStart().replace(/(?<![\p{L}\p{N}_])sk-[A-Za-z0-9_-]{16,}/gu, '[已隐藏]')
  assertNoForbiddenShellInPrompt(prompt)
  const profileKey = requiredId(body.profileKey, 'profileKey')
  const defaults = selection?.profileKey === profileKey ? selection.defaultParameters : {}
  return {
    templateId: requiredId(body.templateId, 'templateId'),
    templateVersion: positiveInt(body.templateVersion, 'templateVersion'),
    profileKey,
    ...parseFrameChoice(body, version),
    ...(body.layoutPreview === undefined ? {} : { layoutPreview: parsePreview(body) }),
    parameters: { ...defaults, ...parseParameters(body.parameters) },
    prompt,
    annotationIds: parseAnnotationIds(body.annotationIds),
    expectedRevision: positiveInt(body.expectedRevision, 'expectedRevision'),
    expectedFlowVersion: positiveInt(body.expectedFlowVersion, 'expectedFlowVersion'),
    idempotencyKey: requiredId(body.idempotencyKey, 'idempotencyKey'),
    replacementAsset: parseReplacementAsset(body.replacementAsset),
  }
}

function requiredReason(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 500) {
    throw new EditRevisionError('EDIT_REVISION_REASON_REQUIRED', '驳回补丁或撤销修订必须填写原因')
  }
  return value.trim()
}

export function parseApplyPatchBody(body: unknown): ApplyPatchBody {
  if (!isObject(body)) invalid()
  checkKeys(body, ['expectedRevision', 'expectedFlowVersion', 'note'])
  const note =
    body.note === undefined || body.note === null
      ? null
      : typeof body.note === 'string' && body.note.length <= 500
        ? body.note.trim() || null
        : invalid('note 无效')
  return {
    expectedRevision: positiveInt(body.expectedRevision, 'expectedRevision'),
    expectedFlowVersion: positiveInt(body.expectedFlowVersion, 'expectedFlowVersion'),
    note,
  }
}

export function parseRejectPatchBody(body: unknown): RejectPatchBody {
  if (!isObject(body)) invalid()
  checkKeys(body, ['reason'])
  return { reason: requiredReason(body.reason) }
}

export function parseUndoRevisionBody(body: unknown): UndoRevisionBody {
  if (!isObject(body)) invalid()
  checkKeys(body, ['expectedRevision', 'expectedFlowVersion', 'reason'])
  return {
    expectedRevision: positiveInt(body.expectedRevision, 'expectedRevision'),
    expectedFlowVersion: positiveInt(body.expectedFlowVersion, 'expectedFlowVersion'),
    reason: requiredReason(body.reason),
  }
}

function parsePreview(body: RecordValue): LayoutPreview {
  const p = body.layoutPreview
  if (body.visionMode !== 'original' || !isObject(p)) invalid()
  checkKeys(p, ['slot', 'renderId', 'versionId', 'sha256'])
  if (typeof p.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(p.sha256)) invalid()
  return {
    slot: layoutSlot(p.slot),
    renderId: requiredId(p.renderId, 'renderId'),
    versionId: requiredId(p.versionId, 'versionId'),
    sha256: p.sha256,
  }
}

function layoutSlot(slot: unknown) {
  if (slot !== 'A' && slot !== 'B' && slot !== 'C') invalid()
  return slot
}
export function parseLayoutRequest(value: unknown) {
  if (!isObject(value)) invalid()
  checkKeys(value, ['expectedFlowVersion', 'slot', 'renderId', 'setFrame'])
  const setFrame = value.setFrame
  if (
    setFrame !== undefined &&
    (value.renderId !== undefined || (setFrame !== null && typeof setFrame !== 'number'))
  )
    invalid()
  return {
    setFrame,
    slot: layoutSlot(value.slot),
    version: positiveInt(value.expectedFlowVersion, 'expectedFlowVersion'),
    renderId: value.renderId === undefined ? undefined : requiredId(value.renderId, 'renderId'),
  }
}
