import assert from 'node:assert/strict'
import { parseReferenceStateEnvelope, parseReferenceUploadEnvelope } from '../../lib/jm-reference-parse.ts'
import type { ReferenceState } from '../../lib/jm-reference-types.ts'
import {
  AT,
  SHA_A,
  SHA_B,
  SHA_C,
  SHA_D,
  SHA_E,
  processedFixture,
  referenceFixture,
  stateFixture,
  wardrobeFixture,
} from './jm-008-reference-model-fixtures.mts'

function expectedPersonSource() {
  return {
    kind: 'upload',
    platformVersionId: 'pv_src_person_1',
    sha256: SHA_A,
    byteSize: 20_000,
    contentType: 'video/mp4',
    fileName: 'person.mp4',
    width: 720,
    height: 1280,
  }
}

function expectedPersonProcessed() {
  return {
    kind: 'video',
    platformVersionId: 'pv_person_1',
    sha256: SHA_A,
    byteSize: 12_345,
    contentType: 'video/mp4',
    fileName: 'person.mp4',
    width: 720,
    height: 1280,
    audio: false,
    version: 'head-motion-v2-min-pixels',
    crop: { x: 72, y: 160, width: 500, height: 700 },
    trim: { start: 1, duration: 2 },
  }
}

function expectedPersonHistory() {
  return [
    {
      event: 'bound',
      revision: 1,
      platformVersionId: 'pv_person_0',
      at: AT,
      previousRevision: null,
      staleSegmentIndexes: [],
      sourceTaskId: null,
      sourceRevision: null,
    },
    {
      event: 'replaced',
      revision: 2,
      platformVersionId: 'pv_person_1',
      at: AT,
      previousRevision: 1,
      staleSegmentIndexes: [1, 2],
      sourceTaskId: null,
      sourceRevision: null,
    },
    {
      event: 'removed',
      revision: 2,
      platformVersionId: 'pv_person_1',
      at: AT,
      previousRevision: null,
      staleSegmentIndexes: [],
      sourceTaskId: null,
      sourceRevision: null,
    },
    {
      event: 'copied_from',
      revision: 1,
      platformVersionId: 'pv_person_1',
      at: AT,
      previousRevision: null,
      staleSegmentIndexes: [],
      sourceTaskId: 'jmt_source',
      sourceRevision: 3,
    },
  ]
}

function expectedPersonView() {
  return {
    role: 'person',
    revision: 2,
    status: 'active',
    source: expectedPersonSource(),
    processed: expectedPersonProcessed(),
    history: expectedPersonHistory(),
  }
}

function assertPersonReference(person: ReferenceState['references']['person']): void {
  assert.ok(person)
  assert.deepEqual(person, expectedPersonView())
  assert.equal('holder_id' in person.processed, false)
  assert.equal('holderId' in person.processed, false)
  assert.equal('holder_id' in person.source, false)
}

function assertWardrobeState(parsed: ReferenceState): void {
  const wardrobe = parsed.firstSegmentWardrobe
  assert.equal(wardrobe.enabled, true)
  assert.equal(wardrobe.ready, true)
  assert.equal(wardrobe.stale, false)
  assert.equal(wardrobe.staleReason, null)
  assert.deepEqual(wardrobe.source, {
    platformVersionId: 'pv_src_first_1',
    fileName: 'first.mp4',
    contentType: 'video/mp4',
    byteSize: 9_000,
    sha256: SHA_C,
    width: 720,
    height: 1280,
    boundAt: AT,
  })
  assert.deepEqual(wardrobe.extraction, {
    id: 'jmwe_1',
    cacheKey: `wardrobe-v1-${SHA_B}`,
    sourceVersionId: 'pv_src_first_1',
    sourceSha256: SHA_C,
    cropVersion: `crop-${SHA_D.slice(0, 16)}`,
    cropRegion: { x: 160, y: 320, width: 400, height: 400 },
    platformVersionId: 'pv_wardrobe_1',
    imageSha256: SHA_E,
    byteSize: 512,
    width: 400,
    height: 400,
    executionId: 'exec_wardrobe_1',
    extractedAt: AT,
    quality: { frameWidth: 720, frameHeight: 1280, outputWidth: 400, outputHeight: 400, scale: 1 },
  })
  assert.deepEqual(wardrobe.usages, [
    {
      index: 1,
      outfitMode: 'base',
      outfitCustom: '',
      outfitKey: 'base:',
      sameOutfit: true,
      usesFirstSegmentWardrobe: true,
      stale: false,
      staleReason: null,
      extractionId: 'jmwe_1',
    },
  ])
}

function assertAppearanceCopyState(parsed: ReferenceState): void {
  assert.equal(parsed.appearanceCopies.length, 1)
  const copy = parsed.appearanceCopies[0]!
  assert.equal(copy.copyId, 'jmcp_1')
  assert.equal(copy.sourceTaskId, 'jmt_source')
  assert.equal(copy.targetTaskId, 'jmt_1')
  assert.equal(copy.sourceReferences[0]?.processed.version, 'head-motion-v2-min-pixels')
  assert.equal('holder_id' in copy.sourceReferences[0]!.processed, false)
  assert.deepEqual(copy.promptHistory, [
    {
      version: 3,
      segmentIndex: 0,
      previousOverride: null,
      previousPrompt: '原提示词',
      nextOverride: '新提示词',
      reason: 'edit',
      at: AT,
    },
  ])
  assert.equal('actorUserId' in copy.promptHistory[0]!, false)
  assert.deepEqual(copy.budget, {
    sourceBudget: 300,
    sourceSpent: 120,
    targetBudget: 300,
    targetSpent: 0,
    relation: 'copied_without_charge',
  })
  assert.deepEqual(copy.segmentMap, [
    { sourceIndex: 0, targetIndex: 0, outfitChanged: false },
    { sourceIndex: 2, targetIndex: 2, outfitChanged: true },
  ])
  assert.equal(copy.createdAt, AT)
}

export function assertParsedReferenceState(parsed: ReferenceState): void {
  assert.equal(parsed.taskId, 'jmt_1')
  assert.equal(parsed.taskVersion, 11)
  assertPersonReference(parsed.references.person)
  assert.equal(parsed.references.product, null)
  assert.equal(parsed.references.wardrobe?.processed.kind, 'image')
  assert.deepEqual(parsed.pendingReconfirmSegmentIndexes, [])
  assertWardrobeState(parsed)
  assertAppearanceCopyState(parsed)
}

export function assertRejectsInvalidStateBase(): void {
  assert.equal(parseReferenceStateEnvelope(undefined), undefined)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ status: 'error' })), undefined)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ task_id: '' })), undefined)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ task_version: 0 })), undefined)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ references: null })), undefined)
  assert.equal(
    parseReferenceStateEnvelope(stateFixture({ pending_reconfirm_segment_indexes: [-1] })),
    undefined,
  )
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({
        pending_reconfirm_segment_indexes: [1],
        references: { person: referenceFixture({ role: 'voice' }) },
      }),
    ),
    undefined,
  )
}

export function assertRejectsInvalidNestedState(): void {
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({ references: { person: referenceFixture({ role: 'voice' }) } }),
    ),
    undefined,
  )
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({ references: { person: referenceFixture({ status: 'deleted' }) } }),
    ),
    undefined,
  )
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({
        references: {
          person: referenceFixture({
            history: [{ event: 'unknown', revision: 1, platform_version_id: 'pv', at: AT }],
          }),
        },
      }),
    ),
    undefined,
  )
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({
        references: { person: referenceFixture({ processed: { ...processedFixture(), kind: 'audio' } }) },
      }),
    ),
    undefined,
  )
}

export function assertRejectsInvalidWardrobeAndCopyState(): void {
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({ first_segment_wardrobe: wardrobeFixture({ usages: [{ index: 1 }] }) }),
    ),
    undefined,
  )
  assert.equal(
    parseReferenceStateEnvelope(
      stateFixture({
        appearance_copies: [
          {
            copy_id: 'jmcp_1',
            source_task_id: 'jmt_source',
            target_task_id: 'jmt_1',
            source_references: [],
            target_references: [],
            prompt_history: [],
            budget: {
              source_budget: 1,
              source_spent: 0,
              target_budget: 1,
              target_spent: 0,
              relation: 'charged',
            },
            segment_map: [],
            created_at: AT,
          },
        ],
      }),
    ),
    undefined,
  )
}

function uploadPayload() {
  return {
    status: 'ok',
    upload: {
      role: 'product',
      uploadId: 'up_1',
      status: 'pending',
      fileName: 'product.png',
      contentType: 'image/png',
      byteSize: 1_024,
      partSizeBytes: 512,
      partCount: 2,
      uploadedParts: [],
      expiresAt: AT,
      graceUntil: AT,
      uploadGrant: {
        url: 'http://assets.test/upload/up_1',
        method: 'PUT',
        expiresAt: AT,
        holder_id: 'secret',
      },
      holder_id: 'secret',
      user_id: 'usr_secret',
    },
  }
}

export function assertReferenceUploadParses(): void {
  const parsed = parseReferenceUploadEnvelope(uploadPayload())
  assert.ok(parsed)
  assert.deepEqual(parsed, {
    role: 'product',
    uploadId: 'up_1',
    status: 'pending',
    fileName: 'product.png',
    contentType: 'image/png',
    byteSize: 1_024,
    partSizeBytes: 512,
    partCount: 2,
    uploadedParts: [],
    expiresAt: AT,
    graceUntil: AT,
    uploadGrant: { url: 'http://assets.test/upload/up_1', method: 'PUT', expiresAt: AT },
  })
  assert.equal('holder_id' in parsed, false)
}

export function assertReferenceUploadRejects(): void {
  assert.equal(parseReferenceUploadEnvelope({ status: 'ok' }), undefined)
  assert.equal(
    parseReferenceUploadEnvelope({
      status: 'ok',
      upload: {
        role: 'scene',
        uploadId: 'up_1',
        status: 'pending',
        fileName: 'x.png',
        contentType: 'image/png',
        byteSize: 1,
        partSizeBytes: 1,
        partCount: 1,
        uploadedParts: [],
        expiresAt: AT,
        graceUntil: AT,
      },
    }),
    undefined,
  )
  assert.equal(
    parseReferenceUploadEnvelope({
      status: 'ok',
      upload: {
        role: 'person',
        uploadId: 'up_1',
        status: 'pending',
        fileName: 'x.mp4',
        contentType: 'video/mp4',
        byteSize: 1,
        partSizeBytes: 0,
        partCount: 1,
        uploadedParts: [],
        expiresAt: AT,
        graceUntil: AT,
      },
    }),
    undefined,
  )
}
