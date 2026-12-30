import { issueSegmentTransferGrant } from './jm-review-client.ts'
import { issueFinalCompositionReadGrant } from './jm-final-client.ts'
import { fetchNarrationRoundReadGrant, fetchNarrationRoundRecord } from './narration-round-client.ts'
import type { JmRoundDownload, JmRoundHistory } from './narration-round-types.ts'

export type PreparedRoundDownload = { blob: Blob; fileName: string }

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

type DownloadTarget = { workspaceId: string; projectId: string; taskId: string }

async function fetchGrantBlob(url: string, method: string): Promise<Blob> {
  const response = await fetch(url, { method, cache: 'no-store' })
  if (!response.ok) throw new Error(`成片文件下载失败（${response.status}）`)
  return response.blob()
}

export async function downloadFinalComposition(target: DownloadTarget, compositionId: string) {
  const grant = await issueFinalCompositionReadGrant(
    target.workspaceId,
    target.projectId,
    target.taskId,
    compositionId,
    'transfer',
  )
  return fetchGrantBlob(grant.url, 'GET')
}

export async function downloadSegmentArchive(
  target: DownloadTarget,
  segmentIndex: number,
  versionNumber: number | null,
): Promise<{ blob: Blob; fileName: string }> {
  const grant = await issueSegmentTransferGrant(
    target.workspaceId,
    target.projectId,
    target.taskId,
    segmentIndex - 1,
  )
  return {
    blob: await fetchGrantBlob(grant.url, grant.method),
    fileName: `segment-${segmentIndex}-v${versionNumber ?? 'current'}.mp4`,
  }
}
