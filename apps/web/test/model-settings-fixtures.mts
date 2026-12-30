export const SECRET_MARKER = 'SYNTHETIC-SECRET-MARKER-7f3a'

export function draftConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: 'vendor-a',
    modelId: 'text-basic',
    credentialAlias: 'vendor-a-primary',
    capabilities: ['text.generate'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
    },
    rateLimit: { maxRequests: 10, windowMs: 60000 },
    providerOptions: { region: 'local', apiKey: SECRET_MARKER, nested: { token: SECRET_MARKER, keep: 1 } },
    ...overrides,
  }
}

export function adminProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    profileKey: 'chat-default',
    purpose: 'text.generate',
    displayName: '默认文本模型',
    draft: draftConfig(),
    publishedVersion: 1,
    enabled: true,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    draftUpdatedBy: 'user-owner',
    draftUpdatedAt: '2026-12-24T00:00:00.000Z',
    createdBy: 'user-owner',
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
    apiKey: SECRET_MARKER,
    ...overrides,
  }
}

export function modelInvocationFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    invocationId: 'inv-usage-1',
    status: 'succeeded',
    purpose: 'text.generate',
    profileKey: 'bailian-chat',
    configVersion: 1,
    provider: 'bailian',
    modelId: 'chat-fixture',
    credentialAlias: 'bailian-primary',
    parameters: { prompt: '你好' },
    inputDigest: 'sha256:usage',
    providerRequestId: 'req-usage-1',
    cancelRequested: false,
    output: { text: '结果' },
    error: null,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:01.000Z',
    completedAt: '2026-12-25T00:00:01.000Z',
    ...overrides,
  }
}
