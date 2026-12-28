import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fingerprints } from './qa-jmscenes-fingerprints.mts'
import { identical } from './jm-007-original-factory.mts'
import { submitCurrent } from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  invocationSubmitBodies,
  type GenerationBase,
  type GenerationAttemptView,
} from './jm-010-generation-fixtures.mts'

export function seedLongProfile(base: GenerationBase, maxLength = 14500) {
  base.models.seedProfile(base.group.namespace, {
    purpose: 'video.generate',
    profileKey: base.profileKey,
    modelId: base.modelId,
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    capabilities: ['video.generate', 'media.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength },
      durationSec: { type: 'integer', min: 5, max: 30, required: true },
      watermark: { type: 'boolean', default: false },
      draft: { type: 'boolean' },
      omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
    },
    generation: {
      kinds: ['video'],
      aspectRatios: ['9:16'],
      resolutions: ['480p', '720p'],
      maxCount: 1,
      referenceRoles: ['reference', 'audio_reference'],
      maxReferences: 8,
      workflows: [],
    },
  })
}

export const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')
export const lights = ['晴天早晨的清透柔和光线', '晴天下午的温和自然光线'] as const
export function daytime({ id, round_key }: GenerationBase['task']) {
  return Number.parseInt(hash(id + round_key)[7]!, 16) % 2
}

type Extra = { label: 'product' | 'location' | 'tail_frame'; digest: string; version?: string }
type ReferenceItem = {
  label: 'person' | 'voice' | Extra['label']
  digest: string
  mediaType: string
  version?: string
}

function expectedMedia(base: GenerationBase, label: 'person' | 'voice'): ReferenceItem {
  const item = base.task.media[label]!
  return { label, digest: item.sha256, mediaType: item.contentType }
}

function referenceSequence(base: GenerationBase, extras: Extra[]): ReferenceItem[] {
  const attachments = extras.map((entry) => ({ ...entry, mediaType: 'image/png' }))
  return base.task.kind === 'tour'
    ? [expectedMedia(base, 'person'), expectedMedia(base, 'voice'), ...attachments]
    : [expectedMedia(base, 'person'), ...attachments, expectedMedia(base, 'voice')]
}

function assertPortraitSource(
  base: GenerationBase,
  reference: GenerationAttemptView['references'][number],
  item: ReferenceItem,
): void {
  assert.equal(reference.cropVersion, 'head-motion-face-v1')
  assert.ok(reference.sourceVersionId)
  assert.notEqual(reference.platformVersionId, reference.sourceVersionId)
  const source = base.platform.version(reference.sourceVersionId)
  assert.equal(source?.sha256, item.digest)
  assert.equal(source?.contentType, item.mediaType)
}

function requestReference(
  base: GenerationBase,
  reference: GenerationAttemptView['references'][number],
  item: ReferenceItem,
  portrait: boolean,
) {
  const assetVersionId = reference.platformVersionId
  assert.ok(assetVersionId)
  if (portrait) {
    assertPortraitSource(base, reference, item)
  } else {
    assert.equal(reference.digest, item.digest)
    assert.equal(reference.mediaType, item.mediaType)
  }
  const asset = base.platform.version(assetVersionId)
  assert.equal(asset?.sha256, reference.digest)
  assert.equal(asset?.contentType, reference.mediaType)
  assert.equal(asset?.ownerNamespace, base.group.namespace)
  if (item.version) assert.equal(assetVersionId, item.version)
  return {
    role: item.label === 'voice' ? ('audio_reference' as const) : ('reference' as const),
    sample: { assetVersionId, digest: reference.digest, mediaType: reference.mediaType },
  }
}

function mediaReferences(base: GenerationBase, attempt: GenerationAttemptView, extras: Extra[]) {
  const tour = base.task.kind === 'tour'
  const sequence = referenceSequence(base, extras)
  assert.deepEqual(
    attempt.references.map((r) => r.label),
    sequence.map((r) => r.label),
  )
  const references = sequence.map((item, index) =>
    requestReference(base, attempt.references[index]!, item, tour && item.label === 'person'),
  )
  assert.equal(new Set(references.map((r) => r.sample.assetVersionId)).size, references.length)
  return references
}

export async function checkRequest(
  base: GenerationBase,
  expected: string,
  durationSec: number,
  extras: Extra[] = [],
) {
  assert.ok(fingerprints.has(hash(expected)), '原版完整算例指纹变化')
  const tour = base.task.kind === 'tour'
  const index = extras.some((r) => r.label === 'tail_frame') ? 2 : 1
  const draft = tour || index === 2
  const attempt = attemptOfAttempt(await submitCurrent(base, index, 'qa-scenes-' + index))
  const calls = invocationSubmitBodies(base)
  assert.equal(calls.length, index)
  const body = calls[index - 1]!
  const prompt = (body.parameters as Record<string, unknown>).prompt
  assert.ok(typeof prompt === 'string')
  identical(prompt, expected)
  assert.equal(hash(prompt), hash(expected))
  identical(attempt.prompt, expected)
  assert.equal(attempt.status, 'succeeded')
  const references = mediaReferences(base, attempt, extras)
  const traceId = (body.context as Record<string, unknown>).traceId
  assert.match(String(traceId), /^[a-f0-9-]{36}$/u)
  assert.match(String(body.idempotencyKey), /^jmid_[a-f0-9-]+$/u)
  assert.deepEqual(body, {
    contractVersion: SIM005_VERSION,
    expectedModel: { modelId: base.modelId, configVersion: 1 },
    context: {
      actorId: base.group.account.userId,
      namespace: base.group.namespace,
      tenantId: 'tenant-synthetic',
      clientId: 'client-synthetic',
      environment: 'test',
      traceId,
    },
    purpose: 'video.generate',
    profileKey: tour ? 'video-generation-tour' : 'video-generation',
    idempotencyKey: body.idempotencyKey,
    parameters: {
      durationSec,
      draft,
      omniReferenceTaskType: 'reference',
      watermark: false,
      prompt: expected,
    },
    input: {
      generation: {
        kind: 'video',
        aspectRatio: '9:16',
        resolution: draft ? '480p' : '720p',
        count: 1,
        references,
      },
    },
  })
  return attempt
}
