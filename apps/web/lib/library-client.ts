import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type {
  LibraryComparison,
  LibraryItem,
  LibraryJob,
  LibraryOptions,
  SelectionSceneInput,
  SelectedLocalFile,
} from './library-types.ts'

export const DEFAULT_LIBRARY_OPTIONS: LibraryOptions = {
  categories: [
    { key: 'hook', label: '开场' },
    { key: 'flip', label: '翻书' },
    { key: 'page', label: '内页' },
    { key: 'cover', label: '封面' },
    { key: 'cat', label: '猫咪' },
    { key: 'dog', label: '狗狗' },
    { key: 'phone', label: '手机' },
    { key: 'keys', label: '键盘' },
    { key: 'camera', label: '拍摄' },
  ],
  purposes: [
    { key: 'footage', label: '自动选镜' },
    { key: 'material', label: '项目素材' },
    { key: 'cover', label: '封面' },
    { key: 'page', label: '内页' },
  ],
}

export function libraryBasePath(workspaceId: string, projectId: string): string {
  return `/api/cy/library/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/library`
}

async function sha256File(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function relativePathOf(file: File): string {
  const withPath = file as File & { webkitRelativePath?: string }
  return (withPath.webkitRelativePath || file.name).replaceAll('\\', '/')
}

function hiddenPath(path: string): boolean {
  return path
    .split('/')
    .filter((part) => part.length > 0)
    .some((part) => part.startsWith('.') || part.startsWith('~') || part.startsWith('$'))
}

export async function buildLocalManifest(files: readonly File[]): Promise<SelectedLocalFile[]> {
  const result: SelectedLocalFile[] = []
  for (const file of files) {
    const relativePath = relativePathOf(file)
    result.push({
      relativePath,
      size: file.size,
      sha256: await sha256File(file),
      hidden: hiddenPath(relativePath),
      file,
    })
  }
  return result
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
  if (!response.ok) throw new Error(safeErrorMessage(payload, fallback))
  if (!payload) throw new Error(fallback)
  return payload
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export async function listLibraryItems(
  base: string,
): Promise<{ items: LibraryItem[]; options: LibraryOptions }> {
  const payload = await requestObject(`${base}/items`, undefined, '素材列表加载失败')
  const items = Array.isArray(payload.items) ? (payload.items as LibraryItem[]) : []
  const rawOptions = payload.options as Partial<LibraryOptions> | undefined
  const options: LibraryOptions = {
    categories:
      Array.isArray(rawOptions?.categories) && rawOptions.categories.length > 0
        ? rawOptions.categories
        : DEFAULT_LIBRARY_OPTIONS.categories,
    purposes:
      Array.isArray(rawOptions?.purposes) && rawOptions.purposes.length > 0
        ? rawOptions.purposes
        : DEFAULT_LIBRARY_OPTIONS.purposes,
  }
  return { items, options }
}

export async function compareLibraryFiles(
  base: string,
  files: readonly SelectedLocalFile[],
): Promise<LibraryComparison> {
  const body = {
    files: files.map((entry) => ({
      relativePath: entry.relativePath,
      size: entry.size,
      sha256: entry.sha256,
      hidden: entry.hidden,
    })),
  }
  const payload = await requestObject(`${base}/selection/compare`, postJson(body), '目录比对失败')
  const comparison = payload.comparison as LibraryComparison | undefined
  if (!comparison || typeof comparison !== 'object') throw new Error('目录比对响应异常')
  return comparison
}

export async function uploadLibraryFile(
  base: string,
  input: {
    file: SelectedLocalFile
    category: string
    purpose: string
    bookId: string | null
  },
): Promise<{ uploaded: boolean; replaced: boolean; item: LibraryItem }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': input.file.file.type || 'application/octet-stream',
    'X-Library-Path': encodeURIComponent(input.file.relativePath),
    'X-Library-Category': input.category,
    'X-Library-Purpose': input.purpose,
    'X-Library-Expected-Sha256': input.file.sha256,
  }
  if (input.bookId) headers['X-Library-Book-Id'] = input.bookId
  const payload = await requestObject(
    `${base}/items`,
    { method: 'POST', headers, body: input.file.file },
    '素材上传失败',
  )
  return {
    uploaded: payload.uploaded === true,
    replaced: payload.replaced === true,
    item: payload.item as LibraryItem,
  }
}

export async function deleteLibraryItem(base: string, itemId: string): Promise<void> {
  await requestObject(
    `${base}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE', headers: { Accept: 'application/json' } },
    '删除素材失败',
  )
}

export async function prepareLibrarySelection(
  base: string,
  input: {
    bookId: string
    fps: number
    scenes: SelectionSceneInput[]
    batchId: string
    purpose: string
  },
): Promise<LibraryJob | null> {
  const body = {
    bookId: input.bookId,
    fps: input.fps,
    scenes: input.scenes,
    batchId: input.batchId,
    purpose: input.purpose,
  }
  const payload = await requestObject(`${base}/selection/prepare`, postJson(body), '自动选镜失败')
  const job = payload.job
  return job && typeof job === 'object' ? (job as LibraryJob) : null
}

export async function transitionLibraryJob(
  base: string,
  jobId: string,
  action: 'commit' | 'cancel',
): Promise<LibraryJob> {
  const payload = await requestObject(
    `${base}/selection/jobs/${encodeURIComponent(jobId)}/${action}`,
    postJson({}),
    action === 'commit' ? '提交选镜失败' : '取消预留失败',
  )
  const job = payload.job as LibraryJob | undefined
  if (!job || typeof job !== 'object') throw new Error('选镜任务响应异常')
  return job
}
