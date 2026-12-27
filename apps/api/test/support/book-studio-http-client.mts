import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { booksPath, bookDetailOf, importBookRaw, type BookDetail } from './book-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type StudioAudioView = {
  id: string
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  duration: number
  created: string
}

type StudioLockView = {
  scriptHash: string
  audioHash: string
  audio: string
  duration: number
  frames: number
  fps: number
  captions: { from: number; to: number; text: string }[]
  match: number
  revision: number
  created: string
}

type StudioSceneView = {
  id: string
  from: number
  to: number
  title: string
  text: string
  tokens: string[]
  motion: string
  reason: string
  page: number
  media: null
}

export type StudioLayoutView = {
  option: 0 | 1 | 2
  file: string
  frame: number
  label: string
  project: string
  previewVersionId: string
  previewSha256: string
  previewByteSize: number
  palette: { bg: string; ink: string; accent: string; paper: string }
  previewUrl: string | null
}

export type StudioExportView = {
  id: string
  file: string
  srt: string
  source: string
  project: string
  created: string
  revision: number
  sha256: string
  motionCheck: { unique: number; scenes: number; palette: number }
  filmVersionId: string
  srtVersionId: string
  zipVersionId: string
  duration: number
  frames: number
  width: number
  height: number
  fps: number
  playbackUrl: string | null
  srtUrl: string | null
  projectUrl: string | null
}

export type StudioDraftView = {
  id: string
  ideaId: string
  title: string
  category: string
  script: string
  pageRefs: number[]
  referenceIds: string[]
  researchRun?: string
  adaptation: string
  tags: string[]
  generator: string
  date: string
  created: string
  revision: number
  stage: string
  audio: StudioAudioView | null
  locked: StudioLockView | null
  layoutVersion: string | null
  scenes: StudioSceneView[]
  layouts: StudioLayoutView[]
  approved: { option: 0 | 1 | 2; revision: number; layoutVersion: string; created: string } | null
  exports: StudioExportView[]
  styleIds: string[]
  referenceVideo: null
  alignmentNotice: string | null
}

export type StudioIdeaView = {
  id: string
  date: string
  created: string
  generator: string
  salesVerified: boolean
  title: string
  category: string
  script: string
  pageRefs: number[]
  referenceIds: string[]
  researchRun?: string
  adaptation: string
  tags: string[]
}

export type StudioBookDetail = BookDetail & {
  ideas: StudioIdeaView[]
  drafts: StudioDraftView[]
  activeDraft: string | null
}

export function studioDetailOf(response: ApiResponse, status = 200): StudioBookDetail {
  bookDetailOf(response, status)
  const body = response.body as { book: StudioBookDetail }
  assert.ok(Array.isArray(body.book.ideas), '响应应包含 ideas')
  assert.ok(Array.isArray(body.book.drafts), '响应应包含 drafts')
  return body.book
}

export async function importStudioBook(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bytes: Buffer,
  fileName = 'cy011-studio.pdf',
): Promise<StudioBookDetail> {
  return studioDetailOf(await importBookRaw(ctx, group, { bytes, fileName }), 201)
}

function studioPath(group: SyntheticGroup, bookId: string, suffix: string): string {
  return booksPath(group, `/${bookId}${suffix}`)
}

type StudioRequestOptions = {
  method: 'GET' | 'POST' | 'PATCH'
  suffix: string
  body?: unknown
  cookie?: string
  rawBody?: Buffer
  headers?: Record<string, string>
  query?: string
}

export async function requestStudio(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  options: StudioRequestOptions,
): Promise<ApiResponse> {
  const query = options.query ?? ''
  return ctx.client.request(studioPath(group, bookId, options.suffix) + query, {
    method: options.method,
    cookie: options.cookie ?? group.account.cookie,
    ...(options.body === undefined ? {} : { body: options.body }),
    ...(options.rawBody === undefined ? {} : { rawBody: options.rawBody }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  })
}

export function snapshotStudio(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, { method: 'GET', suffix: '' })
}

export function generateIdeas(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, { method: 'POST', suffix: '/ideas', body })
}

export function selectIdea(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  ideaId: string,
  body: Record<string, unknown> = { idea: ideaId },
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: '/ideas/' + encodeURIComponent(ideaId) + '/select',
    body,
  })
}

export function updateStudioDraft(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'PATCH',
    suffix: `/drafts/${draftId}`,
    body,
  })
}

type StudioAudioUpload = {
  revision: number
  bytes: Buffer
  contentType?: string
  fileName?: string
  cookie?: string
}

export function uploadStudioAudio(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  upload: StudioAudioUpload,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/audio`,
    rawBody: upload.bytes,
    query: `?revision=${upload.revision}`,
    ...(upload.cookie === undefined ? {} : { cookie: upload.cookie }),
    headers: {
      'Content-Type': upload.contentType ?? 'audio/wav',
      'X-Filename': encodeURIComponent(upload.fileName ?? 'speech.wav'),
    },
  })
}

export function lockStudioDraft(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/lock`,
    body,
  })
}

export function generateStudioLayouts(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/layouts`,
    body,
  })
}

export function approveStudioDraft(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: { revision: number; option: number },
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/approve`,
    body,
  })
}

export function finalizeStudioDraft(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/final`,
    body,
  })
}

export function oneClickStudioDraft(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/one-click`,
    body,
  })
}

export async function fetchBytes(url: string): Promise<{ bytes: Buffer; contentType: string }> {
  const response = await fetch(url)
  assert.equal(response.status, 200, `读取导出文件失败 ${url}`)
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') ?? '',
  }
}
