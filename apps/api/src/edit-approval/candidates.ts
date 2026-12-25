import { LAYOUT_OPTIONS, layoutOptionOf } from '../reference-proposals/layouts.ts'
import type { LayoutOption, ReferenceInterval } from '../reference-proposals/types.ts'
import { digestOf } from './digest.ts'
import { EditApprovalError } from './errors.ts'
import type {
  EditApprovalState,
  EditCandidate,
  FrameCandidate,
  LayoutCandidate,
  LayoutSeed,
  ReferenceFrameRef,
  SampleRange,
  EditTimeline,
} from './types.ts'

const MAX_LAYOUT_ROUNDS = 2
const SLOTS: readonly ('A' | 'B' | 'C')[] = ['A', 'B', 'C']

export type CandidateSet = {
  candidates: EditCandidate[]
  seen: string[]
  layoutRound: number
}

export function sampleRangeOf(timeline: EditTimeline): SampleRange {
  return {
    startSeconds: 0,
    endSeconds: timeline.durationSeconds,
    startFrame: 0,
    endFrame: timeline.frames,
  }
}

function variantPalette(palette: string[], round: number): string[] {
  if (round === 0) return [...palette]
  const shift = round % palette.length
  if (shift !== 0) return [...palette.slice(shift), ...palette.slice(0, shift)]
  return [...palette].reverse()
}

function layoutSource(option: LayoutOption, seed: LayoutSeed): LayoutOption {
  if (option.key !== seed.layoutKey) return option
  return {
    ...option,
    palette: seed.palette,
    typography: seed.typography,
    motionNotes: seed.motionNotes,
  }
}

function layoutCandidate(
  option: LayoutOption,
  seed: LayoutSeed,
  slot: 'A' | 'B' | 'C',
  round: number,
): LayoutCandidate {
  const source = layoutSource(option, seed)
  const palette = variantPalette(source.palette, round)
  const name = round === 0 ? option.name : `${option.name} · 变体 ${round + 1}`
  const id = digestOf({
    mode: 'layout',
    layoutKey: option.key,
    palette,
    typography: source.typography,
    motionNotes: source.motionNotes,
    variant: round,
  })
  return {
    kind: 'layout',
    id,
    slot,
    layoutKey: option.key,
    name,
    family: source.family,
    description: source.description,
    palette,
    typography: source.typography,
    motionNotes: [...source.motionNotes],
    variant: round,
  }
}

function layoutCandidates(seed: LayoutSeed, round: number): LayoutCandidate[] {
  if (!layoutOptionOf(seed.layoutKey)) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '排版种子不合法')
  }
  return LAYOUT_OPTIONS.map((option, index) => layoutCandidate(option, seed, SLOTS[index] ?? 'C', round))
}

export function frameCandidateOf(frame: ReferenceFrameRef, range: ReferenceInterval): FrameCandidate {
  const candidateRange = { startSeconds: range.startSeconds, endSeconds: range.endSeconds }
  return {
    kind: 'frame',
    id: digestOf({
      mode: 'frame',
      index: frame.index,
      versionId: frame.versionId,
      fileName: frame.fileName,
      sha256: frame.sha256,
      range: candidateRange,
    }),
    index: frame.index,
    fraction: frame.fraction,
    requestedSeconds: frame.requestedSeconds,
    pointSeconds: frame.pointSeconds,
    actualSeconds: frame.actualSeconds,
    versionId: frame.versionId,
    fileName: frame.fileName,
    sha256: frame.sha256,
    byteSize: frame.byteSize,
    width: frame.width,
    height: frame.height,
    range: candidateRange,
  }
}

function indexCombinations(count: number): number[][] {
  const result: number[][] = []
  for (let first = 0; first < count - 2; first += 1) {
    for (let second = first + 1; second < count - 1; second += 1) {
      for (let third = second + 1; third < count; third += 1) {
        result.push([first, second, third])
      }
    }
  }
  return result
}

function referenceCandidatesFor(
  frames: ReferenceFrameRef[],
  interval: ReferenceInterval,
  indices: number[],
): FrameCandidate[] | null {
  const picked: FrameCandidate[] = []
  for (const index of indices) {
    const frame = frames[index]
    if (!frame) return null
    picked.push(frameCandidateOf(frame, interval))
  }
  return picked
}

function comboDigest(candidates: FrameCandidate[]): string {
  return digestOf(candidates.map((candidate) => candidate.id))
}

function initialLayouts(seed: LayoutSeed): CandidateSet {
  const candidates = layoutCandidates(seed, 0)
  return { candidates, seen: candidates.map((entry) => entry.id), layoutRound: 0 }
}

function initialReference(frames: ReferenceFrameRef[], interval: ReferenceInterval): CandidateSet {
  if (frames.length < 3) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '参考模式至少需要 3 个关键帧')
  }
  const candidates = referenceCandidatesFor(frames, interval, [0, 1, 2])
  if (!candidates) throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '参考关键帧不可用')
  return { candidates, seen: [comboDigest(candidates)], layoutRound: 0 }
}

export function initialCandidates(
  mode: 'layouts' | 'reference',
  layoutSeed: LayoutSeed | null,
  referenceFrames: ReferenceFrameRef[],
  interval: ReferenceInterval | null,
): CandidateSet {
  if (mode === 'layouts') {
    if (!layoutSeed) throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '缺少排版种子')
    return initialLayouts(layoutSeed)
  }
  if (!interval) throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '缺少参考片分析区间')
  return initialReference(referenceFrames, interval)
}

function nextLayoutSet(state: EditApprovalState): CandidateSet | null {
  const seed = state.layoutSeed
  if (!seed) return null
  for (let round = state.layoutRound + 1; round <= MAX_LAYOUT_ROUNDS; round += 1) {
    const candidates = layoutCandidates(seed, round)
    const ids = candidates.map((entry) => entry.id)
    const fresh = ids.every((id) => !state.seen.includes(id))
    if (fresh && new Set(ids).size === candidates.length) {
      return { candidates, seen: [...state.seen, ...ids], layoutRound: round }
    }
  }
  return null
}

function nextReferenceSet(state: EditApprovalState): CandidateSet | null {
  const interval = state.binding.referenceInterval
  if (!interval) return null
  for (const indices of indexCombinations(state.referenceFrames.length)) {
    const candidates = referenceCandidatesFor(state.referenceFrames, interval, indices)
    if (!candidates) continue
    const digest = comboDigest(candidates)
    if (state.seen.includes(digest)) continue
    return { candidates, seen: [...state.seen, digest], layoutRound: state.layoutRound }
  }
  return null
}

export function nextCandidates(state: EditApprovalState): CandidateSet {
  const next = state.screenshotMode === 'layouts' ? nextLayoutSet(state) : nextReferenceSet(state)
  if (!next) {
    const message =
      state.screenshotMode === 'layouts'
        ? '已没有未查看过的排版方案，请更换版本或素材。'
        : '已没有未查看过的关键帧组合，请更换版本或参考片。'
    throw new EditApprovalError('EDIT_APPROVAL_RECHOOSE_EXHAUSTED', message)
  }
  return next
}
