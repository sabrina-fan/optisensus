import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseGenerationBody } from '../src/mp-005-contract.ts'
import { parseGenerationConfigView } from '../src/mp-005-generation-view.ts'
import type { ModelCapabilityView } from '../src/mp-005-views.ts'
const { preflightGeneration } = (await import(
  new URL('../dist/mp-005-generation-preflight.js', import.meta.url).href
)) as typeof import('../src/mp-005-generation-preflight.ts')
const shots = [
  { prompt: '港口', durationSec: 2 },
  { prompt: '帆船', durationSec: 3 },
]
const body = {
  kind: 'video',
  profileKey: 'video-test',
  purpose: 'media.generate',
  expectedModel: { modelId: 'clip', configVersion: 1 },
  parameters: { prompt: '日出', durationSec: 5 },
  shots,
  idempotencyKey: 'shots-1',
}
const limits = {
  maxCount: 2,
  minDurationSec: 2,
  maxDurationSec: 4,
  maxTotalDurationSec: 6,
  modes: ['text2video'],
}
function plan(request: unknown, control: unknown = limits) {
  const parsed = parseGenerationBody(request)
  if (!parsed) return
  const generation = parseGenerationConfigView(
    {
      kinds: ['video'],
      referenceRoles: [],
      maxReferences: 0,
      maxCount: 1,
      workflows: [],
      resolutions: ['1080p'],
      aspectRatios: [],
      videoControls: { shots: control },
    },
    'video-test',
  )
  assert.ok(generation)
  const profile: ModelCapabilityView = {
    ...body.expectedModel,
    purpose: body.purpose,
    profileKey: body.profileKey,
    provider: 'video-test',
    displayName: '合成档案',
    generation,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    rateLimit: null,
    capabilities: ['generation.video'],
    parameters: {
      prompt: { type: 'string', required: true },
      durationSec: { type: 'integer', required: true },
    },
  }
  const result = preflightGeneration(profile, parsed, [])
  return result.ok ? result.plan : undefined
}
test('IC-VIDEO-SHOTS 逐镜顺序和时长锁定，拒绝档案外组合及总时长漂移', () => {
  assert.deepEqual(plan(body), {
    profileKey: 'video-test',
    kind: 'video',
    configVersion: 1,
    parameters: body.parameters,
    shots,
    references: [],
    count: 1,
  })
  for (const patch of [
    { shots: [] },
    { shots: [...shots].reverse().map((s) => ({ ...s, durationSec: 2 })) },
    { shots: [{ prompt: ' ', durationSec: 5 }] },
    { parameters: { ...body.parameters, durationSec: 6 } },
    { expectedModel: undefined },
    { elements: [] },
    { sourceDraft: {} },
  ])
    assert.equal(plan({ ...body, ...patch }), undefined)
  for (const patch of [
    { maxCount: 1 },
    { minDurationSec: 3 },
    { maxDurationSec: 2 },
    { maxTotalDurationSec: 4 },
    { modes: ['image2video'] },
  ])
    assert.equal(plan(body, { ...limits, ...patch }), undefined)
})
