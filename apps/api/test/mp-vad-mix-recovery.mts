import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { isRecord } from '../src/mp-005-contract-base.ts'
import type { ModelInvocationView } from '../src/mp-005-views.ts'
import { analyzeDub } from '../src/popost/dub-gateway.ts'
import { prepareDub } from '../src/popost/dub-media.ts'
import { decode, studio } from './mp-vad-mix-fixture.mts'
import { verifyBed } from './mp-vad-mix-signal.mts'
import { deferred, fixture } from './popost-dub-fixtures.mts'
import { makeSamples, voiceFixture } from './popost-dub-media-fixtures.mts'

const invalid = { code: 'POPOST_MEDIA_INVALID', message: /手动选择原版兼容混音/u }

export async function recoverTracks(t: TestContext) {
  const { workDir, ctx } = await studio(t)
  const samples = await makeSamples(workDir, ctx)
  const { input, settings, speechPort } = voiceFixture(workDir, ctx, samples)
  settings.mode = 'separate'
  const { model } = speechPort.dubGateway(input.scope)
  const submit = model.submitInvocation.bind(model)
  const lookup = model.lookupInvocation.bind(model)
  const submitted: string[] = []
  const saved = new Map<string, ModelInvocationView>()
  model.lookupInvocation = async (...args) => saved.get(args[1]) ?? lookup(...args)
  model.submitInvocation = async (...args) => {
    submitted.push(args[1].purpose)
    const result = await submit(...args)
    const { output } = result.invocation
    assert.ok(isRecord(output) && Array.isArray(output.tracks))
    saved.set(args[1].idempotencyKey, result.invocation)
    return {
      ...result,
      invocation: { ...result.invocation, output: { ...output, tracks: output.tracks.slice(0, 1) } },
    }
  }
  async function blocked() {
    await assert.rejects(prepareDub(input, settings), invalid)
    assert.equal(existsSync(join(workDir, 'soundtrack.wav')), false)
    assert.deepEqual(submitted, ['audio.separation'])
  }
  await blocked()
  const order = saved.values().next().value
  assert.ok(order)
  const { output } = order
  assert.ok(isRecord(output) && Array.isArray(output.tracks))
  const voice: unknown = output.tracks[0]
  const background: unknown = output.tracks[1]
  assert.ok(isRecord(voice) && isRecord(background))
  order.output = { ...output, tracks: [voice, { ...background, role: 'voice' }] }
  await blocked()
  order.output = output
  const correct = samples.get('background')!
  samples.set('background', samples.get('source')!)
  await blocked()
  samples.set('background', correct)
  const { bed, audit } = await prepareDub(input, settings)
  assert.ok(bed)
  assert.equal(audit.separation?.invocationId, order.invocationId)
  assert.equal(audit.vad, undefined)
  verifyBed(decode(join(workDir, 'background.wav')), decode(bed), [], false)
  assert.deepEqual(submitted, ['audio.separation'])
}

export async function recoverTimeout(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const { input, auth, calls } = fixture()
  input.settings.mode = 'separate'
  const accepted = deferred<void>()
  const delivery = deferred<void>()
  const submit = input.model.submitInvocation.bind(input.model)
  input.model.submitInvocation = async (...args) => {
    const result = await submit(...args)
    accepted.resolve()
    await delivery.promise
    return { ...result, invocation: { ...result.invocation, output: null } }
  }
  const pending = analyzeDub({ ...input, deadline: 1100 })
  const rejected = assert.rejects(pending, { code: 'POPOST_TIMEOUT' })
  await Promise.race([accepted.promise, rejected.then(() => assert.fail('未受理即失败'))])
  t.mock.timers.tick(100)
  await rejected
  auth.authorized = false
  await assert.rejects(analyzeDub(input), invalid)
  auth.authorized = true
  const recovered = await analyzeDub(input)
  assert.equal(recovered.separation?.invocationId, 'order')
  assert.deepEqual(
    recovered.backgrounds.map((a) => a.platformVersionId),
    ['background'],
  )
  delivery.resolve()
  await setImmediate()
  assert.deepEqual(await analyzeDub(input), recovered)
  assert.deepEqual(calls, ['audio.separation'])
}
