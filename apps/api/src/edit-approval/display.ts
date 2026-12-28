import { captionFade } from '../render/card-motion.ts'
import type { EditApprovalState } from './types.ts'
import type { LayoutKey } from '../reference-proposals/types.ts'
import { EditApprovalError } from './errors.ts'

type Span = { start: number; end: number }
type Window = Span & {
  manual?: number | undefined
  proposal?: number | undefined
  stable?: Span[] | undefined
}
function within(frame: number | undefined, range: Span): frame is number {
  return frame !== undefined && Number.isSafeInteger(frame) && frame >= range.start && frame < range.end
}
const middle = (range: Span) => Math.floor((range.start + range.end) / 2)
// All ranges are zero-based, end-exclusive. Only intervals with settled titles and subjects qualify.
export function displayFrame(input: Window) {
  if (input.manual !== undefined) {
    if (!within(input.manual, input))
      throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '手选帧超出当前片段，请重新选择')
    return { frame: input.manual, reason: '手选' }
  }
  if (within(input.proposal, input)) return { frame: input.proposal, reason: '方案指定' }
  const stable = input.stable
    ?.map((r) => ({ start: Math.max(r.start, input.start), end: Math.min(r.end, input.end) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start)[0]
  const center = middle(input)
  if (!stable) return { frame: center, reason: '区间中点' }
  return { frame: within(center, stable) ? center : middle(stable), reason: '稳定画面' }
}
function settled(key: LayoutKey, frames: number) {
  return { start: Math.ceil((frames - 1) * captionFade[key].end), end: frames }
}

const slots = ['A', 'B', 'C'] as const

function ranges(state: EditApprovalState) {
  const { frames, fps } = state.timeline
  const { startFrame: start, endFrame: end } = state.sampleRange
  if (!Number.isSafeInteger(fps) || fps <= 0 || start < 0 || end > frames || end <= start) return []
  if (state.screenshotMode === 'layouts') return slots.map(() => ({ start, end }))
  return referenceRanges(state, { start, end })
}

function referenceRanges(state: EditApprovalState, { start, end }: Span) {
  const { frames } = state.timeline
  const nodes = state.candidates.filter((c) => c.kind === 'frame').sort((a, b) => a.fraction - b.fraction)
  if (nodes.length !== 3 || end - start < 3 || !state.binding.referencePalette) return []

  // Reference fractions locate narration nodes, not cuts in the rendered animation.
  // Partition the settled span and keep the leading transition available for explicit picks.
  const ready = Math.max(start, settled(state.binding.proposalLayoutKey, frames).start)
  const origin = end - ready >= 3 ? ready : start
  const split = (i: number) =>
    origin + Math.round(((nodes[i]!.fraction + nodes[i + 1]!.fraction) * (end - origin)) / 2)
  // Older flows may have a saved B or C before the new cut. Keep those frames in their original slots.
  const lastLimit = Math.min(end - 1, state.manualFrames?.C ?? end - 1)
  const firstLimit = Math.min(lastLimit - 1, state.manualFrames?.B ?? lastLimit - 1)
  if (firstLimit <= start)
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '手选帧超出当前片段，请重新选择')
  const first = Math.min(firstLimit, Math.max(origin + 1, split(0)))
  const last = Math.min(lastLimit, Math.max(first + 1, split(1)))
  return [
    { start, end: first },
    { start: first, end: last },
    { start: last, end },
  ]
}
export function displayChoices(state: EditApprovalState) {
  const { frames, fps } = state.timeline
  return ranges(state).map((range, i) => {
    const slot = slots[i]!
    const candidate = state.candidates.find((c) => c.kind === 'layout' && c.slot === slot)
    const layout = candidate?.kind === 'layout' ? candidate : null
    const key = layout?.layoutKey ?? state.binding.proposalLayoutKey
    const proposal = key === state.binding.proposalLayoutKey ? state.binding.proposalFrame : undefined
    const choice = displayFrame({
      ...range,
      manual: state.manualFrames?.[slot],
      proposal,
      stable: [settled(key, frames)],
    })
    return { ...choice, ...range, slot, fps, name: layout?.name ?? '讲解节点 ' + (i + 1) }
  })
}
