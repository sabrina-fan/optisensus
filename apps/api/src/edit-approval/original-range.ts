import { EditApprovalError } from './errors.ts'
import type { EditTimeline } from './types.ts'
import type { OriginalInput } from './input.ts'

export function invalidOriginal(): never {
  throw new EditApprovalError(
    'EDIT_ORIGINAL_INVALID',
    '原片须为含原声音轨的受控 MP4，满 12 秒须选择完整的 8–12 秒代表段',
  )
}

export function originalRange(timeline: EditTimeline, range: OriginalInput['range']) {
  const { fps, frames, durationSeconds } = timeline
  if (durationSeconds < 12) {
    if (range) invalidOriginal()
    return { startFrame: 0, endFrame: frames, startSeconds: 0, endSeconds: durationSeconds }
  }
  if (!range) invalidOriginal()
  const startFrame = Math.round(range.startSeconds * fps)
  const endFrame = Math.round(range.endSeconds * fps)
  const length = (endFrame - startFrame) / fps
  if (!(startFrame >= 0 && endFrame <= frames && length >= 8 && length <= 12)) invalidOriginal()
  if (
    Math.abs(startFrame - range.startSeconds * fps) > 1e-6 ||
    Math.abs(endFrame - range.endSeconds * fps) > 1e-6
  )
    invalidOriginal()
  return { startFrame, endFrame, startSeconds: startFrame / fps, endSeconds: endFrame / fps }
}
