type RecordValue = Record<string, unknown>

const KEY_LIMIT = 128
const REASON_LIMIT = 500
const MAX_FRAME_INDICES = 8
const SLOTS = ['A', 'B', 'C'] as const

export type OriginalInput = {
  version: 1
  assetId: string
  versionId: string
  range?: { startSeconds: number; endSeconds: number }
}

export type CreateFlowBody = {
  original?: OriginalInput
  animationSnapshotId: string
  proposalId: string
}

export type ApprovalBody = {
  stage: 'screenshots' | 'sample'
  version: number
  decision: 'approve' | 'reject'
  slot: 'A' | 'B' | 'C' | null
  frameIndices: number[] | null
  reason: string | null
}

export type VersionBody = { version: number }

export type PauseBody = {
  version: number
  targetStage: 'screenshots' | 'sample' | 'final'
  slot: 'A' | 'B' | 'C' | null
  frameIndices: number[] | null
}

export type ResumeBody = { version: number; checkpointId: string | null }

export type RevokeBody = { version: number; reason: string }

export type ReviseBody = {
  version: number
  animationSnapshotId: string | null
  proposalId: string | null
}

function isObject(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function allowedKeys(record: RecordValue, keys: readonly string[]): boolean {
  return Object.keys(record).every((key) => keys.includes(key))
}

function idText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > KEY_LIMIT) return null
  return trimmed
}

function positiveInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return null
  return value
}

function optionalId(record: RecordValue, key: string): string | null | undefined {
  const value = record[key]
  if (value === undefined) return null
  return idText(value) ?? undefined
}

function slotValue(value: unknown): 'A' | 'B' | 'C' | null | undefined {
  if (value === undefined) return null
  if (typeof value === 'string' && (SLOTS as readonly string[]).includes(value)) {
    return value as 'A' | 'B' | 'C'
  }
  return undefined
}

function frameIndicesValue(value: unknown): number[] | null | undefined {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.length > MAX_FRAME_INDICES) return undefined
  const valid = value.every(
    (entry) => typeof entry === 'number' && Number.isSafeInteger(entry) && entry >= 0 && entry <= 100_000,
  )
  return valid ? [...(value as number[])] : undefined
}

function reasonValue(value: unknown): string | null | undefined {
  if (value === undefined) return null
  if (typeof value !== 'string' || value.length > REASON_LIMIT) return undefined
  return value
}

function originalOf(raw: unknown): OriginalInput | null {
  if (!isObject(raw) || !allowedKeys(raw, ['version', 'assetId', 'versionId', 'range']) || raw.version !== 1)
    return null
  const assetId = idText(raw.assetId)
  const versionId = idText(raw.versionId)
  if (!assetId || !versionId) return null
  const range = raw.range
  if (range === undefined) return { version: 1, assetId, versionId }
  const parsed = originalInterval(range)
  return parsed ? { version: 1, assetId, versionId, range: parsed } : null
}

function originalInterval(range: unknown) {
  if (!isObject(range) || !allowedKeys(range, ['startSeconds', 'endSeconds'])) return null
  const { startSeconds, endSeconds } = range
  if (typeof startSeconds !== 'number' || typeof endSeconds !== 'number') return null
  return { startSeconds, endSeconds }
}

export function parseCreateFlowBody(body: unknown): CreateFlowBody | null {
  if (!isObject(body) || !allowedKeys(body, ['animationSnapshotId', 'proposalId', 'original'])) return null
  const animationSnapshotId = idText(body.animationSnapshotId)
  const proposalId = idText(body.proposalId)
  if (!animationSnapshotId || !proposalId) return null
  if (body.original === undefined) return { animationSnapshotId, proposalId }
  const original = originalOf(body.original)
  return original ? { animationSnapshotId, proposalId, original } : null
}

function decisionValue(value: unknown): 'approve' | 'reject' | undefined {
  if (value === undefined) return 'approve'
  if (value === 'approve' || value === 'reject') return value
  return undefined
}

function approvalFieldsOf(
  body: RecordValue,
): Pick<ApprovalBody, 'version' | 'decision' | 'slot' | 'frameIndices' | 'reason'> | null {
  const version = positiveInteger(body.version)
  const decision = decisionValue(body.decision)
  const slot = slotValue(body.slot)
  const frameIndices = frameIndicesValue(body.frameIndices)
  const reason = reasonValue(body.reason)
  if (
    version === null ||
    decision === undefined ||
    slot === undefined ||
    frameIndices === undefined ||
    reason === undefined
  ) {
    return null
  }
  return { version, decision, slot, frameIndices, reason }
}

export function parseApprovalBody(body: unknown): ApprovalBody | null {
  if (
    !isObject(body) ||
    !allowedKeys(body, ['stage', 'version', 'decision', 'slot', 'frameIndices', 'reason'])
  ) {
    return null
  }
  const stage = body.stage
  if (stage !== 'screenshots' && stage !== 'sample') return null
  const fields = approvalFieldsOf(body)
  return fields === null ? null : { stage, ...fields }
}

export function parseVersionBody(body: unknown): VersionBody | null {
  if (!isObject(body) || !allowedKeys(body, ['version'])) return null
  const version = positiveInteger(body.version)
  return version === null ? null : { version }
}

export function parseRevokeBody(body: unknown): RevokeBody | null {
  if (!isObject(body) || !allowedKeys(body, ['version', 'reason'])) return null
  const version = positiveInteger(body.version)
  const reason = reasonValue(body.reason)
  if (version === null || reason === undefined) return null
  return { version, reason: reason ?? '' }
}

export function parseReviseBody(body: unknown): ReviseBody | null {
  if (!isObject(body) || !allowedKeys(body, ['version', 'animationSnapshotId', 'proposalId'])) {
    return null
  }
  const version = positiveInteger(body.version)
  const animationSnapshotId = optionalId(body, 'animationSnapshotId')
  const proposalId = optionalId(body, 'proposalId')
  if (
    version === null ||
    animationSnapshotId === undefined ||
    proposalId === undefined ||
    (animationSnapshotId === null && proposalId === null)
  ) {
    return null
  }
  return { version, animationSnapshotId, proposalId }
}

function pauseTargetValue(value: unknown): PauseBody['targetStage'] | undefined {
  if (value === 'screenshots' || value === 'sample' || value === 'final') return value
  return undefined
}

export function parsePauseBody(body: unknown): PauseBody | null {
  if (!isObject(body) || !allowedKeys(body, ['version', 'targetStage', 'slot', 'frameIndices'])) {
    return null
  }
  const version = positiveInteger(body.version)
  const targetStage = pauseTargetValue(body.targetStage)
  const slot = slotValue(body.slot)
  const frameIndices = frameIndicesValue(body.frameIndices)
  if (version === null || targetStage === undefined || slot === undefined || frameIndices === undefined) {
    return null
  }
  return { version, targetStage, slot, frameIndices }
}

export function parseResumeBody(body: unknown): ResumeBody | null {
  if (!isObject(body) || !allowedKeys(body, ['version', 'checkpointId'])) return null
  const version = positiveInteger(body.version)
  if (version === null) return null
  if (body.checkpointId === undefined || body.checkpointId === null) {
    return { version, checkpointId: null }
  }
  const checkpointId = idText(body.checkpointId)
  if (!checkpointId) return null
  return { version, checkpointId }
}
