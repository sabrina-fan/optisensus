import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { sign } from 'node:crypto'
import {
  adminToken,
  identityConfig,
  platformAdminIdentityConfig,
  platformAdminPrivatePem,
  privatePem,
} from './support/identity-http-fixtures.mts'
import { PLATFORM_ADMIN_BASE } from './support/mp-005-admin-http-context.mts'
import {
  assertNoLeak,
  createBody,
  profileOf,
  publishBody,
  publishOf,
} from './support/mp-005-admin-test-support.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { harnessAdminRequest } from './support/platform-admin-http.mts'
import {
  assertApiError,
  capabilitiesOf,
  invocationOf,
  profileOf as capabilityProfileOf,
  submitBody,
} from './support/mp-005-test-support.mts'

let harness: ModelHarness
let ic: ModelScenario
let cy: ModelScenario

const SHARED_KEY = 'shared-chat'
const SHARED_SECRET = 'SYNTHETIC_SHARED_SECRET_c_http_01'

function signJwt(pem: string, kid: string, claims: Record<string, unknown>): string {
  const headerPart = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid })).toString('base64url')
  const payloadPart = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = sign(null, Buffer.from(`${headerPart}.${payloadPart}`, 'utf8'), pem).toString('base64url')
  return `${headerPart}.${payloadPart}.${signature}`
}

function platformAdminRequest(suffix: string, options: Parameters<ModelHarness['request']>[1] = {}) {
  return harnessAdminRequest(harness, `${PLATFORM_ADMIN_BASE}${suffix}`, options)
}

before(async () => {
  harness = await startModelHarness()
  ic = await harness.newScenario('ic')
  cy = await harness.newScenario('cy')
  const cred = await platformAdminRequest('/credentials', {
    method: 'POST',
    body: {
      alias: 'vendor-shared',
      provider: 'http',
      mode: 'encrypted',
      secret: SHARED_SECRET,
    },
  })
  assert.equal(cred.status, 201, cred.text)
  assertNoLeak(cred, [SHARED_SECRET, ic.group.namespace, cy.group.namespace])
  const created = await platformAdminRequest('/profiles', {
    method: 'POST',
    body: createBody(
      SHARED_KEY,
      'text.generate',
      {
        provider: 'http',
        modelId: 'vendor-shared-sync-v1',
        credentialAlias: 'vendor-shared',
        capabilities: ['text.generate'],
        parameters: {
          prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
          max_tokens: { type: 'integer', min: 1, max: 32768, required: false },
          temperature: { type: 'number', required: false, min: 0, max: 2, default: 0.2 },
        },
        rateLimit: { maxRequests: 2, windowMs: 60_000 },
        providerOptions: {},
      },
      '租户共享对话模型',
    ),
  })
  profileOf(created, 201)
  publishOf(
    await platformAdminRequest(`/profiles/${SHARED_KEY}/publish`, {
      method: 'POST',
      body: publishBody('共享初版'),
    }),
  )
})

after(async () => {
  await harness?.close()
})

test('MP-005-C 跨命名空间复用共享目录，但调用记录、取消与幂等键严格隔离且共享限流生效', async () => {
  const icCaps = capabilitiesOf(await harness.api(ic, '/capabilities?purpose=text.generate'))
  const cyCaps = capabilitiesOf(await harness.api(cy, '/capabilities?purpose=text.generate'))
  assert.equal(capabilityProfileOf(icCaps, SHARED_KEY).modelId, 'vendor-shared-sync-v1')
  assert.equal(capabilityProfileOf(cyCaps, SHARED_KEY).modelId, 'vendor-shared-sync-v1')

  const icInv = invocationOf(
    await harness.api(ic, '/invocations', {
      method: 'POST',
      body: submitBody('mp005c-shared-key-1', { profileKey: SHARED_KEY, parameters: { prompt: 'IC 首次' } }),
    }),
    202,
  )
  const crossGet = await harness.api(cy, `/invocations/${icInv.invocationId}`)
  assert.equal(crossGet.status, 404, crossGet.text)
  const crossCancel = await harness.api(cy, `/invocations/${icInv.invocationId}/cancel`, {
    method: 'POST',
    body: {},
  })
  assert.equal(crossCancel.status, 404, crossCancel.text)
  const crossLookup = await harness.api(cy, '/invocations/lookup?idempotencyKey=mp005c-shared-key-1')
  assert.equal(crossLookup.status, 400, crossLookup.text)

  const cyInv = invocationOf(
    await harness.api(cy, '/invocations', {
      method: 'POST',
      body: submitBody('mp005c-shared-key-1', { profileKey: SHARED_KEY, parameters: { prompt: 'CY 首次' } }),
    }),
    202,
  )
  assert.notEqual(cyInv.invocationId, icInv.invocationId)

  const limited = await harness.api(ic, '/invocations', {
    method: 'POST',
    body: submitBody('mp005c-shared-key-limit', { profileKey: SHARED_KEY, parameters: { prompt: '超限' } }),
  })
  assertApiError(limited, 429, 'MODEL_RATE_LIMITED', '模型调用过于频繁，请稍后重试')
})

test('MP-005-C 工作台模型选择按空间与工作台隔离，校验业务参数与角色边界', async () => {
  const member = await harness.addMember(ic)
  const saved = await harness.api(ic, '/selections/text.generate', {
    method: 'PUT',
    body: { profileKey: SHARED_KEY, defaultParameters: { temperature: 0.7 } },
  })
  assert.equal(saved.status, 200, saved.text)
  assertNoLeak(saved, [SHARED_SECRET, ic.group.namespace, cy.group.namespace])
  const savedSelection = (
    saved.body as { selection: { profileKey: string; defaultParameters: Record<string, unknown> } }
  ).selection
  assert.equal(savedSelection.profileKey, SHARED_KEY)
  assert.deepEqual(savedSelection.defaultParameters, { temperature: 0.7 })

  const icList = await harness.api(ic, '/selections')
  assert.equal(icList.status, 200, icList.text)
  assert.equal((icList.body as { selections: unknown[] }).selections.length, 1)

  const cyList = await harness.api(cy, '/selections')
  assert.equal(cyList.status, 200, cyList.text)
  assert.deepEqual((cyList.body as { selections: unknown[] }).selections, [])

  const memberDenied = await harness.api(ic, '/selections/text.generate', {
    cookie: member.cookie,
    method: 'PUT',
    body: { profileKey: SHARED_KEY, defaultParameters: { temperature: 0.5 } },
  })
  assert.equal(memberDenied.status, 403, memberDenied.text)
  assert.deepEqual(memberDenied.body, {
    code: 'ROLE_FORBIDDEN',
    message: '当前角色无权修改本工作台模型选择',
  })

  const badParam = await harness.api(ic, '/selections/text.generate', {
    method: 'PUT',
    body: { profileKey: SHARED_KEY, defaultParameters: { temperature: 99 } },
  })
  assert.equal(badParam.status, 400, badParam.text)

  const reset = await harness.api(ic, '/selections/text.generate/reset', { method: 'POST', body: {} })
  assert.equal(reset.status, 200, reset.text)
  const afterReset = await harness.api(ic, '/selections')
  assert.deepEqual((afterReset.body as { selections: unknown[] }).selections, [])
})

test('MP-005-C 模拟器拒绝业务身份伪造 model.admin 及错配 X-Catalog-Client-Id，日志无凭据泄露', async () => {
  const now = Math.floor(Date.now() / 1000)
  const forged = signJwt(privatePem, identityConfig.keyId, {
    iss: identityConfig.issuer,
    aud: identityConfig.audience,
    iat: now,
    exp: now + 30,
    clientId: identityConfig.clientId,
    environment: 'test',
    tenantId: identityConfig.tenantId,
    ownerNamespace: ic.group.namespace,
    actorId: ic.group.account.userId,
    scope: 'platform.probe model.admin',
  })
  const forgedRes = await fetch(`${harness.simulator.url}/v1/models/profiles`, {
    headers: {
      Authorization: `Bearer ${forged}`,
      'X-Tenant-ID': identityConfig.tenantId,
      'X-Namespace': ic.group.namespace,
      'X-Actor-ID': ic.group.account.userId,
    },
  })
  assert.equal(forgedRes.status, 401)

  const validAdmin = signJwt(platformAdminPrivatePem, platformAdminIdentityConfig.keyId, {
    iss: identityConfig.issuer,
    aud: identityConfig.audience,
    iat: now,
    exp: now + 30,
    clientId: platformAdminIdentityConfig.clientId,
    environment: 'test',
    tenantId: identityConfig.tenantId,
    ownerNamespace: identityConfig.ownerNamespace,
    actorId: 'platform-admin',
    scope: 'model.admin',
  })
  const badCatalog = await fetch(`${harness.simulator.url}/v1/models/profiles`, {
    headers: {
      Authorization: `Bearer ${validAdmin}`,
      'X-Tenant-ID': identityConfig.tenantId,
      'X-Namespace': identityConfig.ownerNamespace,
      'X-Actor-ID': 'platform-admin',
      'X-Catalog-Client-Id': 'wrong-business-client',
    },
  })
  assert.equal(badCatalog.status, 403)

  const output = harness.output()
  for (const secret of [SHARED_SECRET, adminToken, privatePem, platformAdminPrivatePem]) {
    assert.ok(!output.includes(secret), `日志不得泄露敏感信息 ${secret.slice(0, 12)}`)
  }
})

test('SH-004 工作台按已授权档案保存 max_tokens，拒绝非法值且不覆盖原选择', async () => {
  const save = (defaultParameters: Record<string, unknown>) =>
    harness.api(cy, '/selections/text.generate', {
      method: 'PUT',
      body: { profileKey: SHARED_KEY, defaultParameters },
    })
  const defaults = { max_tokens: 768, temperature: 0 }
  const result = await save(defaults)
  assert.equal(result.status, 200, result.text)
  const saved = (result.body as { selection: { defaultParameters: unknown } }).selection
  assert.deepEqual(saved.defaultParameters, defaults)
  const read = async () => {
    const reply = await harness.api(cy, '/selections')
    assert.equal(reply.status, 200)
    assertNoLeak(reply, [SHARED_SECRET, cy.group.namespace])
    assert.deepEqual((reply.body as { selections: unknown[] }).selections, [saved])
  }
  await read()
  for (const value of [0, -1, 32769, 1.5, '768', true, null, [768], { token: 'synthetic' }]) {
    const rejected = await save({ max_tokens: value })
    assert.equal(rejected.status, 400)
  }
  for (const name of [
    'token',
    'access_token',
    'max_token',
    'max_tokens_key',
    'MAX_TOKENS',
    'max_tokens.secret',
    'apiKey',
    'credential',
    'unlisted',
    'constructor',
  ]) {
    assert.equal((await save({ [name]: 1 })).status, 400, name)
  }
  assert.equal((await save({ temperature: { max_tokens: 1 } })).status, 400)
  await read()
})

test('SH-004 max_tokens 必须由所选可用档案显式声明为整数并符合该档案上下界', async () => {
  const profileKey = 'bounded-selection'
  const ns = ic.group.namespace
  const save = async (defaultParameters: Record<string, unknown>, status: number) => {
    const r = await harness.api(ic, '/selections/text.generate', {
      method: 'PUT',
      body: { profileKey, defaultParameters },
    })
    assert.equal(r.status, status, r.text)
  }
  harness.simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey,
    modelId: 'bounded-chat',
    provider: 'http',
    credentialAlias: 'vendor-shared',
    parameters: { access_token: { type: 'integer' } },
  })
  await save({ max_tokens: 8 }, 400)
  await save({ access_token: 8 }, 400)
  harness.simulator.publish(ns, profileKey, { parameters: { max_tokens: { type: 'number' } } })
  await save({ max_tokens: 8 }, 400)
  harness.simulator.publish(ns, profileKey, {
    parameters: { max_tokens: { type: 'integer', min: 7, max: 12 } },
  })
  await save({ max_tokens: 6 }, 400)
  await save({ max_tokens: 7 }, 200)
  await save({ max_tokens: 12 }, 200)
  await save({ max_tokens: 13 }, 400)
  harness.simulator.setAuthorization(ns, profileKey, 'revoked', null)
  await save({ max_tokens: 9 }, 403)
  const reply = await harness.api(ic, '/selections')
  assert.equal(reply.status, 200)
  const { selections } = reply.body as { selections: { defaultParameters: unknown }[] }
  assert.deepEqual(
    selections.map((s) => s.defaultParameters),
    [{ max_tokens: 12 }],
  )
})
