import assert from 'node:assert/strict'
import { test } from 'node:test'
import { policyFingerprintOf } from '../src/policy-fingerprint.ts'

const BASE = {
  schema: { cache: 'qa-demo-v1' },
  scope: {
    ownerNamespace: 'ns_1',
    workspaceId: 'ws_1',
    workbench: 'cy',
    projectId: 'prj_1',
    userId: 'usr_1',
  },
  media: { sha256: 'a'.repeat(64), versionId: 'av_1' },
  model: {
    profileKey: 'profile-a',
    configVersion: 1,
    modelId: 'model-a',
    provider: 'provider-a',
    parameters: { language: 'zh', punctuation: true },
  },
  voice: { key: 'voice-a' },
  timeGranularity: { unit: 'millisecond', contract: '0.4.0' },
  authorizationBoundary: {
    action: 'write',
    state: 'active',
    authorized: true,
    expiresAt: null,
  },
  recipe: { id: 'recipe-a', version: 1 },
}

test('策略指纹确定且不受对象键顺序影响', () => {
  const digest = policyFingerprintOf(BASE)
  assert.match(digest, /^[a-f0-9]{64}$/u)
  const reordered = {
    recipe: BASE.recipe,
    authorizationBoundary: BASE.authorizationBoundary,
    timeGranularity: BASE.timeGranularity,
    voice: BASE.voice,
    model: {
      parameters: { punctuation: true, language: 'zh' },
      provider: 'provider-a',
      modelId: 'model-a',
      configVersion: 1,
      profileKey: 'profile-a',
    },
    media: BASE.media,
    scope: BASE.scope,
    schema: BASE.schema,
  }
  assert.equal(digest, policyFingerprintOf(reordered))
  assert.ok(!digest.includes('profile-a'))
  assert.ok(!digest.includes('voice-a'))
})

test('策略指纹对作用域、媒体、模型、音色、粒度、授权和配方变化敏感', () => {
  const digest = policyFingerprintOf(BASE)
  const variants = [
    { ...BASE, scope: { ...BASE.scope, userId: 'usr_2' } },
    { ...BASE, scope: { ...BASE.scope, projectId: 'prj_2' } },
    { ...BASE, scope: { ...BASE.scope, workbench: 'ic' } },
    { ...BASE, media: { ...BASE.media, versionId: 'av_2' } },
    { ...BASE, media: { ...BASE.media, sha256: 'b'.repeat(64) } },
    { ...BASE, model: { ...BASE.model, configVersion: 2 } },
    { ...BASE, model: { ...BASE.model, modelId: 'model-b' } },
    { ...BASE, model: { ...BASE.model, profileKey: 'profile-b' } },
    { ...BASE, model: { ...BASE.model, parameters: { language: 'en', punctuation: true } } },
    { ...BASE, voice: { key: 'voice-b' } },
    { ...BASE, timeGranularity: { unit: 'second', contract: '0.4.0' } },
    {
      ...BASE,
      authorizationBoundary: { ...BASE.authorizationBoundary, expiresAt: '2027-01-01T00:00:00Z' },
    },
    { ...BASE, authorizationBoundary: { ...BASE.authorizationBoundary, authorized: false } },
    { ...BASE, recipe: { id: 'recipe-b', version: 1 } },
    { ...BASE, schema: { cache: 'qa-demo-v2' } },
  ]
  for (const variant of variants) {
    assert.notEqual(policyFingerprintOf(variant), digest)
  }
})

test('策略指纹拒绝进入敏感字段且不输出明文凭据', () => {
  for (const secret of [
    { credentialAlias: 'vendor-secret' },
    { secret: 'top-secret' },
    { nested: { accessToken: 'token-value' } },
    { headers: { Authorization: 'Bearer value' } },
    { apiKey: 'key-value' },
    { signedUrl: 'https://example.test/?signature=abc' },
  ]) {
    assert.throws(() => policyFingerprintOf({ ...BASE, ...secret }), /敏感/u)
  }
  assert.doesNotThrow(() =>
    policyFingerprintOf({
      ...BASE,
      authorizationBoundary: { state: 'active', authorized: true, expiresAt: null },
    }),
  )
  const digest = policyFingerprintOf({ ...BASE, userNote: 'plain text input' })
  assert.ok(!digest.includes('plain text input'))
})
