import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseGenerationBody } from '../src/mp-005-contract.ts'
import type { ModelCapabilityView } from '../src/mp-005-views.ts'
const { preflightGeneration } = (await import(
  new URL('../dist/mp-005-generation-preflight.js', import.meta.url).href
)) as typeof import('../src/mp-005-generation-preflight.ts')
const ref = { assetId: 'product', versionId: 'pv-a' }
const element = { name: '旅行箱', role: 'product', references: [ref] }
const body = {
  purpose: 'media.generate',
  kind: 'video',
  profileKey: 'video-test',
  expectedModel: { modelId: 'clip', configVersion: 1 },
  parameters: { prompt: '合成商品' },
  idempotencyKey: 'elements-1',
  elements: [element],
}
const limits = {
  roles: ['product'],
  maxCount: 1,
  maxReferencesPerElement: 2,
  modes: ['text2video', 'multimodal2video'],
  mediaKinds: ['image'],
}
const profile: ModelCapabilityView = {
  ...body.expectedModel,
  profileKey: body.profileKey,
  purpose: body.purpose,
  displayName: '合成档案',
  provider: 'video-test',
  available: true,
  unavailableReason: null,
  rateLimit: null,
  authorization: { state: 'active', authorized: true, expiresAt: null },
  parameters: { prompt: { type: 'string', required: true } },
  capabilities: ['generation.video', 'generation.role.reference', 'generation.max_references.2'],
  generation: {
    videoControls: { elements: limits },
    maxCount: 1,
    maxReferences: 2,
    referenceRoles: ['reference'],
    kinds: ['video'],
    resolutions: [],
    aspectRatios: [],
    workflows: [],
  },
}
function check(request: unknown, media = ['image/png']) {
  const parsed = parseGenerationBody(request)
  if (!parsed) return
  const result = preflightGeneration(profile, parsed, media)
  return result.ok ? result.plan : undefined
}
test('IC-VIDEO-ELEMENTS 角色、素材类别、普通和元素引用合计均受限', () => {
  assert.deepEqual(check(body), {
    kind: 'video',
    count: 1,
    profileKey: 'video-test',
    configVersion: 1,
    parameters: body.parameters,
    elements: [element],
    references: [],
  })
  assert.equal(check(body, ['video/mp4']), undefined)
  assert.equal(check({ ...body, elements: [element, element] }, ['image/png', 'image/png']), undefined)
  assert.equal(
    check(
      {
        ...body,
        references: [{ role: 'reference', ...ref }],
        elements: [{ ...element, references: [ref, ref] }],
      },
      ['image/png', 'image/png', 'image/png'],
    ),
    undefined,
  )
  for (const patch of [
    { name: '' },
    { role: 'bad' },
    { references: [] },
    { references: [{ assetId: 'other' }] },
    { elementId: 'opaque' },
  ])
    assert.equal(check({ ...body, elements: [{ ...element, ...patch }] }), undefined)
  for (const patch of [{ shots: [] }, { sourceDraft: {} }, { expectedModel: undefined }])
    assert.equal(check({ ...body, ...patch }), undefined)
})
