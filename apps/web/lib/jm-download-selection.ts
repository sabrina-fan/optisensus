import type { JmGenerationArtifact, JmGenerationAttempt } from './jm-generation-types.ts'
import type { JmRoundDownload, JmRoundHistory } from './narration-round-types.ts'
import { positive, type DownloadTarget, type ExpectedMedia } from './jm-download-media.ts'

type SegmentAttempt = Pick<JmGenerationAttempt, 'segmentIndex' | 'versionId' | 'versionNumber' | 'status'> & {
  artifact: Pick<JmGenerationArtifact, 'platformVersionId' | 'digest' | 'byteSize'> | null
}

export type SegmentTarget = DownloadTarget & {
  generation?: { taskId: string; attempts: readonly SegmentAttempt[] } | null
}

function validRoundKey(round: JmRoundHistory) {
  return Boolean(round.roundKey?.trim()) && round.roundKey !== '.' && round.roundKey !== '..'
}

function downloadInRound(round: JmRoundHistory, download: JmRoundDownload) {
  if (!round.downloads) return true
  return round.downloads.some(
    (item) =>
      item.kind === download.kind &&
      item.segmentIndex === download.segmentIndex &&
      item.fileName === download.fileName,
  )
}

export function validRoundMedia(input: {
  round: JmRoundHistory
  download: JmRoundDownload
}): JmRoundDownload & { kind: 'full_video' | 'segment' } {
  const { download, round } = input
  if (!validRoundKey(round)) throw new Error('轮次无效')
  if (download.kind !== 'full_video' && download.kind !== 'segment') throw new Error('下载类型无效')
  if (download.kind === 'segment' ? !positive(download.segmentIndex) : download.segmentIndex !== undefined)
    throw new Error('历史分段编号无效')
  if (!downloadInRound(round, download)) throw new Error('下载项不属于当前轮次')
  return download as JmRoundDownload & { kind: 'full_video' | 'segment' }
}

function fallbackMediaName(round: JmRoundHistory, download: JmRoundDownload): string {
  if (download.kind === 'full_video') return `${round.name}-第${round.roundNumber}轮-完整视频.mp4`
  return `${round.name}-第${round.roundNumber}轮-第${download.segmentIndex ?? 1}段.mp4`
}

export function roundMediaDetails(input: { round: JmRoundHistory; download: JmRoundDownload }): {
  expected: ExpectedMedia | null
  fileName: string
} {
  const { download, round } = input
  const expected = download.kind === 'full_video' && round.output ? { ...round.output } : null
  return { expected, fileName: download.fileName ?? fallbackMediaName(round, download) }
}

function requestedAttempt(target: SegmentTarget, index: number, number: number | null) {
  if (number !== null && !positive(number)) throw new Error('版本号无效')
  const { generation } = target
  // 旧调用未提供生成记录时，服务端只支持读取当前片段，版本号仅为旧文件名提示。
  if (!('generation' in target)) return undefined
  if (!generation || generation.taskId !== target.taskId || number === null) throw new Error('任务版本已变化')
  const matches = generation.attempts.filter(
    (item) => item.status === 'succeeded' && item.segmentIndex === index && item.versionNumber === number,
  )
  const match = matches[0]
  if (matches.length !== 1 || !match) throw new Error('无法核对片段版本')
  return match
}

function validArtifact(
  generation: { attempts: readonly SegmentAttempt[] },
  match: SegmentAttempt,
): NonNullable<SegmentAttempt['artifact']> {
  const artifact = match.artifact
  if (!match.versionId) throw new Error('无法核对片段版本')
  if (generation.attempts.some((other) => other !== match && other.versionId === match.versionId))
    throw new Error('无法核对片段版本')
  if (!artifact || !artifact.platformVersionId.trim() || !positive(artifact.byteSize))
    throw new Error('无法核对片段版本')
  if (!/^[a-f0-9]{64}$/iu.test(artifact.digest)) throw new Error('无法核对片段版本')
  return artifact
}

export function selectedVersion(target: SegmentTarget, index: number, number: number | null) {
  if (!positive(index) || index > 2000) throw new RangeError('片段编号无效')
  const match = requestedAttempt(target, index, number)
  if (!match || !target.generation) return undefined
  const artifact = validArtifact(target.generation, match)
  // 请求使用片段版本 ID，授权回执返回该片段对应的平台素材版本 ID。
  return {
    versionId: match.versionId!,
    media: {
      versionId: artifact.platformVersionId,
      byteSize: artifact.byteSize,
      sha256: artifact.digest,
    },
  }
}
