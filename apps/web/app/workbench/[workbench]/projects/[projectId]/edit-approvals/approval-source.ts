import type { EditorRevisionSummary } from '../../../../../../lib/editor-types.ts'
import type { EditOriginalInput, EditReferenceInterval } from '../../../../../../lib/edit-approval-types.ts'

export type Source = Pick<EditOriginalInput, 'assetId' | 'versionId'>
export type Clock = { frames: number; fps: number }
function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0
}

function confirmedCut(row: EditorRevisionSummary) {
  const trim = row.pauseTrim
  return (
    trim?.enabled === true &&
    positive(trim.appliedCutCount) &&
    positive(trim.removedFrames) &&
    trim.outputFrameCount === row.frameCount &&
    trim.sourceFrameCount === row.frameCount + trim.removedFrames
  )
}
export function eligible(row: EditorRevisionSummary, source: Source) {
  return (
    row.source?.assetId === source.assetId &&
    row.source.versionId === source.versionId &&
    positive(row.revision) &&
    positive(row.fps) &&
    positive(row.frameCount) &&
    row.replacementCount === 0 &&
    row.audio?.preserved === true &&
    confirmedCut(row)
  )
}

export function segment(
  clock: Clock,
  start: string,
  end: string,
): EditReferenceInterval | string | undefined {
  const { frames, fps } = clock
  if (frames <= 12 * fps) return undefined
  if (!start || !end) return '请选择 8～12 秒的代表段。'
  const first = Number(start) * fps
  const last = Number(end) * fps
  if (![first, last].every((n) => Number.isFinite(n) && Math.abs(n - Math.round(n)) <= 1e-6)) {
    return '代表段起止时间须对齐视频帧。'
  }
  const from = Math.round(first)
  const to = Math.round(last)
  if (from < 0 || to > frames) return '代表段不能超出当前片源。'
  if (to - from < 8 * fps || to - from > 12 * fps) return '代表段须为 8～12 秒。'
  return { startSeconds: from / fps, endSeconds: to / fps }
}
