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
// Matches card-template layoutMotion: index-board finishes the title fade at 50%, stage-dark at 25%.
function settled(key: LayoutKey, frames: number) {
  const progress = { 'index-board': 0.5, 'stage-dark': 0.25, 'atlas-route': 0 }[key]
  return [{ start: Math.ceil((frames - 1) * progress), end: frames }]
}
const slots = ['A', 'B', 'C'] as const
function ranges(state: EditApprovalState) {
  const { frames } = state.timeline
  const full = { start: 0, end: frames }
  if (state.screenshotMode === 'layouts') return slots.map(() => full)
  const nodes = state.candidates.filter((c) => c.kind === 'frame').sort((a, b) => a.fraction - b.fraction)
  if (nodes.length !== 3 || frames < 3 || !state.binding.referencePalette) return []
  const first = Math.max(
    1,
    Math.min(frames - 2, Math.round(((nodes[0]!.fraction + nodes[1]!.fraction) * frames) / 2)),
  )
  const last = Math.max(
    first + 1,
    Math.min(frames - 1, Math.round(((nodes[1]!.fraction + nodes[2]!.fraction) * frames) / 2)),
  )
  return [
    { start: 0, end: first },
    { start: first, end: last },
    { start: last, end: frames },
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
      stable: settled(key, frames),
    })
    return { ...choice, ...range, slot, fps, name: layout?.name ?? '讲解节点 ' + (i + 1) }
  })
}
