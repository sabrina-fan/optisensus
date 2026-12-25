import type { PlaybackView } from '../popost/views.ts'
import type { RemakePlanRecord, RemakePlanVersionRecord, RemakeRunRecord } from './types.ts'

export function planView(record: RemakePlanRecord) {
  return {
    planId: record.id,
    referenceId: record.referenceId,
    name: record.name,
    latestVersion: record.latestVersion,
    analysisStatus: record.analysisStatus,
    analysisGeneration: record.analysisGeneration,
    activeAnalysisId: record.activeAnalysisId,
    analysis: record.analysis,
    analysisError: record.analysisError,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function versionSummary(record: RemakePlanVersionRecord) {
  return {
    version: record.version,
    name: record.name,
    snapshotDigest: record.snapshotDigest,
    createdAt: record.createdAt,
  }
}

export function versionView(record: RemakePlanVersionRecord) {
  return {
    ...versionSummary(record),
    snapshot: record.snapshot,
  }
}

export function runView(record: RemakeRunRecord, playback?: PlaybackView) {
  return {
    runId: record.id,
    planId: record.planId,
    version: record.version,
    requestKey: record.requestKey,
    kind: record.kind,
    engine: record.engine,
    status: record.status,
    attempt: record.attempt,
    cancelRequested: record.cancelRequested,
    snapshotDigest: record.snapshotDigest,
    planDigest: record.planDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    fileName: record.fileName,
    contentType: record.contentType,
    manifest: record.manifest,
    review: record.review,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    startedAt: record.startedAt,
    completedAt: record.completedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(playback === undefined ? {} : { playback }),
  }
}

export function detailView(input: {
  plan: RemakePlanRecord
  version: RemakePlanVersionRecord
  versions: readonly RemakePlanVersionRecord[]
  runs: readonly ReturnType<typeof runView>[]
}) {
  return {
    plan: planView(input.plan),
    version: versionView(input.version),
    versions: input.versions.map(versionSummary),
    runs: input.runs,
  }
}
