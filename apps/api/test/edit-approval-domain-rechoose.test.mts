import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  completeScreenshotsApproval,
  initialEditFlow,
  lockScreenshotSnapshot,
  rechooseCandidates,
} from '../src/edit-approval/index.ts'
import {
  ACTOR,
  LATER,
  NOW,
  expectCode,
  layoutInput,
  sampleArtifact,
} from './support/edit-approval-domain-fixtures.mts'

test('换三套排版不复用已展示方案，耗尽后阻止并保留失效记录', () => {
  const created = initialEditFlow(layoutInput(), ACTOR, NOW)
  const firstIds = created.flow.state.candidates.map((entry) => entry.id)
  const again = initialEditFlow(layoutInput(), ACTOR, NOW)
  assert.deepEqual(
    again.flow.state.candidates.map((entry) => entry.id),
    firstIds,
  )
  const snapshot = lockScreenshotSnapshot(created.flow, { version: 1, slot: 'C' }, ACTOR, NOW)
  const afterShots = completeScreenshotsApproval(
    created.flow,
    snapshot,
    sampleArtifact(created.flow, snapshot),
    ACTOR,
    NOW,
  )
  const rechosen = rechooseCandidates(afterShots.flow, { version: 2 }, ACTOR, LATER)
  assert.equal(rechosen.flow.stage, 'screenshots')
  assert.equal(rechosen.flow.version, 3)
  assert.equal(rechosen.flow.state.screenshotSnapshot, null)
  assert.equal(rechosen.flow.state.sample, null)
  assert.equal(rechosen.flow.state.final, null)
  assert.equal(rechosen.flow.state.approvals[0]?.status, 'invalidated')
  assert.equal(rechosen.flow.state.approvals[0]?.invalidationReason, '排版方案已更换')
  assert.equal(rechosen.flow.state.candidates.length, 3)
  const seen = new Set(afterShots.flow.state.seen)
  for (const id of firstIds) seen.add(id)
  assert.equal(new Set(rechosen.flow.state.candidates.map((entry) => entry.id)).size, 3)
  assert.ok(rechosen.flow.state.candidates.every((entry) => !seen.has(entry.id)))
  assert.equal(rechosen.flow.state.seen.length, 6)
  assert.equal(rechosen.event.action, 'rechoose')
  assert.equal(rechosen.event.outcome, 'recorded')

  let loop = created.flow
  loop = rechooseCandidates(loop, { version: 1 }, ACTOR, NOW).flow
  loop = rechooseCandidates(loop, { version: 2 }, ACTOR, NOW).flow
  expectCode(() => rechooseCandidates(loop, { version: 3 }, ACTOR, NOW), 'EDIT_APPROVAL_RECHOOSE_EXHAUSTED')
})
