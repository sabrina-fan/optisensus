import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  initialEditFlow,
  lockScreenshotSnapshot,
  rechooseCandidates,
  validateReferenceSelection,
} from '../src/edit-approval/index.ts'
import type {
  EditFlowSnapshot,
  FrameCandidate,
  LockedScreenshotSnapshot,
} from '../src/edit-approval/index.ts'
import {
  ACTOR,
  LATER,
  NOW,
  expectCode,
  referenceInput,
  referenceInterval,
} from './support/edit-approval-domain-fixtures.mts'

function assertReferenceCandidates(flow: EditFlowSnapshot): FrameCandidate[] {
  assert.equal(flow.state.screenshotMode, 'reference')
  const candidates = flow.state.candidates
  assert.equal(candidates.length, 3)
  assert.ok(candidates.every((entry) => entry.kind === 'frame'))
  const frames = candidates as FrameCandidate[]
  assert.deepEqual(
    frames.map((entry) => entry.index),
    [0, 1, 2],
  )
  assert.ok(frames.every((entry) => entry.range.startSeconds === 0.5 && entry.range.endSeconds === 2))
  assert.equal(new Set(frames.map((entry) => entry.id)).size, 3)
  return frames
}

function assertReferenceInvalidSelections(flow: EditFlowSnapshot, frames: FrameCandidate[]): void {
  const wrongRange: FrameCandidate[] = [
    { ...frames[0]!, range: { startSeconds: 1, endSeconds: 2 } },
    frames[1]!,
    frames[2]!,
  ]
  expectCode(
    () => validateReferenceSelection(wrongRange, referenceInterval),
    'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
    /同一分析区间/u,
  )
  expectCode(
    () => validateReferenceSelection([frames[0]!, { ...frames[0]! }, frames[2]!], referenceInterval),
    'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
    /3 个不同关键帧/u,
  )
  expectCode(
    () => lockScreenshotSnapshot(flow, { version: 1, frameIndices: [0, 0, 1] }, ACTOR, NOW),
    'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
  )
  expectCode(
    () => lockScreenshotSnapshot(flow, { version: 1, frameIndices: [0, 1, 9] }, ACTOR, NOW),
    'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
  )
}

function assertReferenceSnapshots(
  snapshot: LockedScreenshotSnapshot,
  defaultSnapshot: LockedScreenshotSnapshot,
): void {
  assert.equal(snapshot.mode, 'reference')
  assert.equal(snapshot.layout, null)
  assert.deepEqual(
    snapshot.frames.map((entry) => entry.index),
    [0, 2, 3],
  )
  assert.ok(snapshot.frames.every((entry) => entry.range.endSeconds === 2))
  assert.match(snapshot.digest, /^[0-9a-f]{64}$/u)
  assert.deepEqual(
    defaultSnapshot.frames.map((entry) => entry.index),
    [0, 1, 2],
  )
  assert.notEqual(defaultSnapshot.digest, snapshot.digest)
}

function assertReferenceRechoose(rechosen: ReturnType<typeof rechooseCandidates>): void {
  assert.equal(rechosen.flow.version, 2)
  assert.equal(rechosen.flow.stage, 'screenshots')
  assert.equal(rechosen.flow.state.seen.length, 2)
  const next = rechosen.flow.state.candidates as FrameCandidate[]
  assert.equal(next.length, 3)
  assert.notDeepEqual(
    next.map((entry) => entry.index),
    [0, 1, 2],
  )
  const lastSnapshot = lockScreenshotSnapshot(rechosen.flow, { version: 2 }, ACTOR, LATER)
  assert.equal(lastSnapshot.frames.length, 3)
}

test('参考模式必须确认同一区间内恰好 3 个不同关键帧', () => {
  const created = initialEditFlow(referenceInput(), ACTOR, NOW)
  const frames = assertReferenceCandidates(created.flow)
  validateReferenceSelection(frames, referenceInterval)
  assertReferenceInvalidSelections(created.flow, frames)
  const snapshot = lockScreenshotSnapshot(created.flow, { version: 1, frameIndices: [3, 0, 2] }, ACTOR, NOW)
  const defaultSnapshot = lockScreenshotSnapshot(created.flow, { version: 1 }, ACTOR, NOW)
  assertReferenceSnapshots(snapshot, defaultSnapshot)
  const rechosen = rechooseCandidates(created.flow, { version: 1 }, ACTOR, LATER)
  assertReferenceRechoose(rechosen)
  let loop = created.flow
  loop = rechooseCandidates(loop, { version: 1 }, ACTOR, NOW).flow
  loop = rechooseCandidates(loop, { version: 2 }, ACTOR, NOW).flow
  loop = rechooseCandidates(loop, { version: 3 }, ACTOR, NOW).flow
  expectCode(() => rechooseCandidates(loop, { version: 4 }, ACTOR, NOW), 'EDIT_APPROVAL_RECHOOSE_EXHAUSTED')
})

import { displayChoices } from '../src/edit-approval/display.ts'

test('CY-LAYOUT-FRAME 参考节点落在标题完整展示段，指定帧和手选优先且恢复可复现', () => {
  const input = referenceInput()
  input.binding = { ...input.binding, referencePalette: ['#000000', '#ffffff'] }
  const { state } = initialEditFlow(input, ACTOR, NOW).flow
  const auto = displayChoices(state)
  assert.equal(new Set(auto.map((c) => c.frame)).size, 3)
  for (const { frame, start, end, reason } of auto) {
    assert.ok(start <= frame && frame < end)
    assert.equal(reason, '稳定画面')
    assert.ok((frame / 19 - 0.25) * 4 >= 1)
  }
  state.binding.proposalFrame = 20
  assert.deepEqual(displayChoices(state), auto)
  state.binding.proposalFrame = 7
  const specified = displayChoices(state)
  assert.equal(specified.filter((c) => c.reason === '方案指定').length, 1)
  assert.equal(specified[0]?.frame, 7)
  state.manualFrames = { A: 0 }
  assert.equal(displayChoices(state)[0]?.frame, 0)
  state.manualFrames = {}
  assert.deepEqual(displayChoices(state), specified)
  delete state.binding.proposalFrame
  assert.deepEqual(displayChoices(state), auto)
  state.manualFrames = { B: 7, C: 14 }
  assert.deepEqual(
    displayChoices(state)
      .slice(1)
      .map((c) => c.frame),
    [7, 14],
  )
})

test('CY-LAYOUT-FRAME 有效区间全在入场内时只取各段中点，帧率失效不展示', () => {
  const input = referenceInput()
  input.binding = { ...input.binding, referencePalette: ['#000000', '#ffffff'], proposalFrame: 10 }
  const { state } = initialEditFlow(input, ACTOR, NOW).flow
  state.sampleRange = { startFrame: 2, endFrame: 10, startSeconds: 1, endSeconds: 5 }
  const choices = displayChoices(state)
  assert.equal(choices.length, 3)
  for (const choice of choices) {
    assert.ok(choice.start >= 2 && choice.end <= 10)
    assert.equal(choice.reason, '区间中点')
    assert.equal(choice.frame, Math.floor((choice.start + choice.end) / 2))
  }
  state.timeline.fps = 0
  assert.deepEqual(displayChoices(state), [])
})
