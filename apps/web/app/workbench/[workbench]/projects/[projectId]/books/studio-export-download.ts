import { openStudioBook, type StudioExport } from '../../../../../../lib/book-studio-client.ts'
import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { sha256OfBlob } from '../../../../../../lib/upload-stream.ts'
import { sessionAccountKey } from '../../../../../../lib/workbench-session-identity.ts'
import { triggerDeliveryDownload } from '../../../../../../lib/editor-delivery-client.ts'

export type FilmScope = { base: string; bookId: string; draftId: string }
export type DownloadKind = 'film' | 'srt' | 'project'

export async function readExport({ base, bookId, draftId }: FilmScope, entry: StudioExport) {
  const book = await openStudioBook(base, bookId)
  if (book.id !== bookId) return
  const draft = book.drafts.find((item) => item.id === draftId)
  return draft?.exports.find(
    (item) =>
      item.id === entry.id &&
      item.revision === entry.revision &&
      item.filmVersionId === entry.filmVersionId &&
      item.sha256 === entry.sha256,
  )
}

function artifact(entry: StudioExport, kind: DownloadKind) {
  const metadata = asRecord(entry)
  if (kind === 'srt')
    return { name: entry.srt, url: entry.srtUrl, version: entry.srtVersionId, hash: metadata?.srtSha256 }
  if (kind === 'project')
    return {
      name: entry.project,
      url: entry.projectUrl,
      version: entry.zipVersionId,
      hash: metadata?.zipSha256,
    }
  return { name: entry.file, url: entry.playbackUrl, version: entry.filmVersionId, hash: entry.sha256 }
}

function verifiedArtifact(entry: StudioExport, current: StudioExport, kind: DownloadKind) {
  const expected = artifact(entry, kind)
  const file = artifact(current, kind)
  if (
    !file.url ||
    !file.version ||
    file.version !== expected.version ||
    file.hash !== expected.hash ||
    file.name !== expected.name ||
    typeof file.hash !== 'string'
  )
    throw new Error('文件版本不匹配')
  return { url: file.url, name: file.name, hash: file.hash }
}

async function sameAccount(key: string, signal: AbortSignal) {
  const response = await fetch('/api/auth/get-session', { cache: 'no-store', signal })
  const id = asRecord((await readJsonRecord(response))?.user)?.id
  return response.ok && typeof id === 'string' && sessionAccountKey(id) === key
}

export async function downloadExport(
  scope: FilmScope,
  entry: StudioExport,
  kind: DownloadKind,
  account: string,
  signal: AbortSignal,
) {
  const current = await readExport(scope, entry)
  if (!current) throw new Error('成片已变更')
  const file = verifiedArtifact(entry, current, kind)
  const response = await fetch(file.url, { cache: 'no-store', credentials: 'omit', signal })
  if (!response.ok) throw new Error('文件获取失败')
  const blob = await response.blob()
  if ((await sha256OfBlob(blob)) !== file.hash) throw new Error('文件校验失败')
  // 下载期间可能在另一标签页切换账号。保存到本机前再次核对页面归属。
  if (!(await sameAccount(account, signal))) throw new Error('登录账号已变更')
  signal.throwIfAborted()
  triggerDeliveryDownload(blob, file.name)
}
