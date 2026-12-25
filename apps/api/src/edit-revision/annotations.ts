import { isIdentifier } from '../access-policy.ts'
import {
  MAX_ATTACHMENT_BYTES,
  MAX_FRAME_ATTACHMENTS,
  frameAttachmentLabel,
  frameAttachmentMarker,
  parseSeconds,
} from '../frame-attachments.ts'
import { MAX_ATTACHMENT_PIXELS } from '../frame-image-info.ts'
import { EditRevisionError } from './errors.ts'
import type {
  AnnotationAttachmentInput,
  ConflictResolution,
  EditAnnotationAttachment,
  EditAnnotationRecord,
} from './types.ts'

const FRAME_MARKER_GLOBAL =
  /\[cy-frame seq=[1-9]\d* seconds=(?:0|[1-9]\d{0,4})\.\d{3} version=[A-Za-z0-9._:-]{1,128}\]/gu

function normalizedSeconds(text: string): string {
  const parsed = parseSeconds(text)
  if (!parsed || parsed.fixed3 === '') {
    throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '批注附件时间码超出 0～10800 秒范围')
  }
  return parsed.fixed3
}

function assertValidAttachmentSize(byteSize: number): void {
  if (!Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > MAX_ATTACHMENT_BYTES) {
    throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '批注附件大小超出允许范围')
  }
}

const MAX_ATTACHMENT_DIMENSION = 65_535

function assertValidAttachmentDimensions(width: number, height: number): void {
  const inRange = (value: number) =>
    Number.isSafeInteger(value) && value >= 1 && value <= MAX_ATTACHMENT_DIMENSION
  if (!inRange(width) || !inRange(height) || width * height > MAX_ATTACHMENT_PIXELS) {
    throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '批注附件尺寸无效或超出像素上限')
  }
}

function validateAttachmentInput(input: AnnotationAttachmentInput, seenIds: Set<string>): void {
  if (!isIdentifier(input.id) || seenIds.has(input.id)) {
    throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '批注附件编号无效或重复')
  }
  seenIds.add(input.id)
  if (!isIdentifier(input.versionId)) {
    throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '批注附件版本标识无效')
  }
  assertValidAttachmentSize(input.byteSize)
  assertValidAttachmentDimensions(input.width, input.height)
}

export function prepareAnnotationAttachments(
  inputs: readonly AnnotationAttachmentInput[],
  currentTargetVersionId: string,
): EditAnnotationAttachment[] {
  if (inputs.length > MAX_FRAME_ATTACHMENTS) {
    throw new EditRevisionError('EDIT_REVISION_ATTACHMENT_LIMIT', '每条批注最多绑定 3 张附件')
  }
  const seenIds = new Set<string>()
  return inputs.map((input, index) => {
    validateAttachmentInput(input, seenIds)
    const sequence = index + 1
    const savedSeconds = normalizedSeconds(input.seconds)
    const comparisonVersion = input.sourceVersionId ?? input.versionId
    const isHistorical = comparisonVersion !== currentTargetVersionId
    return {
      id: input.id,
      kind: input.kind,
      ...(input.frameJobId === undefined ? {} : { frameJobId: input.frameJobId }),
      ...(input.assetId === undefined ? {} : { assetId: input.assetId }),
      sequence,
      seconds: input.seconds,
      savedSeconds,
      versionId: input.versionId,
      ...(input.sourceVersionId === undefined ? {} : { sourceVersionId: input.sourceVersionId }),
      fileName: input.fileName,
      marker: frameAttachmentMarker(sequence, savedSeconds, input.versionId),
      label: frameAttachmentLabel(savedSeconds, input.fileName),
      contentType: input.contentType,
      byteSize: input.byteSize,
      width: input.width,
      height: input.height,
      ...(input.sha256 === undefined ? {} : { sha256: input.sha256 }),
      ...(input.pts === undefined ? {} : { pts: input.pts }),
      isHistorical,
    }
  })
}

export function appendMissingMarkers(body: string, attachments: readonly EditAnnotationAttachment[]): string {
  const missing = attachments.filter((item) => !body.includes(item.marker)).map((item) => item.marker)
  if (missing.length === 0) return body.trim()
  const trimmed = body.trim()
  return trimmed.length === 0 ? missing.join(' ') : `${trimmed} ${missing.join(' ')}`
}

export type VersionConflictInput = {
  targetRevision: number
  targetFlowVersion: number
  currentRevision: number
  currentFlowVersion: number
  hasHistoricalAttachment: boolean
  conflictResolution?: ConflictResolution | null
}

export type ResolvedAnnotationTarget = {
  targetRevision: number
  targetFlowVersion: number
  historicalOnly: boolean
  conflictResolution: ConflictResolution | null
}

export function checkAnnotationVersionConflict(input: VersionConflictInput): ResolvedAnnotationTarget {
  const mismatched =
    input.targetRevision !== input.currentRevision || input.targetFlowVersion !== input.currentFlowVersion
  if (!mismatched) {
    return {
      targetRevision: input.currentRevision,
      targetFlowVersion: input.currentFlowVersion,
      historicalOnly: input.hasHistoricalAttachment,
      conflictResolution: null,
    }
  }
  const choice = input.conflictResolution ?? null
  if (choice === null) {
    throw new EditRevisionError(
      'EDIT_REVISION_VERSION_CONFLICT',
      `目标修订 R${input.targetRevision}（流程 v${input.targetFlowVersion}）与当前修订 R${input.currentRevision}（流程 v${input.currentFlowVersion}）冲突，请先选择版本后再绑定。`,
    )
  }
  if (choice === 'switch_to_current') {
    return {
      targetRevision: input.currentRevision,
      targetFlowVersion: input.currentFlowVersion,
      historicalOnly: true,
      conflictResolution: 'switch_to_current',
    }
  }
  return {
    targetRevision: input.targetRevision,
    targetFlowVersion: input.targetFlowVersion,
    historicalOnly: true,
    conflictResolution: 'keep_historical',
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

function stripMarkerAndRenumber(
  body: string,
  removedMarker: string,
  renumbered: readonly { oldMarker: string; newMarker: string }[],
): string {
  let next = body.replace(new RegExp(`\\s*${escapeRegExp(removedMarker)}`, 'gu'), '')
  const placeholders = renumbered.map((item, idx) => ({
    token: `__CY_FRAME_PLACEHOLDER_${idx}__`,
    oldMarker: item.oldMarker,
    newMarker: item.newMarker,
  }))
  for (const item of placeholders) {
    next = next.replaceAll(item.oldMarker, item.token)
  }
  for (const item of placeholders) {
    next = next.replaceAll(item.token, item.newMarker)
  }
  const validMarkers = new Set(renumbered.map((item) => item.newMarker))
  next = next.replace(FRAME_MARKER_GLOBAL, (matched) => (validMarkers.has(matched) ? matched : ''))
  return next.replace(/\s{2,}/gu, ' ').trim()
}

export function removeAttachmentFromAnnotation(
  annotation: EditAnnotationRecord,
  attachmentId: string,
): {
  body: string
  attachments: EditAnnotationAttachment[]
  historicalOnly: boolean
  removed: EditAnnotationAttachment
} {
  const removed = annotation.attachments.find((item) => item.id === attachmentId)
  if (!removed) {
    throw new EditRevisionError('EDIT_REVISION_ATTACHMENT_NOT_FOUND', '批注附件不存在')
  }
  const kept = annotation.attachments.filter((item) => item.id !== attachmentId)
  const renumberedPairs: { oldMarker: string; newMarker: string }[] = []
  const attachments = kept.map((item, index) => {
    const sequence = index + 1
    const newMarker = frameAttachmentMarker(sequence, item.savedSeconds, item.versionId)
    renumberedPairs.push({ oldMarker: item.marker, newMarker })
    return {
      ...item,
      sequence,
      marker: newMarker,
      label: frameAttachmentLabel(item.savedSeconds, item.fileName),
    }
  })
  const body = stripMarkerAndRenumber(annotation.body, removed.marker, renumberedPairs)
  const historicalOnly =
    annotation.conflictResolution === 'keep_historical' ? true : attachments.some((item) => item.isHistorical)
  return { body, attachments, historicalOnly, removed }
}
