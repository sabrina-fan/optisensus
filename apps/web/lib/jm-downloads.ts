import { issueSegmentTransferGrant } from './jm-review-client.ts'
import {
  downloadSession,
  fetchGrantBlob,
  type DownloadTarget,
  type ExpectedMedia,
} from './jm-download-media.ts'
import {
  roundMediaDetails,
  selectedVersion,
  validRoundMedia,
  type SegmentTarget,
} from './jm-download-selection.ts'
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

export async function prepareRoundMediaDownload(input: {
  workspaceId: string
  projectId: string
  taskId: string
  round: JmRoundHistory
  download: JmRoundDownload
}): Promise<PreparedRoundDownload> {
  const download = validRoundMedia(input)
  const ensureCurrent = downloadSession(input)
  const { expected, fileName } = roundMediaDetails(input)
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
  return { blob: await fetchGrantBlob(grant, ensureCurrent, expected), fileName }
}

export async function downloadFinalComposition(
  target: DownloadTarget,
  compositionId: string,
  expected?: ExpectedMedia,
) {
  if (!compositionId?.trim() || compositionId === '.' || compositionId === '..')
    throw new Error('成片编号无效')
  const ensureCurrent = downloadSession(target)
  const output = expected && { ...expected }
  const grant = await issueFinalCompositionReadGrant(
    target.workspaceId,
    target.projectId,
    target.taskId,
    compositionId,
    'transfer',
  )
  return fetchGrantBlob(grant, ensureCurrent, output)
}

export async function downloadSegmentArchive(
  target: SegmentTarget,
  segmentIndex: number,
  versionNumber: number | null,
): Promise<{ blob: Blob; fileName: string }> {
  const selected = selectedVersion(target, segmentIndex, versionNumber)
  const ensureCurrent = downloadSession(target)
  const grant = await issueSegmentTransferGrant(
    target.workspaceId,
    target.projectId,
    target.taskId,
    segmentIndex - 1,
    selected?.versionId,
  )
  return {
    blob: await fetchGrantBlob(grant, ensureCurrent, selected?.media),
    fileName: `segment-${segmentIndex}-v${versionNumber ?? 'current'}.mp4`,
  }
}
