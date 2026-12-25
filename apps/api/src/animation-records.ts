import type { RenderManifest } from './render/engine-types.js'
import type {
  AnimationMode,
  AnimationRenderRecord,
  AnimationScope,
  AnimationSnapshotPayload,
  AnimationSnapshotRecord,
  AnimationVerification,
} from './animation/types.js'

type Row = Record<string, unknown>

function objectValue(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Row
  }
  throw new Error(`动画记录缺少 ${field}`)
}

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`动画记录缺少 ${field}`)
  return value
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('动画记录缺少时间')
}

function bytesValue(value: unknown): number {
  const parsed = typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error('动画记录字节数无效')
  return parsed
}

function modeValue(value: unknown): AnimationMode {
  if (value === 'preview' || value === 'final') return value
  throw new Error('动画渲染模式无效')
}

function scopeOf(row: Row): AnimationScope {
  const workbench = textValue(row, 'workbench')
  if (workbench !== 'cy') throw new Error('动画记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench,
    projectId: textValue(row, 'projectId'),
  }
}

export function animationSnapshotRecord(row: Row): AnimationSnapshotRecord {
  const snapshot = objectValue(row.snapshotJson, 'snapshotJson') as unknown as AnimationSnapshotPayload
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    snapshotDigest: textValue(row, 'snapshotDigest'),
    snapshot,
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
}

export function animationSnapshotRow(record: AnimationSnapshotRecord): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    snapshotDigest: record.snapshotDigest,
    snapshotJson: record.snapshot,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function animationRenderRecord(row: Row): AnimationRenderRecord {
  const result = objectValue(row.resultJson, 'resultJson')
  const manifest = objectValue(result.manifest, 'resultJson.manifest') as unknown as RenderManifest
  const verification = objectValue(
    result.verification,
    'resultJson.verification',
  ) as unknown as AnimationVerification
  const record: AnimationRenderRecord = {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    snapshotId: textValue(row, 'snapshotId'),
    snapshotDigest: textValue(row, 'snapshotDigest'),
    mode: modeValue(row.mode),
    recipeDigest: textValue(row, 'recipeDigest'),
    outputVersionId: textValue(row, 'outputVersionId'),
    outputSha256: textValue(row, 'outputSha256'),
    outputBytes: bytesValue(row.outputBytes),
    fileName: textValue(row, 'fileName'),
    manifest,
    verification,
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
  return record
}

export function animationRenderRow(record: AnimationRenderRecord): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    snapshotId: record.snapshotId,
    snapshotDigest: record.snapshotDigest,
    mode: record.mode,
    recipeDigest: record.recipeDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: BigInt(record.outputBytes),
    fileName: record.fileName,
    resultJson: { manifest: record.manifest, verification: record.verification },
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}
