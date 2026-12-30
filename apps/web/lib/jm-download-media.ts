import { captureNarrationAccess } from './narration-access.ts'
import { narrationProjectPath } from './narration-client.ts'
import { sha256OfBlob } from './upload-stream.ts'

export type DownloadTarget = {
  workspaceId: string
  projectId: string
  taskId: string
  isCurrent?: () => boolean
}

export type ExpectedMedia = { versionId?: string; byteSize: number | null; sha256: string | null }

export function positive(n: number | undefined | null) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0
}

function validTarget(target: DownloadTarget) {
  return [target.workspaceId, target.projectId, target.taskId].every(
    (id) => typeof id === 'string' && id.trim() && id !== '.' && id !== '..',
  )
}

export function downloadSession(target: DownloadTarget) {
  if (!validTarget(target)) throw new Error('下载目标无效')
  const ensure = captureNarrationAccess(narrationProjectPath(target.workspaceId, target.projectId))
  function check() {
    ensure()
    if (target.isCurrent && !target.isCurrent()) throw new Error('任务已切换')
  }
  check()
  return check
}

async function fetchMedia(url: string) {
  return fetch(url, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
}

async function matchesMedia(blob: Blob, expected?: ExpectedMedia | null) {
  if (!blob.size) return false
  if (expected?.byteSize != null && blob.size !== expected.byteSize) return false
  if (expected?.sha256 == null) return true
  return (await sha256OfBlob(blob)) === expected.sha256.toLowerCase()
}

export async function fetchGrantBlob(
  grant: { url: string; versionId: string },
  ensureCurrent: () => void,
  expected?: ExpectedMedia | null,
): Promise<Blob> {
  ensureCurrent()
  if (expected?.versionId !== undefined && grant.versionId !== expected.versionId)
    throw new Error('媒体授权与所选版本不一致')
  const response = await fetchMedia(grant.url)
  if (response.status !== 200 || response.redirected)
    throw new Error(`成片文件下载失败（${response.status}）`)
  const blob = await response.blob()
  if (!(await matchesMedia(blob, expected))) throw new Error('文件与所选版本不一致')
  ensureCurrent()
  return blob
}
