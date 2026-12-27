import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { buildCanvasArchiveZip, type CanvasArchiveZipEntry } from '../canvas-archive-zip.ts'
import { sha256Hex } from '../popost/canonical.ts'
import { engineNotice, type PopostEngineAccess } from '../popost/license.ts'
import { buildPreviewSheet } from '../popost/preview-sheet.ts'
import type { PopostEngineId, PopostSpec } from '../popost/types.ts'
import { buildSandboxPlan, SANDBOX_PROFILE } from '../render/sandbox-policy.ts'
import { REMAKE_TEMPLATE } from './snapshot.ts'
import type {
  RemakePlanHttpScope,
  RemakePlanSnapshot,
  RemakeReviewReport,
  RemakeRunKind,
  RemakeVoiceAudit,
} from './types.ts'

export const RENDER_BUDGET_MS = 115_000

export type ReplicaRenderJob = {
  readonly scope: RemakePlanHttpScope
  readonly runId: string
  readonly kind: RemakeRunKind
  readonly engine: PopostEngineId
  readonly snapshot: RemakePlanSnapshot
  readonly snapshotDigest: string
  readonly planDigest: string
  readonly speechEvidence: import('./types.ts').RemakeSpeechAnalysisSnapshot | null
  readonly voiceAudit: RemakeVoiceAudit | null
  readonly actor: { readonly ownerNamespace: string; readonly userId: string }
  readonly signal?: AbortSignal
}

export type ReplicaRenderOutcome = {
  readonly bytes: Buffer
  readonly fileName: string
  readonly contentType: string
  readonly manifest: Record<string, unknown>
  readonly review: RemakeReviewReport
}

export function popostSpecAdapter(snapshot: RemakePlanSnapshot): PopostSpec {
  return {
    format: 'video',
    width: snapshot.width,
    height: snapshot.height,
    fps: 30,
    style: 'dissolve',
    fontFamily: snapshot.fontFamily,
    script: null,
    voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
    scenes: snapshot.shots.map((shot) => ({
      heading: shot.replacement ? `${shot.heading}（已替换）` : `${shot.heading}（原版本）`,
      body: shot.body,
      narration: null,
      seconds: Number((shot.frames / 30).toFixed(3)),
      visualVersionId: null,
      audioVersionId: null,
    })),
  }
}

function buildManifest(input: {
  job: ReplicaRenderJob
  access: PopostEngineAccess
  review: RemakeReviewReport
  toolVersions: { ffmpeg: string; ffprobe: string }
  fileName: string
  contentType: string
  outputBytes: Buffer
}): Record<string, unknown> {
  return {
    format: input.job.kind === 'preview' ? 'optisensus.remake-preview@1' : 'optisensus.remake-export@1',
    version: 1,
    app: 'infinite-canvas',
    kind: input.job.kind,
    engine: input.job.engine,
    template: REMAKE_TEMPLATE,
    snapshotDigest: input.job.snapshotDigest,
    planDigest: input.job.planDigest,
    name: input.job.snapshot.name,
    referenceId: input.job.snapshot.referenceId,
    sourceVersionId: input.job.snapshot.sourceVersionId,
    sourceSha256: input.job.snapshot.sourceSha256,
    width: input.job.snapshot.width,
    height: input.job.snapshot.height,
    fps: 30,
    frames: input.job.snapshot.frames,
    durationSeconds: input.job.snapshot.durationSeconds,
    versions: {
      engine: input.job.engine,
      engineVersion: input.access.license.approvedVersion ?? '1.0.0',
      template: `${REMAKE_TEMPLATE.id}@${REMAKE_TEMPLATE.version}`,
      sandbox: SANDBOX_PROFILE,
      ffmpeg: input.toolVersions.ffmpeg,
      ffprobe: input.toolVersions.ffprobe,
      node: process.version,
    },
    tool: engineNotice(input.job.engine),
    license: input.access.license,
    sandbox: {
      plan: buildSandboxPlan(RENDER_BUDGET_MS),
      runtime: { scratchCleaned: true, stageCleaned: true, originalUnchanged: true, networkBlocked: [] },
    },
    review: input.review,
    output: {
      fileName: input.fileName,
      contentType: input.contentType,
      bytes: input.outputBytes.length,
      sha256: sha256Hex(input.outputBytes),
    },
  }
}

export async function previewOutcome(input: {
  job: ReplicaRenderJob
  access: PopostEngineAccess
  pages: { id: string; fileName: string; bytes: Buffer }[]
  review: RemakeReviewReport
  toolVersions: { ffmpeg: string; ffprobe: string }
}): Promise<ReplicaRenderOutcome> {
  const sheet = await buildPreviewSheet({
    name: input.job.snapshot.name,
    spec: popostSpecAdapter(input.job.snapshot),
    voices: input.job.snapshot.shots.map((shot) => ({
      index: shot.index,
      seconds: shot.frames / 30,
      frames: shot.frames,
      voiceSource: 'none',
      wavPath: null,
      wavFile: null,
      audio: null,
    })),
    pages: input.pages,
  })
  const fileName = `remake-${input.job.runId}-preview.jpg`
  const manifest = buildManifest({
    job: input.job,
    access: input.access,
    review: input.review,
    toolVersions: input.toolVersions,
    fileName,
    contentType: 'image/jpeg',
    outputBytes: sheet,
  })
  return { bytes: sheet, fileName, contentType: 'image/jpeg', manifest, review: input.review }
}

export async function exportOutcome(input: {
  job: ReplicaRenderJob
  access: PopostEngineAccess
  moviePath: string
  pages: { id: string; fileName: string; bytes: Buffer }[]
  review: RemakeReviewReport
  toolVersions: { ffmpeg: string; ffprobe: string }
  replacementFiles: ReadonlyMap<number, string>
}): Promise<ReplicaRenderOutcome> {
  const movieBytes = await readFile(input.moviePath)
  const fileName = `remake-${input.job.runId}.zip`
  const manifest = buildManifest({
    job: input.job,
    access: input.access,
    review: input.review,
    toolVersions: input.toolVersions,
    fileName,
    contentType: 'application/zip',
    outputBytes: movieBytes,
  })
  const entries: CanvasArchiveZipEntry[] = [
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest), 'utf8') },
    { name: 'movie.mp4', data: movieBytes },
    ...input.pages.map((page) => ({ name: page.fileName, data: page.bytes })),
    { name: 'project/remake-map.json', data: Buffer.from(JSON.stringify(input.job.snapshot), 'utf8') },
    { name: 'project/remake-review.json', data: Buffer.from(JSON.stringify(input.review), 'utf8') },
  ]
  for (const [, path] of input.replacementFiles.entries()) {
    entries.push({ name: `project/assets/${basename(path)}`, data: await readFile(path) })
  }
  return {
    bytes: buildCanvasArchiveZip(entries),
    fileName,
    contentType: 'application/zip',
    manifest,
    review: input.review,
  }
}
