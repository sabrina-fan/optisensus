import type { AdapterContext, AdapterMapping, AdapterResult } from './adapter-types.ts'
import { manifestFile, metrics, preservedResult, referenceDigest, target } from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import type { CatalogFile } from './catalog-types.ts'
import { readZip } from './zip.ts'
import { deterministicId, digestJson, isRecord, recordArray, safeFieldPath, sha256, text } from './util.ts'

type JsonObject = Record<string, unknown>

const MEDIA_EXTENSIONS = new Set([
  'mp4',
  'mov',
  'webm',
  'mkv',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp3',
  'wav',
  'm4a',
])
const CODE_EXTENSIONS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'dll', 'pyd', 'sh'])

function parseJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown
  } catch {
    return undefined
  }
}

async function candidateArtifact(context: AdapterContext, payload: JsonObject): Promise<string> {
  const bytes = Buffer.from(JSON.stringify(payload))
  await context.artifacts.put('sanitized', bytes, false)
  return deterministicId('cand', digestJson(payload), 24)
}

function countByExtension(files: readonly CatalogFile[]): {
  media: number
  sourceCode: number
  total: number
} {
  return {
    media: files.filter((file) => MEDIA_EXTENSIONS.has(file.extension)).length,
    sourceCode: files.filter((file) => CODE_EXTENSIONS.has(file.extension)).length,
    total: files.length,
  }
}

function fileOutcomeFor(context: AdapterContext, reason: string) {
  return context.unit.files.map((file) => {
    if (CODE_EXTENSIONS.has(file.extension)) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'raw_preserved' as const,
        reasonCodes: ['SOURCE_CODE_NOT_EXECUTED', 'ORIGINAL_PRESERVED'],
      }
    }
    if (MEDIA_EXTENSIONS.has(file.extension)) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'raw_preserved' as const,
        reasonCodes: ['MEDIA_NOT_REENCODED', 'ORIGINAL_PRESERVED'],
      }
    }
    return {
      sourceKey: file.sourceKey,
      disposition: 'raw_preserved' as const,
      reasonCodes: [reason, 'CANDIDATE_NOT_BUSINESS_TARGET', 'ORIGINAL_PRESERVED'],
    }
  })
}

export async function runCyStudioProjectAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  const parsed = parseJson(await readVerifiedSourceFile(file))
  const data = isRecord(parsed) ? parsed : {}
  const logicalId = text(data.id, text(data.job, text(data.bookId, file.sourceKey)))
  const counts = countByExtension(context.unit.files)
  const payload = {
    schema: 'original-migration.cy-studio-project-candidate@1',
    logicalIdHash: sha256(logicalId).slice(0, 24),
    manifestDigest: file.digest,
    files: context.unit.files
      .map((entry) => ({ digest: entry.digest, extension: entry.extension, bytes: entry.bytes }))
      .sort((a, b) => a.digest.localeCompare(b.digest)),
    beats: recordArray(data.beats).length,
    clips: recordArray(data.clips).length,
    captions: recordArray(data.captions).length,
    assets: recordArray(data.assets).length,
    exports: recordArray(data.exports).length,
  }
  const targetId = await candidateArtifact(context, payload)
  const mappings: AdapterMapping[] = [
    {
      sourceKey: file.sourceKey,
      targetKind: 'cy_studio_project_candidate',
      targetId,
      status: 'candidate',
      reasonCodes: ['PROJECT_CANDIDATE_PRESERVED', 'NOT_EDITABLE_EQUIVALENT'],
    },
  ]
  const unmapped = Object.keys(data)
    .filter((key) => !['beats', 'clips', 'captions', 'assets', 'exports'].includes(key))
    .map((key) => safeFieldPath(`project.${key}`))
  return {
    status: 'raw_preserved',
    metrics: metrics([
      ['studio_projects', 1],
      ['files', counts.total],
      ['media_files', counts.media],
      ['source_code_files', counts.sourceCode],
      ['beats', recordArray(data.beats).length],
      ['clips', recordArray(data.clips).length],
      ['captions', recordArray(data.captions).length],
      ['assets', recordArray(data.assets).length],
      ['exports', recordArray(data.exports).length],
    ]),
    targets: [target('cy_studio_project_candidate', targetId, 'candidate', 'not_applicable')],
    mappings,
    fileOutcomes: fileOutcomeFor(context, 'PROJECT_CANDIDATE_PRESERVED'),
    missingReferenceDigests: [],
    unmappedFields: [...new Set(unmapped)].sort(),
    reasonCodes: ['PROJECT_CANDIDATE_PRESERVED', 'NO_REMOTION_EXECUTION', 'ORIGINAL_PRESERVED'],
    originalPreserved: true,
  }
}

function hasName(files: readonly CatalogFile[], pattern: RegExp): number {
  return files.filter((file) => pattern.test(file.name)).length
}

export async function runCyJobAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  const parsed = parseJson(await readVerifiedSourceFile(file))
  const data = isRecord(parsed) ? parsed : {}
  const logicalId = text(data.id, file.sourceKey)
  const counts = countByExtension(context.unit.files)
  const payload = {
    schema: 'original-migration.cy-job-candidate@1',
    logicalIdHash: sha256(logicalId).slice(0, 24),
    statusHash: sha256(text(data.status, 'unknown')).slice(0, 16),
    manifestDigest: file.digest,
    fileCount: context.unit.files.length,
    transcript: hasName(context.unit.files, /^transcript\./u),
    bookSound: hasName(context.unit.files, /^book-sound\.json$/u),
    bookSources: hasName(context.unit.files, /^book-sources\.json$/u),
    edl: hasName(context.unit.files, /^edl\.json$/u),
    plan: hasName(context.unit.files, /^plan\.json$/u),
    final: hasName(context.unit.files, /^final-.*\.(?:mp4|srt)$/u),
    editorProject: hasName(context.unit.files, /^project\.json$/u),
  }
  const targetId = await candidateArtifact(context, payload)
  const mapping: AdapterMapping = {
    sourceKey: file.sourceKey,
    targetKind: 'cy_job_candidate',
    targetId,
    status: 'candidate',
    reasonCodes: ['JOB_CANDIDATE_PRESERVED', 'AUTO_RESUME_DISABLED'],
  }
  return {
    status: 'raw_preserved',
    metrics: metrics([
      ['jobs', 1],
      ['files', counts.total],
      ['media_files', counts.media],
      ['source_code_files', counts.sourceCode],
      ['transcripts', payload.transcript],
      ['book_sound', payload.bookSound],
      ['book_sources', payload.bookSources],
      ['edl', payload.edl],
      ['plans', payload.plan],
      ['final_outputs', payload.final],
      ['editor_projects', payload.editorProject],
    ]),
    targets: [target('cy_job_candidate', targetId, 'candidate', 'not_applicable')],
    mappings: [mapping],
    fileOutcomes: fileOutcomeFor(context, 'JOB_CANDIDATE_PRESERVED'),
    missingReferenceDigests: [],
    unmappedFields: Object.keys(data)
      .map((key) => safeFieldPath(`job.${key}`))
      .sort(),
    reasonCodes: [
      'JOB_CANDIDATE_PRESERVED',
      'NO_REMOTION_EXECUTION',
      'NO_AUTOMATIC_RESUME',
      'ORIGINAL_PRESERVED',
    ],
    originalPreserved: true,
  }
}

function zipJson(members: Map<string, Buffer>, name: string): unknown {
  const bytes = members.get(name)
  return bytes === undefined ? undefined : parseJson(bytes)
}

function zipSummary(members: Map<string, Buffer>): {
  files: number
  bytes: number
  media: number
  code: number
} {
  let bytes = 0
  let media = 0
  let code = 0
  for (const [name, data] of members) {
    bytes += data.byteLength
    const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : 'none'
    if (MEDIA_EXTENSIONS.has(extension)) media += 1
    if (CODE_EXTENSIONS.has(extension)) code += 1
  }
  return { files: members.size, bytes, media, code }
}

export async function runPopostZipAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  let members: Map<string, Buffer>
  try {
    members = readZip(await readVerifiedSourceFile(file))
  } catch {
    return preservedResult({ unit: context.unit, reasonCodes: ['ARCHIVE_INVALID', 'ORIGINAL_RETAINED'] })
  }
  const summary = zipSummary(members)
  const video = zipJson(members, 'video.json')
  const canvas = zipJson(members, 'canvas.json')
  const graphic = zipJson(members, 'social-studio-project.json')
  const videoObject = isRecord(video) ? video : {}
  const canvasObject = isRecord(canvas) ? canvas : {}
  const graphicObject = isRecord(graphic) ? graphic : {}
  const payload = {
    schema: 'original-migration.popost-candidate@1',
    sourceDigest: file.digest,
    members: summary,
    format: graphic !== undefined ? 'graphic' : 'video',
    videoKeys: Object.keys(videoObject)
      .map((key) => safeFieldPath(`video.${key}`))
      .sort(),
    canvasKeys: Object.keys(canvasObject)
      .map((key) => safeFieldPath(`canvas.${key}`))
      .sort(),
    graphicKeys: Object.keys(graphicObject)
      .map((key) => safeFieldPath(`graphic.${key}`))
      .sort(),
    segments: recordArray(videoObject.segments).length,
    scenes: recordArray(canvasObject.scenes).length,
    pages: recordArray(graphicObject.pages).length,
    assets: recordArray(graphicObject.assets).length,
    reviews: recordArray(graphicObject.reviews).length,
  }
  const targetId = await candidateArtifact(context, payload)
  const unmapped =
    graphic !== undefined
      ? [
          'graphic.designMd',
          'graphic.fonts',
          'graphic.reviews',
          'graphic.brief',
          'graphic.concept',
          'graphic.provider',
          'graphic.workflowVersion',
        ]
      : ['popost.video_native_schema', 'popost.canvas_renderer']
  return {
    status: 'raw_preserved',
    metrics: metrics([
      ['archives', 1],
      ['members', summary.files],
      ['member_bytes', summary.bytes],
      ['media_members', summary.media],
      ['segments', payload.segments],
      ['scenes', payload.scenes],
      ['pages', payload.pages],
      ['assets', payload.assets],
      ['reviews', payload.reviews],
    ]),
    targets: [target('popost_candidate', targetId, 'candidate', 'not_applicable')],
    mappings: [
      {
        sourceKey: file.sourceKey,
        targetKind: 'popost_candidate',
        targetId,
        status: 'candidate',
        reasonCodes: ['POPOST_CANDIDATE_PRESERVED', 'NO_MODEL_OR_SCRIPT_EXECUTION'],
      },
    ],
    fileOutcomes: [
      {
        sourceKey: file.sourceKey,
        disposition: 'raw_preserved',
        reasonCodes: ['POPOST_CANDIDATE_PRESERVED', 'ORIGINAL_PRESERVED'],
      },
    ],
    missingReferenceDigests: [],
    unmappedFields: unmapped,
    reasonCodes: ['POPOST_CANDIDATE_PRESERVED', 'DESIGN_AND_REVIEW_RAW_ONLY', 'ORIGINAL_PRESERVED'],
    originalPreserved: true,
  }
}

export async function runRemakeZipAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  let members: Map<string, Buffer>
  try {
    members = readZip(await readVerifiedSourceFile(file))
  } catch {
    return preservedResult({ unit: context.unit, reasonCodes: ['ARCHIVE_INVALID', 'ORIGINAL_RETAINED'] })
  }
  const summary = zipSummary(members)
  const video = zipJson(members, 'video.json')
  const remakeMap = zipJson(members, 'remake-map.json')
  const review = zipJson(members, 'remake-review.json')
  const videoObject = isRecord(video) ? video : {}
  const mapObject = isRecord(remakeMap) ? remakeMap : {}
  const reviewObject = isRecord(review) ? review : {}
  const payload = {
    schema: 'original-migration.remake-candidate@1',
    sourceDigest: file.digest,
    members: summary,
    segments: recordArray(videoObject.segments).length,
    shots: recordArray(mapObject.shots).length,
    reviewKeyCount: Object.keys(reviewObject).length,
    reviewFlaggedCount: Array.isArray(reviewObject.flagged) ? reviewObject.flagged.length : 0,
    reviewNotesCount: Array.isArray(reviewObject.notes) ? reviewObject.notes.length : 0,
    approvalInferred: false,
  }
  const targetId = await candidateArtifact(context, payload)
  const missing: string[] = []
  if (review === undefined) missing.push(referenceDigest('remake-review.json'))
  return {
    status: 'raw_preserved',
    metrics: metrics([
      ['archives', 1],
      ['members', summary.files],
      ['member_bytes', summary.bytes],
      ['media_members', summary.media],
      ['segments', payload.segments],
      ['shots', payload.shots],
      ['review_fields', payload.reviewKeyCount],
      ['review_flagged', payload.reviewFlaggedCount],
    ]),
    targets: [target('remake_candidate', targetId, 'candidate', 'not_applicable')],
    mappings: [
      {
        sourceKey: file.sourceKey,
        targetKind: 'remake_candidate',
        targetId,
        status: 'candidate',
        reasonCodes: ['REMAKE_CANDIDATE_PRESERVED', 'REVIEW_NOT_REINTERPRETED'],
      },
    ],
    fileOutcomes: [
      {
        sourceKey: file.sourceKey,
        disposition: 'raw_preserved',
        reasonCodes: ['REMAKE_CANDIDATE_PRESERVED', 'ORIGINAL_PRESERVED'],
      },
    ],
    missingReferenceDigests: missing,
    unmappedFields: ['remake-map', 'remake-review', 'remake.plan_snapshot'],
    reasonCodes: ['REMAKE_CANDIDATE_PRESERVED', 'NO_MODEL_OR_SCRIPT_EXECUTION', 'ORIGINAL_PRESERVED'],
    originalPreserved: true,
  }
}

export async function runStandaloneMediaAdapter(context: AdapterContext): Promise<AdapterResult> {
  const media = context.unit.files.filter((file) => MEDIA_EXTENSIONS.has(file.extension)).length
  return preservedResult({
    unit: context.unit,
    metrics: metrics([
      ['media_files', media],
      ['files', context.unit.files.length],
    ]),
    reasonCodes: ['STANDALONE_MEDIA_PRESERVED', 'NO_REENCODING_OR_GENERATION'],
  })
}
