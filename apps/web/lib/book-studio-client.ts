import type * as Reference from './book-studio-reference-types.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'

type StudioPalette = {
  bg: string
  ink: string
  accent: string
  paper: string
}

export type StudioIdea = {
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
  adaptation: string
  tags: string[]
}

export type StudioAudio = {
  id: string
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  duration: number
  created: string
}

type StudioCaption = {
  from: number
  to: number
  text: string
}

export type StudioLock = {
  scriptHash: string
  audioHash: string
  audio: string
  duration: number
  frames: number
  fps: number
  captions: StudioCaption[]
  match: number
  revision: number
  created: string
}

export type StudioScene = StudioCaption & {
  id: string
  title: string
  tokens: string[]
  motion: string
  motionCue?: { id: string; kind: string; variant: number; name: string }
  reason: string
  page: number
  media: null
}

export type StudioLayout = {
  option: 0 | 1 | 2
  file: string
  frame: number
  label: string
  project: string
  previewVersionId: string
  previewSha256: string
  previewByteSize: number
  palette: StudioPalette
  previewUrl: string | null
}

type StudioApproval = {
  option: 0 | 1 | 2
  revision: number
  layoutVersion: string
  created: string
}

export type StudioExport = {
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

type Selection =
  | { kind: 'template'; templateId: string; version: number }
  | { kind: 'task'; taskId: string; itemKey: string }
  | { kind: 'history'; clipId: string; version: number }
  | { kind: 'reference'; entryId: string }
type FileLink = {
  entryId: string
  kind: 'source' | 'guide' | 'preview' | 'poster'
  assetId: string
  versionId: string
}
export type BookGallery = { projectId: string; selection: Selection | null; files: FileLink[] }
type GallerySummary = {
  labels: string[]
  styles: { id: string; name: string; canPreview: boolean }[]
  snapshotHash?: string
}
export type StudioDraft = {
  id: string
  ideaId: string
  title: string
  category: string
  script: string
  pageRefs: number[]
  referenceIds: string[]
  adaptation: string
  tags: string[]
  generator: string
  date: string
  created: string
  revision: number
  stage: string
  audio: StudioAudio | null
  locked: StudioLock | null
  layoutVersion: string | null
  scenes: StudioScene[]
  layouts: StudioLayout[]
  approved: StudioApproval | null
  exports: StudioExport[]
  gallery?: BookGallery | null
  gallerySummary?: GallerySummary
  styleIds: string[]
  referenceVideo: Reference.StudioReferenceVideo | null
  referenceProjectId?: string
  alignmentNotice: string | null
}

type StudioBookPage = {
  page: number
  excerpt: string
  rotation: number
  orientation: string
  width: number
  height: number
}

export type StudioBookDetail = {
  references?: Reference.StudioReference[]
  id: string
  title: string
  author: string
  version: number
  pageCount: number
  created: string
  updated: string
  originalName: string
  keywords: string[]
  pages: StudioBookPage[]
  ideas: StudioIdea[]
  drafts: StudioDraft[]
  activeDraft: string | null
  coverPage?: number
}

export type StudioBookSummary = {
  id: string
  title: string
  author: string
  version: number
  pageCount: number
  coverPage: number
  created?: string
}

export const STUDIO_CATEGORIES = [
  { value: 'code', label: '纯代码动画' },
  { value: 'mixed', label: '代码动画＋实拍' },
  { value: 'live', label: '纯实拍' },
  { value: 'pages', label: '配音＋书页展示' },
] as const

class BookStudioApiError extends Error {
  override readonly name = 'BookStudioApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function bookStudioBasePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/books`
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'BOOK_STUDIO_REQUEST_FAILED'
    throw new BookStudioApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new BookStudioApiError('BOOK_STUDIO_RESPONSE_INVALID', fallback, response.status)
  return payload
}

function parseDetail(payload: JsonRecord, fallback: string): StudioBookDetail {
  const book = payload.book
  if (
    typeof book !== 'object' ||
    book === null ||
    Array.isArray(book) ||
    !Array.isArray((book as JsonRecord).pages) ||
    !Array.isArray((book as JsonRecord).ideas) ||
    !Array.isArray((book as JsonRecord).drafts)
  ) {
    throw new BookStudioApiError('BOOK_STUDIO_RESPONSE_INVALID', fallback, 502)
  }
  return book as unknown as StudioBookDetail
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function bookPath(base: string, bookId: string, suffix = ''): string {
  return `${base}/${encodeURIComponent(bookId)}${suffix}`
}

export async function listStudioBooks(base: string): Promise<StudioBookSummary[]> {
  const payload = await requestObject(base, undefined, '图书列表加载失败')
  if (!Array.isArray(payload.books)) {
    throw new BookStudioApiError('BOOK_STUDIO_RESPONSE_INVALID', '图书列表响应无效', 502)
  }
  return payload.books as StudioBookSummary[]
}

export async function importStudioPdf(
  base: string,
  bytes: Blob | ArrayBuffer,
  fileName: string,
): Promise<StudioBookDetail> {
  const payload = await requestObject(
    base,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/pdf',
        'X-Filename': encodeURIComponent(fileName),
      },
      body: bytes,
    },
    'PDF 导入失败',
  )
  return parseDetail(payload, 'PDF 导入响应无效')
}

export async function openStudioBook(base: string, bookId: string): Promise<StudioBookDetail> {
  const payload = await requestObject(bookPath(base, bookId), undefined, '图书详情加载失败')
  return parseDetail(payload, '图书详情响应无效')
}

async function mutateBook(
  base: string,
  bookId: string,
  suffix: string,
  init: RequestInit,
  fallback: string,
): Promise<StudioBookDetail> {
  const payload = await requestObject(bookPath(base, bookId, suffix), init, fallback)
  return parseDetail(payload, '图书工作室响应无效')
}

export const registerStudioReference = (base: string, bookId: string, body: Reference.StudioReferenceInput) =>
  mutateBook(base, bookId, '/references', jsonInit('POST', body), '选题参考登记失败')

export function generateStudioIdeas(
  base: string,
  bookId: string,
  body: { mode: 'local' } | { mode: 'ai'; profileKey?: string; idempotencyKey?: string },
): Promise<StudioBookDetail> {
  return mutateBook(base, bookId, '/ideas', jsonInit('POST', body), '生成稿件失败')
}

export function selectStudioIdea(base: string, bookId: string, ideaId: string): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    '/ideas/' + encodeURIComponent(ideaId) + '/select',
    jsonInit('POST', { idea: ideaId }),
    '选择稿件失败',
  )
}

export function updateStudioDraft(
  base: string,
  bookId: string,
  draftId: string,
  body: Record<string, unknown>,
): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}`,
    jsonInit('PATCH', body),
    '保存文案失败',
  )
}

export function uploadStudioAudio(
  base: string,
  bookId: string,
  draftId: string,
  input: { revision: number; bytes: Blob | ArrayBuffer; fileName: string; contentType: string },
): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}/audio?revision=${input.revision}`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': input.contentType || 'application/octet-stream',
        'X-Filename': encodeURIComponent(input.fileName),
      },
      body: input.bytes,
    },
    '上传配音失败',
  )
}

export function lockStudioDraft(base: string, bookId: string, draftId: string): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}/lock`,
    jsonInit('POST', {}),
    '锁定配音与字幕失败',
  )
}

export function generateStudioLayouts(
  base: string,
  bookId: string,
  draftId: string,
): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}/layouts`,
    jsonInit('POST', {}),
    '生成排版预览失败',
  )
}

export function approveStudioDraft(
  base: string,
  bookId: string,
  draftId: string,
  revision: number,
  option: number,
): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}/approve`,
    jsonInit('POST', { revision, option }),
    '确认排版失败',
  )
}

export function finalizeStudioDraft(
  base: string,
  bookId: string,
  draftId: string,
): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}/final`,
    jsonInit('POST', {}),
    '渲染成片失败',
  )
}

export function oneClickStudioDraft(
  base: string,
  bookId: string,
  draftId: string,
): Promise<StudioBookDetail> {
  return mutateBook(
    base,
    bookId,
    `/drafts/${encodeURIComponent(draftId)}/one-click`,
    jsonInit('POST', {}),
    '一键出片失败',
  )
}
