import type { AnimationLook } from '../animation/types.ts'
import { EditRevisionError } from './errors.ts'
import type {
  EditAnnotationRecord,
  RecipePatchDiffEntry,
  RecipePatchOperation,
  RevisionRecipeSnapshot,
} from './types.ts'

export type LookRange = { startFrame: number; endFrame: number }
export type LookStage = 'screenshots' | 'sample' | 'final'
function reject(message: string): never {
  throw new EditRevisionError('EDIT_REVISION_PATCH_INVALID', message)
}
export function applyLook(
  base: RevisionRecipeSnapshot,
  operations: readonly RecipePatchOperation[],
  stage?: LookStage,
  range?: LookRange,
) {
  const { startFrame, endFrame } =
    stage === 'sample' && range ? range : { startFrame: 0, endFrame: base.timeline.frames }
  const look = { ...base.look }
  for (const op of operations) {
    if (op.op === 'set_title' || op.op === 'set_timeline' || op.op === 'replace_asset') continue
    if (!stage || stage === 'screenshots') reject('仅样片和成片可调整画面')
    applyChange(look, base, op, stage, { startFrame, endFrame })
  }
  return Object.keys(look).length ? look : undefined
}
const names = {
  faster: '加快',
  slower: '放慢',
  larger: '放大',
  smaller: '缩小',
  cream: '暖白',
  white: '冷白',
  dark: '深色',
}
export function lookDiff(before: AnimationLook | undefined, after: AnimationLook | undefined) {
  const result: RecipePatchDiffEntry[] = []
  if (!after) return result
  styleDiff(before ?? {}, after, result)
  after?.motions?.forEach((m, i) => {
    const previous = before?.motions?.[i]?.speed
    if (m.speed && previous !== m.speed)
      result.push({
        field: 'look.motion.' + i,
        label: '动效 · 第 ' + (m.fromFrame + 1) + '–' + m.toFrame + ' 帧',
        before: previous ? names[previous] : '原速',
        after: names[m.speed],
      })
  })
  after?.illustrations?.forEach((s, i) => {
    if (s.hidden && !before?.illustrations?.[i]?.hidden)
      result.push({
        field: 'look.illustrations.' + i,
        label:
          '插画 ' + s.nodeId + ' / ' + s.instance + ' · 第 ' + (s.fromFrame + 1) + '–' + s.toFrame + ' 帧',
        before: '可见',
        after: '隐藏',
      })
  })
  return result
}

function styleDiff(before: AnimationLook, after: AnimationLook, result: RecipePatchDiffEntry[]) {
  if (after.palette && before.palette !== after.palette)
    result.push({
      field: 'look.palette',
      label: '全段配色',
      before: before.palette ? names[before.palette] : '原配色',
      after: names[after.palette],
    })
  if (after.captions && before.captions !== after.captions)
    result.push({
      field: 'look.captions',
      label: '全段字幕字号',
      before: before.captions ? names[before.captions] : '原字号',
      after: names[after.captions],
    })
}
type Op<K extends RecipePatchOperation['op']> = Extract<RecipePatchOperation, { op: K }>
function hide(look: AnimationLook, stage: LookStage, op: Op<'hide_illustration'>) {
  if (stage !== 'final') reject('请在成片阶段单独隐藏插画')
  const slots = look.illustrations ?? []
  const matches = slots.filter(
    (s) =>
      s.nodeId === op.nodeId &&
      s.instance === op.instance &&
      s.fromFrame === op.fromFrame &&
      s.toFrame === op.toFrame &&
      s.versionId === op.versionId &&
      !s.hidden,
  )
  if (matches.length !== 1) reject('未找到唯一匹配的插画版本，请重新选择')
  return slots.map((s) => (s === matches[0] ? { ...s, hidden: true } : s))
}
function motionWindows(base: RevisionRecipeSnapshot) {
  if (base.look?.motions) return base.look.motions
  return base.effect === 'motion-bar' && base.timeline.frames > 1
    ? [{ fromFrame: 0, toFrame: base.timeline.frames }]
    : []
}
function adjustMotion(
  look: AnimationLook,
  base: RevisionRecipeSnapshot,
  op: Op<'set_motion'>,
  { startFrame, endFrame }: LookRange,
) {
  const fps = base.timeline.fps
  const frame = op.at === null ? null : startFrame + op.at * fps
  const motions = look.motions ?? motionWindows(base)
  const targets = motions.filter(
    (m) => m.fromFrame < endFrame && m.toFrame > startFrame && near(frame, m, endFrame, fps),
  )
  if (!targets.length || (frame !== null && targets.length !== 1))
    reject('请重新标记，附近没有唯一可调的动效')
  return motions.map((m) => (targets.includes(m) ? { ...m, speed: op.value } : m))
}
function near(
  frame: number | null,
  m: { fromFrame: number; toFrame: number },
  endFrame: number,
  fps: number,
) {
  return (
    frame === null ||
    (frame < endFrame && frame >= m.fromFrame - 0.35 * fps && frame <= m.toFrame + 0.35 * fps)
  )
}

function applyChange(
  look: AnimationLook,
  base: RevisionRecipeSnapshot,
  op: Op<'set_captions' | 'set_motion' | 'hide_illustration' | 'set_palette'>,
  stage: LookStage,
  { startFrame, endFrame }: LookRange,
) {
  if (op.op === 'set_captions') {
    if (!look.subtitles?.some((s) => s.fromFrame < endFrame && s.toFrame > startFrame))
      reject('当前视频没有可调整的字幕')
    look.captions = op.value
  } else if (op.op === 'set_motion') {
    look.motions = adjustMotion(look, base, op, { startFrame, endFrame })
  } else if (op.op === 'hide_illustration') {
    look.illustrations = hide(look, stage, op)
  } else {
    if (stage !== 'sample') reject('仅样片可调整配色，成片不支持')
    look.palette = op.value
  }
}

export function checkLookTargets(
  ops: readonly RecipePatchOperation[],
  annotations: readonly EditAnnotationRecord[],
  versionId: string | null,
  fps: number,
) {
  const times = new Set(
    annotations.flatMap((a) =>
      a.attachments
        .filter((x) => x.kind !== 'static' && !x.isHistorical && x.sourceVersionId === versionId)
        .map((x) => Number(x.savedSeconds)),
    ),
  )
  if (!times.size) return
  for (const op of ops) {
    if (op.op === 'set_palette' || op.op === 'set_captions') reject('配色和字幕只支持全段，请取消局部标记')
    if (op.op === 'set_motion' || op.op === 'hide_illustration') {
      if (times.size !== 1) reject('请只保留一个目标标记')
      const second = [...times][0]!
      checkMarker(op, second, fps)
    }
  }
}
function checkMarker(op: Op<'set_motion' | 'hide_illustration'>, second: number, fps: number) {
  if (op.op === 'set_motion') {
    if (op.at === null || Math.abs(op.at - second) > 0.15) reject('动效与标记时间不匹配，请重新标记')
    op.at = second
  } else if (second * fps < op.fromFrame || second * fps >= op.toFrame)
    reject('插画不在标记时间内，请重新选择')
}
