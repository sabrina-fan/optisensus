import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { seedRejectionModels } from './support/mp-005-test-fixtures.mts'
import {
  assertApiError,
  capabilitiesOf,
  invocationOf,
  profileOf,
  submitBody,
  type ProfileView,
  type SubmitBody,
} from './support/mp-005-test-support.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string

function submit(body: SubmitBody) {
  return harness.api(sc, '/invocations', { method: 'POST', body })
}

async function capabilityOf(profileKey: string): Promise<ProfileView> {
  const profiles = capabilitiesOf(await harness.api(sc, '/capabilities?purpose=text.generate'))
  return profileOf(profiles, profileKey)
}

function assertCapabilityState(
  profile: ProfileView,
  available: boolean,
  reason: string | null,
  authorization: ProfileView['authorization'],
): void {
  assert.equal(profile.available, available)
  assert.equal(profile.unavailableReason, reason)
  assert.deepEqual(profile.authorization, authorization)
}

function invalidParameterCases(): Record<string, unknown>[] {
  return [
    { temperature: 0.5 },
    { prompt: 'ok', extra: 'unknown' },
    { prompt: 123 },
    { prompt: 'a' },
    { prompt: 'x'.repeat(21) },
    { prompt: 'ok', temperature: 'hot' },
    { prompt: 'ok', temperature: -1 },
    { prompt: 'ok', temperature: 2.5 },
    { prompt: 'ok', maxTokens: 1.5 },
    { prompt: 'ok', maxTokens: 0 },
    { prompt: 'ok', maxTokens: 101 },
    { prompt: 'ok', mode: 'other' },
    { prompt: 'ok', flag: 'yes' },
    {},
  ]
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedRejectionModels(harness.simulator, ns)
})

after(async () => {
  await harness.close()
})

test('MP-005 非法模型参数逐项被拒绝且不产生调用记录', async () => {
  const operationsBefore = harness.simulator.operations.length
  for (const [index, parameters] of invalidParameterCases().entries()) {
    const body = submitBody(`invalid-${index}`, { profileKey: 'chat-valid', parameters })
    assertApiError(await submit(body), 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法')
  }
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 合法参数原样传递，缺省参数按配置补齐', async () => {
  const operationsBefore = harness.simulator.operations.length
  const full = invocationOf(
    await submit(
      submitBody('valid-full', {
        profileKey: 'chat-valid',
        parameters: {
          prompt: '有效',
          temperature: 1.2,
          maxTokens: 10,
          mode: 'accurate',
          flag: true,
        },
      }),
    ),
    202,
  )
  assert.equal(full.status, 'succeeded')
  assert.equal(full.configVersion, 1)
  assert.deepEqual(full.output, {
    text: 'synthetic:vendor-valid-sync:v1',
    parameters: {
      prompt: '有效',
      temperature: 1.2,
      maxTokens: 10,
      mode: 'accurate',
      flag: true,
    },
  })
  assert.deepEqual(full.usage, {
    inputTokens: 4,
    outputTokens: 2,
    totalTokens: 6,
    providerFeeMicros: 0,
  })
  const defaults = invocationOf(
    await submit(
      submitBody('valid-defaults', {
        profileKey: 'chat-valid',
        parameters: { prompt: '默认值' },
      }),
    ),
    202,
  )
  assert.deepEqual(defaults.output, {
    text: 'synthetic:vendor-valid-sync:v1',
    parameters: { prompt: '默认值', temperature: 0.2, mode: 'fast' },
  })
  assert.equal(harness.simulator.operations.length, operationsBefore + 2)
})

test('MP-005 未找到、用途不符、未发布与停用配置均被拒绝', async () => {
  const operationsBefore = harness.simulator.operations.length
  assertApiError(
    await submit(
      submitBody('state-missing-1', {
        profileKey: 'missing-profile',
        parameters: { prompt: '合成' },
      }),
    ),
    404,
    'MODEL_PROFILE_NOT_FOUND',
    '模型配置不存在',
  )
  assertApiError(
    await submit(
      submitBody('state-purpose-1', {
        profileKey: 'chat-valid',
        purpose: 'image.generate',
        parameters: { prompt: '合成' },
      }),
    ),
    400,
    'MODEL_PURPOSE_MISMATCH',
    '模型用途不匹配',
  )
  const listed = capabilitiesOf(await harness.api(sc, '/capabilities?purpose=text.generate'))
  assert.ok(!listed.some((item) => item.profileKey === 'draft-model'))
  assertApiError(
    await submit(submitBody('state-draft-1', { profileKey: 'draft-model', parameters: { prompt: '合成' } })),
    409,
    'MODEL_PROFILE_NOT_PUBLISHED',
    '模型配置尚未发布',
  )
  harness.simulator.setProfileEnabled(ns, 'chat-valid', false)
  assertCapabilityState(await capabilityOf('chat-valid'), false, 'MODEL_PROFILE_DISABLED', {
    state: 'active',
    authorized: true,
    expiresAt: null,
  })
  assertApiError(
    await submit(
      submitBody('state-disabled-1', { profileKey: 'chat-valid', parameters: { prompt: '合成' } }),
    ),
    403,
    'MODEL_PROFILE_DISABLED',
    '模型已停用',
  )
  harness.simulator.setProfileEnabled(ns, 'chat-valid', true)
  assert.equal((await capabilityOf('chat-valid')).available, true)
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 授权撤销与授权过期在能力和调用入口同时阻断', async () => {
  harness.simulator.setAuthorization(ns, 'chat-valid', 'revoked', null)
  assertCapabilityState(await capabilityOf('chat-valid'), false, 'MODEL_AUTHORIZATION_REVOKED', {
    state: 'revoked',
    authorized: false,
    expiresAt: null,
  })
  assertApiError(
    await submit(submitBody('state-revoked-1', { profileKey: 'chat-valid', parameters: { prompt: '合成' } })),
    403,
    'MODEL_AUTHORIZATION_REVOKED',
    '模型授权已撤销',
  )
  harness.simulator.setAuthorization(ns, 'chat-valid', 'active', null)

  const expiredAt = '2020-01-01T00:00:00.000Z'
  harness.simulator.setAuthorization(ns, 'chat-valid', 'active', expiredAt)
  assertCapabilityState(await capabilityOf('chat-valid'), false, 'MODEL_AUTHORIZATION_EXPIRED', {
    state: 'active',
    authorized: false,
    expiresAt: expiredAt,
  })
  assertApiError(
    await submit(submitBody('state-expired-1', { profileKey: 'chat-valid', parameters: { prompt: '合成' } })),
    403,
    'MODEL_AUTHORIZATION_EXPIRED',
    '模型授权已过期',
  )
  harness.simulator.setAuthorization(ns, 'chat-valid', 'active', null)
  assert.equal((await capabilityOf('chat-valid')).available, true)
})

test('MP-005 凭据缺失、提供商不匹配与凭据撤销均被拒绝', async () => {
  const operationsBefore = harness.simulator.operations.length
  assertApiError(
    await submit(
      submitBody('state-missing-cred-1', { profileKey: 'missing-cred', parameters: { prompt: '合成' } }),
    ),
    403,
    'MODEL_CREDENTIAL_MISSING',
    '模型凭据不可用',
  )
  assertApiError(
    await submit(
      submitBody('state-mismatch-cred-1', { profileKey: 'mismatch-cred', parameters: { prompt: '合成' } }),
    ),
    403,
    'MODEL_CREDENTIAL_MISSING',
    '模型凭据不可用',
  )
  assertApiError(
    await submit(
      submitBody('state-revoked-cred-1', { profileKey: 'revoked-cred', parameters: { prompt: '合成' } }),
    ),
    403,
    'MODEL_CREDENTIAL_REVOKED',
    '模型凭据已撤销',
  )
  assert.equal(harness.simulator.operations.length, operationsBefore)
})
