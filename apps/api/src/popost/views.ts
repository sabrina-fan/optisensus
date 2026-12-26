import { publicManifest } from './speech-orders.ts'
import type { PopostProjectRecord, PopostRenderRecord, PopostVersionRecord } from './types.ts'

export type PlaybackView = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export function projectView(record: PopostProjectRecord) {
  return {
    popostId: record.id,
    name: record.name,
    latestVersion: record.latestVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function versionSummaryView(record: PopostVersionRecord) {
  return {
    version: record.version,
    name: record.name,
    snapshotDigest: record.snapshotDigest,
    createdAt: record.createdAt,
  }
}

function versionView(record: PopostVersionRecord) {
  return {
    ...versionSummaryView(record),
    spec: record.snapshot.spec,
  }
}

export function renderView(record: PopostRenderRecord, playback?: PlaybackView) {
  return {
    renderId: record.id,
    popostId: record.popostId,
    version: record.version,
    requestKey: record.requestKey,
    kind: record.kind,
    engine: record.engine,
    status: record.status,
    attempt: record.attempt,
    snapshotDigest: record.snapshotDigest,
    planDigest: record.planDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    fileName: record.fileName,
    contentType: record.contentType,
    manifest: publicManifest(record.manifest),
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(playback === undefined ? {} : { playback }),
  }
}

export function detailView(input: {
  project: PopostProjectRecord
  version: PopostVersionRecord
  versions: readonly PopostVersionRecord[]
  renders: readonly ReturnType<typeof renderView>[]
}) {
  return {
    project: projectView(input.project),
    version: versionView(input.version),
    versions: input.versions.map(versionSummaryView),
    renders: input.renders,
  }
}
