import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  assertApiError,
  assertNoInternalLeak,
  capabilitiesOf,
  invocationOf,
  seedChatDefaults,
  submitBody,
} from './support/mp-005-test-support.mts'

async function verifyPurpose(h: ModelHarness, sc: ModelScenario, purpose: string) {
  const ns = sc.group.namespace
  const key = 'scoped-' + purpose.replace('.', '-')
  h.simulator.seedProfile(ns, {
    purpose,
    profileKey: key,
    modelId: sc.group.workbench + '-test',
    credentialAlias: 'vendor-a',
    capabilities: [purpose],
  })
  const read = async () => {
    const response = await h.api(sc, '/capabilities?purpose=' + purpose)
    assertNoInternalLeak(response, ns)
    const list = capabilitiesOf(response)
    assert.deepEqual(
      list.map((row) => row.purpose),
      [purpose],
    )
    assert.equal(list[0]?.profileKey, key)
    assert.equal(list[0]?.modelId, sc.group.workbench + '-test')
    return list[0]!
  }
  assert.equal((await read()).available, true)
  h.simulator.setAuthorization(ns, key, 'revoked', null)
  const revoked = await read()
  assert.equal(revoked.available, false)
  assert.equal(revoked.authorization.authorized, false)
  assert.equal(revoked.authorization.state, 'revoked')
}

async function verifyVideoGeneration(h: ModelHarness, sc: ModelScenario) {
  const ns = sc.group.namespace
  h.simulator.seedProfile(ns, {
    purpose: 'video.generate',
    profileKey: 'video-catalog',
    modelId: 'video-test',
    credentialAlias: 'vendor-a',
    capabilities: ['video.generate', 'media.generate'],
    generation: {
      kinds: ['video'],
      aspectRatios: ['16:9'],
      resolutions: [],
      maxCount: 2,
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [],
    },
  })
  const response = await h.api(sc, '/capabilities?generation=video')
  assertNoInternalLeak(response, ns)
  const list = capabilitiesOf(response)
  assert.deepEqual(
    list.map((row) => row.profileKey),
    ['video-catalog'],
  )
  assert.equal(list[0]?.purpose, 'video.generate')
  assert.equal(list[0]?.available, true)
  assert.equal((await h.api(sc, '/capabilities?generation=video&purpose=text.generate')).status, 400)
}

test('IC 与 JM 按用途读同名模型只取本空间授权，IC 原号回查不加单且跨空间不可见', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ic = await h.newScenario('ic')
  const jm = await h.newScenario('jm')
  const before = h.simulator.operations.filter((row) => row.kind === 'submit').length
  for (const sc of [ic, jm]) {
    seedChatDefaults(h.simulator, sc.group.namespace)
    await verifyPurpose(h, sc, 'speech.transcribe')
  }
  await verifyPurpose(h, ic, 'vision.depth')
  await verifyPurpose(h, ic, 'media.generate')
  await verifyVideoGeneration(h, ic)
  assert.equal(h.simulator.operations.filter((row) => row.kind === 'submit').length, before)
  const created = invocationOf(
    await h.api(ic, '/invocations', { method: 'POST', body: submitBody('ic-query-original') }),
    202,
  )
  const path = '/invocations/' + created.invocationId
  for (const sc of [ic, jm, ic]) {
    const response = await h.api(sc, path)
    if (sc === jm) {
      assertApiError(response, 404, 'MODEL_INVOCATION_NOT_FOUND', '模型调用不存在')
      assertNoInternalLeak(response, ic.group.namespace)
    } else {
      const found = invocationOf(response, 200)
      assert.equal(found.invocationId, created.invocationId)
      assert.equal(found.inputDigest, created.inputDigest)
      assert.equal(found.profileKey, created.profileKey)
    }
  }
  assert.equal(h.simulator.operations.filter((row) => row.kind === 'submit').length, before + 1)
})
