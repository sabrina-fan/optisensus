import {
  fetchNarrationRoundReadGrant,
  fetchNarrationRoundRecord,
} from '../../../../../../lib/narration-round-client.ts'
import type { JmRoundDownload, JmRoundHistory } from '../../../../../../lib/narration-round-types.ts'

export type PreparedRoundDownload = { blob: Blob; fileName: string }

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function prepareRoundRecordDownload(input: {
  workspaceId: string
  projectId: string
  taskId: string
  round: JmRoundHistory
}): Promise<PreparedRoundDownload> {
  const result = await fetchNarrationRoundRecord(
    input.workspaceId,
    input.projectId,
    input.taskId,
    input.round.roundKey,
  )
  return {
    blob: new Blob([JSON.stringify(result.record, null, 2)], { type: 'application/json' }),
    fileName: result.fileName,
  }
}

function fallbackMediaName(round: JmRoundHistory, download: JmRoundDownload): string {
  if (download.kind === 'full_video') return `${round.name}-第${round.roundNumber}轮-完整视频.mp4`
  return `${round.name}-第${round.roundNumber}轮-第${download.segmentIndex ?? 1}段.mp4`
}

export async function prepareRoundMediaDownload(input: {
  workspaceId: string
  projectId: string
  taskId: string
  round: JmRoundHistory
  download: JmRoundDownload
}): Promise<PreparedRoundDownload> {
  const { download } = input
  if (download.kind !== 'full_video' && download.kind !== 'segment') {
    throw new Error('下载类型无效')
  }
  const grant = await fetchNarrationRoundReadGrant(
    input.workspaceId,
    input.projectId,
    input.taskId,
    input.round.roundKey,
    {
      kind: download.kind,
      ...(download.kind === 'segment' ? { segment_index: download.segmentIndex } : {}),
      purpose: 'transfer',
    },
  )
  const response = await fetch(grant.url, { method: grant.method })
  if (!response.ok) throw new Error('历史媒体下载失败，请稍后重试')
  const fileName = download.fileName ?? fallbackMediaName(input.round, download)
  return { blob: await response.blob(), fileName }
}
