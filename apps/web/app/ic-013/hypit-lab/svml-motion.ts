import type { PreviewPose } from './svml-types.ts'

function resolvePoseFrame(at: string, totalFrames: number): number {
  if (at === 'start') return 0
  if (at === 'end') return totalFrames
  if (at.startsWith('end-')) return totalFrames - Number(at.slice(4, -1))
  return Number(at.slice(0, -1))
}

export function motionStateAt(
  poses: readonly PreviewPose[],
  frameIndex: number,
  totalFrames: number,
): { y: number; opacity: number } {
  const resolved = poses
    .map((pose) => ({ frame: resolvePoseFrame(pose.at, totalFrames), y: pose.y, opacity: pose.opacity }))
    .sort((left, right) => left.frame - right.frame)
  const first = resolved[0]
  const last = resolved.at(-1)
  if (first === undefined || last === undefined) return { y: 0, opacity: 1 }
  if (frameIndex <= first.frame) return { y: first.y, opacity: first.opacity }
  if (frameIndex >= last.frame) return { y: last.y, opacity: last.opacity }
  for (let index = 1; index < resolved.length; index += 1) {
    const previous = resolved[index - 1]
    const next = resolved[index]
    if (previous === undefined || next === undefined || frameIndex > next.frame) continue
    const span = next.frame - previous.frame
    const ratio = span === 0 ? 1 : (frameIndex - previous.frame) / span
    return {
      y: previous.y + (next.y - previous.y) * ratio,
      opacity: previous.opacity + (next.opacity - previous.opacity) * ratio,
    }
  }
  return { y: last.y, opacity: last.opacity }
}
