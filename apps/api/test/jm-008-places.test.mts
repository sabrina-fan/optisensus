import {
  pendingReconfirmIndexes,
  planReferenceReconfirm,
  type ReferenceReconfirmInput,
} from '../src/jm/reference-reconfirm.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeReferenceRole, planReferenceChange, segmentDependency } from '../src/jm/reference-policy.ts'

const tour = { segments: [{ status: 'draft' }, { status: 'draft' }], tour: true, now: '2026-12-26T00:00:00Z' }

test('带看首段和后续段同时绑定产品、场地，替换场地保持产品版本', () => {
  const product = planReferenceChange({ ...tour, mode: 'bind', role: 'product', platformVersionId: 'p1' })
  assert.equal(segmentDependency(product.segments[0]!, 'product')?.platform_version_id, 'p1')
  assert.equal(normalizeReferenceRole('location_reference'), 'location')
  const bound = planReferenceChange({
    ...tour,
    segments: product.segments,
    mode: 'bind',
    role: 'location',
    platformVersionId: 'l1',
  })
  const replaced = planReferenceChange({
    ...tour,
    segments: bound.segments,
    mode: 'replace',
    role: 'location',
    nextRevision: 2,
    platformVersionId: 'l2',
  })
  assert.deepEqual(replaced.staleIndexes, [0, 1])
  for (const segment of replaced.segments) {
    assert.equal(segmentDependency(segment, 'location')?.platform_version_id, 'l2')
    assert.equal(segmentDependency(segment, 'product')?.platform_version_id, 'p1')
    assert.equal(segmentDependency(segment, 'product')?.stale, false)
  }
})

test('场地仅允许带看，锁定后各操作均保留原段', () => {
  const input = { ...tour, role: 'location' as const, mode: 'bind' as const }
  assert.throws(() => planReferenceChange({ ...input, tour: false }), { code: 'JM_REFERENCE_ROLE_INVALID' })
  for (const mode of ['bind', 'replace', 'remove'] as const) {
    for (const lock of [
      { spent: 1 },
      { budgetRequests: [{ settledAmount: 1 }] },
      { segments: [{}, { file: 'clip.mp4' }] },
    ]) {
      const round = { ...input, mode, ...lock }
      const plan = planReferenceChange(round)
      assert.equal(plan.blocked, true)
      assert.deepEqual(plan.segments, round.segments)
    }
  }
})

function legacyTour(): ReferenceReconfirmInput {
  return {
    segments: [{ status: 'draft' }],
    taskKind: 'tour',
    now: tour.now,
    references: (['product', 'location', 'wardrobe'] as const).map((role) => ({
      id: role,
      taskId: 'tour',
      workspaceId: 'ws',
      ownerNamespace: 'ns',
      workbench: 'jm',
      projectId: 'project',
      history: [],
      createdByUserId: 'owner',
      updatedByUserId: 'owner',
      createdAt: tour.now,
      updatedAt: tour.now,
      source: {
        kind: 'upload',
        platformVersionId: role,
        sha256: 'a'.repeat(64),
        byteSize: 256,
        contentType: 'image/png',
        fileName: 'hall.png',
        width: 640,
        height: 360,
      },
      role,
      status: 'active',
      revision: 1,
      processed: {
        kind: 'image',
        platformVersionId: role,
        sha256: 'a'.repeat(64),
        byteSize: 256,
        contentType: 'image/png',
        fileName: 'hall.png',
        width: 640,
        height: 360,
        holderId: role,
        audio: null,
        version: 'image-crop-v1',
        crop: null,
        trim: null,
      },
    })),
    extraction: null,
    sourceSha256: null,
  }
}

test('重新确认从带看首段起补齐旧产品和场地，首段不引用自身上衣', () => {
  const input = legacyTour()
  assert.deepEqual(pendingReconfirmIndexes(input), [0])
  const confirmed = planReferenceReconfirm(input)
  assert.deepEqual(confirmed.changedIndexes, [0])
  const first = confirmed.segments[0]!
  assert.equal(segmentDependency(first, 'location')?.platform_version_id, 'location')
  assert.equal(segmentDependency(first, 'product')?.platform_version_id, 'product')
  assert.equal(segmentDependency(first, 'wardrobe'), null)
  assert.deepEqual(pendingReconfirmIndexes({ ...input, segments: confirmed.segments }), [])
  const removed = planReferenceChange({
    ...tour,
    segments: confirmed.segments,
    role: 'location',
    mode: 'remove',
  })
  assert.deepEqual(removed.staleIndexes, [0])
  assert.throws(
    () =>
      planReferenceReconfirm({
        ...input,
        segments: removed.segments,
        references: input.references.filter((r) => r.role !== 'location'),
      }),
    { code: 'JM_GENERATION_REFERENCE_INVALID' },
  )
})
