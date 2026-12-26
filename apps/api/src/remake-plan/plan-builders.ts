import { randomUUID } from 'node:crypto'
import type { RemakePlanAnalysisService } from './analysis.service.ts'
import type { parseCreatePlanBody } from './policy.ts'
import { REMAKE_PLAN_FORMAT, snapshotDigestOf } from './snapshot.ts'
import type {
  RemakePlanHttpScope,
  RemakePlanRecord,
  RemakePlanScope,
  RemakePlanSnapshot,
  RemakePlanVersionRecord,
} from './types.ts'

function buildInitialSnapshot(
  reference: { id: string; sourceVersionId: string; sourceObjectVersion: string; sha256: string },
  parsed: ReturnType<typeof parseCreatePlanBody>,
  analyzed: Awaited<ReturnType<RemakePlanAnalysisService['analyzeReference']>>,
): RemakePlanSnapshot {
  return {
    format: REMAKE_PLAN_FORMAT,
    name: parsed.name,
    referenceId: reference.id,
    sourceVersionId: reference.sourceVersionId,
    sourceObjectVersion: reference.sourceObjectVersion,
    sourceSha256: reference.sha256,
    width: analyzed.width,
    height: analyzed.height,
    fps: 30,
    frames: analyzed.frames,
    durationSeconds: analyzed.durationSeconds,
    fontFamily: parsed.fontFamily,
    audio: { sound: analyzed.analysis.sound.hasAudio ? 'original' : 'silent', volume: 100 },
    depth: analyzed.depth,
    shots: analyzed.shots,
  }
}

export function buildInitialPlan(input: {
  scope: RemakePlanHttpScope
  planScope: RemakePlanScope
  reference: {
    id: string
    assetId: string
    sourceVersionId: string
    sourceObjectVersion: string
    sha256: string
  }
  parsed: ReturnType<typeof parseCreatePlanBody>
  reserved?: RemakePlanRecord
  requestHash: string
  analyzed: Awaited<ReturnType<RemakePlanAnalysisService['analyzeReference']>>
}): { plan: RemakePlanRecord; version: RemakePlanVersionRecord } {
  const now = new Date().toISOString()
  const planId = input.reserved?.id ?? `rmp_${randomUUID()}`
  const snapshot = buildInitialSnapshot(input.reference, input.parsed, input.analyzed)
  const plan: RemakePlanRecord = {
    id: planId,
    scope: input.planScope,
    referenceId: input.reference.id,
    requestKey: input.parsed.requestKey,
    requestHash: input.requestHash,
    name: input.parsed.name,
    latestVersion: 1,
    analysisStatus: input.analyzed.analysisStatus,
    analysisGeneration: 1,
    activeAnalysisId: input.analyzed.activeAnalysisId,
    analysis: input.analyzed.analysis,
    analysisError: speechFailure(input.analyzed.analysisStatus),
    createdByUserId: input.scope.userId,
    createdAt: input.reserved?.createdAt ?? now,
    updatedAt: now,
  }
  const version: RemakePlanVersionRecord = {
    id: `rmv_${randomUUID()}`,
    scope: input.planScope,
    planId,
    version: 1,
    name: input.parsed.name,
    snapshot,
    snapshotDigest: snapshotDigestOf(snapshot),
    createdByUserId: input.scope.userId,
    createdAt: now,
  }
  return { plan, version }
}

export function reconciledStatusOf(
  speechStatus: string,
  reviewRequired: boolean,
): 'ready' | 'flagged' | 'failed' | 'cancelled' {
  if (speechStatus === 'cancelled') return 'cancelled'
  if (speechStatus === 'failed') return 'failed'
  return reviewRequired ? 'flagged' : 'ready'
}

export function reservePlan(
  scope: RemakePlanHttpScope,
  planScope: RemakePlanScope,
  input: ReturnType<typeof parseCreatePlanBody>,
  requestHash: string,
): RemakePlanRecord {
  const now = new Date().toISOString()
  return {
    id: `rmp_${randomUUID()}`,
    scope: planScope,
    referenceId: input.referenceId,
    requestKey: input.requestKey,
    requestHash,
    name: input.name,
    latestVersion: 1,
    analysisStatus: 'pending',
    analysisGeneration: 1,
    activeAnalysisId: null,
    analysis: null,
    analysisError: null,
    createdByUserId: scope.userId,
    createdAt: now,
    updatedAt: now,
  }
}

export function buildReanalysisVersion(
  current: RemakePlanVersionRecord,
  analyzed: Awaited<ReturnType<RemakePlanAnalysisService['analyzeReference']>>,
  userId: string,
): RemakePlanVersionRecord {
  const nextSnapshot: RemakePlanSnapshot = {
    ...current.snapshot,
    width: analyzed.width,
    height: analyzed.height,
    frames: analyzed.frames,
    durationSeconds: analyzed.durationSeconds,
    depth: analyzed.depth,
    shots: analyzed.shots,
  }
  return {
    id: `rmv_${randomUUID()}`,
    scope: current.scope,
    planId: current.planId,
    version: current.version + 1,
    name: current.name,
    snapshot: nextSnapshot,
    snapshotDigest: snapshotDigestOf(nextSnapshot),
    createdByUserId: userId,
    createdAt: new Date().toISOString(),
  }
}

export function speechFailure(status: string) {
  return status === 'failed' ? { code: 'SPEECH_ANALYSIS_FAILED', message: '人声区间分析失败' } : null
}
