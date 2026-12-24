import { createHash } from 'node:crypto'
import { LIBRARY_CATEGORIES, MAX_LIBRARY_BYTES } from './library/categories.js'
import { candidateLength, selectShots } from './library/selector.js'
import { LibraryError, type LibraryErrorCode } from './library/errors.js'
import { fileStem, mediaTypeOf, normalizeRelativePath } from './library/path.js'
import {
  parseUploadHeaders,
  type LibraryParseResult,
  type SelectionRequest,
  type UploadMetadata,
} from './library/policy.js'
import type {
  LibraryCandidate,
  LibraryItemRecord,
  LibraryJobRecord,
  LibraryScope,
  LibraryShotRecord,
} from './library/types.js'
import type { LibraryGatewayContext, LibrarySourceRecord } from './library-asset-gateway.js'
import type { JobTransition, SelectionPlanSnapshot } from './library-store.js'

const LIBRARY_WORKBENCH_MESSAGE = '素材库仅属于 CY 工作台'

export type LibraryRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type LibraryHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
}

export type UploadHeaderBag = {
  path?: string | undefined
  category?: string | undefined
  purpose?: string | undefined
  bookId?: string | undefined
  expectedSha256?: string | undefined
  hidden?: string | undefined
}

export const libraryFailureByCode: Readonly<Record<LibraryErrorCode, { status: number; message: string }>> = {
  INVALID_LIBRARY_INPUT: { status: 400, message: '请求参数不合法' },
  LIBRARY_WORKBENCH_FORBIDDEN: { status: 403, message: LIBRARY_WORKBENCH_MESSAGE },
  LIBRARY_FILE_HIDDEN: { status: 400, message: '隐藏文件不会上传到素材库。' },
  LIBRARY_FILE_UNSUPPORTED: {
    status: 400,
    message: '仅支持 mp4、mov、m4v、webm、png、jpg、jpeg、webp 素材。',
  },
  LIBRARY_FILE_TOO_LARGE: { status: 413, message: '单个素材不能超过 300MB。' },
  LIBRARY_DIGEST_MISMATCH: { status: 422, message: '文件内容已变化，请重新选择后再上传。' },
  LIBRARY_ITEM_NOT_FOUND: { status: 404, message: '素材不存在或无权访问' },
  LIBRARY_ITEM_CONFLICT: { status: 409, message: '素材状态已变化，请刷新后重试。' },
  LIBRARY_JOB_NOT_FOUND: { status: 404, message: '选镜任务不存在或无权访问' },
  LIBRARY_RESERVATION_EXPIRED: { status: 409, message: '选镜预留已过期，请重新发起选镜。' },
  LIBRARY_JOB_STATE_CONFLICT: { status: 409, message: '选镜任务状态已变化，请刷新后重试。' },
  LIBRARY_UPLOAD_FAILED: { status: 502, message: '素材上传失败，请稍后重试。' },
}

export function libraryScopeOf(scope: LibraryHttpScope): LibraryScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function gatewayContextOf(scope: LibraryHttpScope): LibraryGatewayContext {
  return { scope: libraryScopeOf(scope), userId: scope.userId }
}

export function sourceOfItem(item: LibraryItemRecord): LibrarySourceRecord {
  return {
    ...item.asset,
    sha256: item.sha256,
    byteSize: item.byteSize,
    contentType: item.contentType,
    fileName: item.fileName,
  }
}

export function uploadBytes(body: unknown): Buffer {
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  return Buffer.alloc(0)
}

function decodedPath(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  try {
    return decodeURIComponent(raw)
  } catch {
    return undefined
  }
}

function uploadPathOf(headers: UploadHeaderBag): string | undefined {
  if (headers.hidden === 'true') throw new LibraryError('LIBRARY_FILE_HIDDEN', '隐藏文件不会上传到素材库。')
  if (headers.hidden !== undefined && headers.hidden !== 'false') {
    throw new LibraryError('INVALID_LIBRARY_INPUT', '请求参数不合法')
  }
  const path = decodedPath(headers.path)
  if (path === undefined) return undefined
  const normalized = normalizeRelativePath(path)
  if (!normalized.ok && normalized.reason === 'hidden') {
    throw new LibraryError('LIBRARY_FILE_HIDDEN', '隐藏文件不会上传到素材库。')
  }
  if (normalized.ok && !mediaTypeOf(normalized.fileName)) {
    throw new LibraryError('LIBRARY_FILE_UNSUPPORTED', '不支持该素材格式。')
  }
  return path
}

export function uploadMetadataOf(headers: UploadHeaderBag, byteLength: number): UploadMetadata {
  const path = uploadPathOf(headers)
  const parsed = parseUploadHeaders({
    path,
    category: headers.category,
    purpose: headers.purpose,
    bookId: headers.bookId,
    expectedSha256: headers.expectedSha256,
  })
  if (!parsed.ok) throw new LibraryError('INVALID_LIBRARY_INPUT', '请求参数不合法')
  if (byteLength === 0) throw new LibraryError('INVALID_LIBRARY_INPUT', '上传文件为空')
  if (byteLength > MAX_LIBRARY_BYTES) {
    throw new LibraryError('LIBRARY_FILE_TOO_LARGE', '单个素材不能超过 300MB。')
  }
  return parsed.value
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function parseOrInvalid<T>(parsed: LibraryParseResult<T>): T {
  if (parsed.ok) return parsed.value
  throw new LibraryError('INVALID_LIBRARY_INPUT', '请求参数不合法')
}

function candidateFor(item: LibraryItemRecord): LibraryCandidate | null {
  if (item.corrupt || item.kind !== 'video') return null
  if (item.durationMs === null || item.width === null || item.height === null) return null
  if (item.durationMs < 500 || item.width < 300 || item.height < 300) return null
  const definition = LIBRARY_CATEGORIES[item.category]
  return {
    itemId: item.id,
    takeKey: item.takeKey,
    tags: definition.tags,
    label: `${definition.label} ${fileStem(item.fileName).slice(0, 120)}`,
    lengthSeconds: candidateLength(item.durationMs),
    category: item.category,
    fileName: item.fileName,
  }
}

export function selectionPlan(
  input: SelectionRequest,
  jobId: string,
  snapshot: SelectionPlanSnapshot,
): LibraryShotRecord[] {
  const candidates = snapshot.items
    .map(candidateFor)
    .filter((candidate): candidate is LibraryCandidate => candidate !== null)
  const history = snapshot.history.map((job) => ({
    jobId: job.id,
    batchId: job.batchId,
    keys: job.shots.map((shot) => shot.takeKey),
    intro: job.shots.filter((shot) => shot.intro).map((shot) => shot.takeKey),
  }))
  const pending = snapshot.pending.map((job) => ({
    jobId: job.id,
    batchId: job.batchId,
    shots: job.shots.map((shot) => ({
      takeKey: shot.takeKey,
      itemId: shot.itemId,
      intro: shot.intro,
    })),
  }))
  return selectShots({
    jobId,
    batchId: input.batchId,
    fps: input.fps,
    scenes: input.scenes,
    candidates,
    history,
    pending,
  })
}

export function jobFromTransition(result: JobTransition): LibraryJobRecord {
  if (result.kind === 'not_found') throw new LibraryError('LIBRARY_JOB_NOT_FOUND', '选镜任务不存在或无权访问')
  if (result.kind === 'expired')
    throw new LibraryError('LIBRARY_RESERVATION_EXPIRED', '选镜预留已过期，请重新发起选镜。')
  if (result.kind === 'conflict')
    throw new LibraryError('LIBRARY_JOB_STATE_CONFLICT', '选镜任务状态已变化，请刷新后重试。')
  return result.job
}
