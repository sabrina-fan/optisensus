import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { isRecord } from './mp-005-simulator-shared.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'

type Image = { versionId: string; sha256: string; contentType: string }

function assertCurrentOnly(request: unknown, image: Image) {
  assert.ok(isRecord(request) && isRecord(request.input))
  const messages = request.input.messages
  assert.ok(Array.isArray(messages))
  assert.equal(messages.length, 2)
  const user: unknown = messages[1]
  assert.ok(isRecord(user) && user.role === 'user' && Array.isArray(user.content))
  const text: unknown = user.content[0]
  assert.ok(isRecord(text) && text.type === 'text' && typeof text.text === 'string')
  const context: unknown = JSON.parse(text.text.split('\n上下文：')[1]!)
  assert.ok(isRecord(context))
  assert.ok(Array.isArray(context.annotations))
  const refs = context.annotations.map((ann: unknown) => {
    assert.ok(isRecord(ann) && Array.isArray(ann.attachments))
    const att: unknown = ann.attachments[0]
    assert.ok(isRecord(att))
    return [att.isHistorical, att.image]
  })
  assert.deepEqual(refs, [
    [true, null],
    [false, 1],
  ])
  assert.match(text.text, /仅用于定位）：\[\{"image": 1, "seconds": 1\.235, "version": "[^"]+"\}\]/u)
  assert.deepEqual(user.content.slice(1), [
    {
      type: 'image_asset',
      sample: { assetVersionId: image.versionId, digest: image.sha256, mediaType: image.contentType },
    },
  ])
}

export function seedPatchVision(sim: Mp005Simulator, namespace: string) {
  const profileKey = 'recipe-patch-vision'
  seedLProfile(sim, namespace, {
    profileKey,
    modelId: 'vendor-recipe-patch-vision',
    purpose: 'recipe.patch',
    provider: 'bailian',
    credentialAlias: 'cy-patch-vision',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  sim.publish(namespace, profileKey, {})
  return profileKey
}

export async function checkPatchFrames(
  scenario: {
    base: { profileKey: string }
    target: { group: { namespace: string } }
    snapshot: { input: { asset: Image } }
    submits: () => Mp005Simulator['requests']
    req: (path: string, body?: unknown) => Promise<ApiResponse>
  },
  sim: Mp005Simulator,
  ids: { newer: string; older: string },
  capture: (seconds: string) => Promise<string>,
) {
  const { base, target, snapshot, submits, req } = scenario
  const profileKey = seedPatchVision(sim, target.group.namespace)
  const send = (idempotencyKey: string, overrides: Record<string, unknown> = {}) =>
    req('/patches/generate', {
      ...base,
      profileKey,
      inputVersion: 2,
      expectedFlowVersion: 3,
      idempotencyKey,
      includeCurrentFrames: true,
      annotationIds: [ids.older, ids.newer],
      ...overrides,
    })
  const before = submits().length
  assert.equal((await send('no-current', { annotationIds: [ids.older] })).status, 400)
  assert.equal((await send('no-vision', { profileKey: base.profileKey })).status, 400)
  assert.equal((await send('legacy', { inputVersion: undefined })).status, 400)
  assert.equal(submits().length, before)
  const result = await send('vision-current')
  assert.equal(result.status, 201, result.text.slice(0, 200))
  assertCurrentOnly(submits().at(-1)!.body, snapshot.input.asset)
  assert.equal((await send('vision-current')).status, 200)
  assert.equal((await send('vision-current', { includeCurrentFrames: undefined })).status, 409)
  assert.equal(submits().length, before + 1)
  const extra = [await capture('0.100'), await capture('0.200'), await capture('0.300')]
  const overflow = await send('four-images', { annotationIds: [ids.newer, ...extra] })
  assert.equal(overflow.status, 422)
  assert.equal(submits().length, before + 1)
  const three = await send('three-images', { annotationIds: extra })
  assert.equal(three.status, 201, three.text.slice(0, 200))
  assert.equal(submits().length, before + 2)
}
