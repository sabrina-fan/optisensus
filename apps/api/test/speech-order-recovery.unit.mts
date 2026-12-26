import { generateKeyPairSync } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { IdentityService } from '../src/identity.service.ts'
import { PlatformGatewayService } from '../src/platform-gateway.service.ts'
import { BudgetedCallService } from '../src/budgeted-call.service.ts'
import type { TaskDatabaseService } from '../src/task-database.service.ts'
import {
  responseWith,
  validTranscription,
  analysisResponseWith,
  validAnalysis,
  sha,
  synthesisResponseWith,
  validSynthesis,
} from './support/mp-006-view-fixtures.mts'

const scope = { workspaceId: 'ws', workbench: 'ic', ownerNamespace: 'ic', projectId: 'project' }
const caller = { actorId: 'author', ownerNamespace: 'ic' }
const source = { readGrant: { objectVersion: 'src-1', byteSize: 32078, sha256: sha } }
const analysis = {
  idempotencyKey: 'analysis-original',
  model: {
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    parameters: { language_hints: ['zh'] },
  },
  source,
  analysis: { silence: { noiseDb: -45, minDurationMs: 620 } },
}
const synthesis = {
  idempotencyKey: 'synthesis-original',
  model: { purpose: 'speech.synthesize', profileKey: 'synthesis-default', parameters: {} },
  synthesis: { text: '你好，世界', voice: 'authorized-voice-a', rate: 1.25 },
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setup(
  payload: unknown,
  status = 200,
  existing?: Record<string, unknown>,
  tokenScope = 'platform.probe',
) {
  const identity = new IdentityService()
  vi.spyOn(identity, 'serviceJwtConfig').mockReturnValue({
    privateKey: generateKeyPairSync('ed25519').privateKey,
    keyId: 'local',
    issuer: 'test',
    audience: 'test',
    clientId: 'test',
    environment: 'test',
    tenantId: 'local',
    ownerNamespace: 'ic',
    scope: tokenScope,
    ttlSeconds: 60,
  })
  const requests: { path: string; method: string; body: unknown; scope: string }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get('authorization')!.split('.')[1]!
    const claims: unknown = JSON.parse(Buffer.from(token, 'base64url').toString())
    if (!claims || typeof claims !== 'object' || !('scope' in claims) || typeof claims.scope !== 'string')
      throw new Error('missing scope')
    requests.push({
      path: new URL(url).pathname,
      method: init.method!,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      scope: claims.scope,
    })
    return Response.json(payload, { status })
  })
  const store = {
    listScopedReservations: async (taskId: string) =>
      existing
        ? [
            {
              ...scope,
              taskId,
              userId: 'author',
              status: 'reserved',
              usageId: null,
              executionId: null,
              ...existing,
            },
          ]
        : [],
    markBudgetReview: vi.fn(),
    bindSpeechOrder: vi.fn(async () => []),
    reserveCallBudget: vi.fn(async (): Promise<Record<string, unknown>[]> => []),
  }
  const database = { store: async () => store } as unknown as TaskDatabaseService
  const api = new PlatformGatewayService(identity, new BudgetedCallService(database)).forSpeech(
    scope,
    caller.actorId,
  )
  return { api, requests, store }
}

it('分析丢号用原身份和音频摘要只读查单，完整授权不出站', async () => {
  const { api, requests, store } = setup(analysisResponseWith(validAnalysis()))
  const input = {
    ...analysis,
    source: {
      readGrant: { ...source.readGrant, url: 'https://example.invalid/a', expiresAt: '2025-01-01T00:00:00Z' },
    },
  }
  expect((await api.lookupAnalysis(caller, input, 'trace-test')).analysisId).toBe('spa_test_001')
  expect(requests).toEqual([
    {
      path: '/v1/speech/analyses/lookup',
      method: 'POST',
      scope: 'platform.probe speech.read',
      body: {
        ...analysis,
        contractVersion: '0.5.0',
        context: {
          clientId: 'test',
          environment: 'test',
          tenantId: 'local',
          namespace: 'ic',
          actorId: 'author',
          traceId: 'trace-test',
        },
      },
    },
  ])
  expect(store.reserveCallBudget).not.toHaveBeenCalled()
  expect(store.bindSpeechOrder).toHaveBeenCalledWith(
    expect.objectContaining({ replayUserId: 'author', orderKey: 'speech_analysis:spa_test_001' }),
  )
})
it('合成以原文、音色、语速和模型参数只读找回', async () => {
  const { api, requests } = setup(synthesisResponseWith(validSynthesis()))
  expect((await api.lookupSynthesis(caller, synthesis, 'trace-test')).synthesisId).toBe('syn_test_001')
  expect(requests).toEqual([
    {
      path: '/v1/speech/syntheses/lookup',
      method: 'POST',
      scope: 'platform.probe speech.read',
      body: {
        ...synthesis,
        contractVersion: '0.5.0',
        context: {
          clientId: 'test',
          environment: 'test',
          tenantId: 'local',
          namespace: 'ic',
          actorId: 'author',
          traceId: 'trace-test',
        },
      },
    },
  ])
})
it.each([
  { analysis: { silence: { noiseDb: -30 } } },
  { normalization: { sampleRate: 8000 } },
  { source: { readGrant: { ...source.readGrant, byteSize: 1 } } },
])('拒绝分析回执与原请求不符 %j', async (change) => {
  const { api, store } = setup(analysisResponseWith(validAnalysis()))
  await expect(api.lookupAnalysis(caller, { ...analysis, ...change }, 'trace-test')).rejects.toMatchObject({
    code: 'PLATFORM_RESPONSE_INVALID',
  })
  expect(store.bindSpeechOrder).not.toHaveBeenCalled()
})
it('丢号预留在撤权或换模后跳过当前目录和新预留', async () => {
  const { api, requests, store } = setup(synthesisResponseWith(validSynthesis()), 200, { model: 'retired' })
  expect((await api.submitSynthesis(caller, synthesis, 'trace-test')).synthesisId).toBe('syn_test_001')
  expect(requests.map((r) => r.path)).toEqual(['/v1/speech/syntheses/lookup'])
  expect(store.reserveCallBudget).not.toHaveBeenCalled()
})
const known = { metadata: { speechOrder: 'speech_analysis:spa_test_001' } }
it('分析已有关联号只 GET 原单', async () => {
  const { api, requests } = setup(analysisResponseWith(validAnalysis()), 200, known)
  await api.lookupAnalysis(caller, analysis, 'trace-test')
  expect(requests.map((r) => [r.method, r.path])).toEqual([['GET', '/v1/speech/analyses/spa_test_001']])
})
it('已知单号不得返回别单', async () => {
  const { api, store } = setup(
    analysisResponseWith({ ...validAnalysis(), analysisId: 'spa_other' }),
    200,
    known,
  )
  await expect(api.lookupAnalysis(caller, analysis, 'trace-test')).rejects.toMatchObject({ status: 502 })
  expect(store.bindSpeechOrder).not.toHaveBeenCalled()
})
it('旧预留查无不再提交，保留 404 并明确待核对', async () => {
  const { api, requests, store } = setup({ code: 'SPEECH_SYNTHESIS_NOT_FOUND' }, 404, { model: 'retired' })
  await expect(api.submitSynthesis(caller, synthesis, 'trace-test')).rejects.toMatchObject({
    status: 404,
    message: '原语音任务待核对，请勿重新提交',
  })
  expect(store.markBudgetReview).toHaveBeenCalledOnce()
  expect(requests.map((r) => r.path)).toEqual(['/v1/speech/syntheses/lookup'])
})
it('同键换参保留 409，不重提', async () => {
  const { api, requests } = setup({ code: 'SPEECH_IDEMPOTENCY_CONFLICT' }, 409, {})
  await expect(api.lookupAnalysis(caller, analysis, 'trace-test')).rejects.toMatchObject({
    status: 409,
    code: 'SPEECH_IDEMPOTENCY_CONFLICT',
  })
  expect(requests).toHaveLength(1)
})
it('绑定身份不能替换，不能按已知号读取别人的回执', async () => {
  const { api, requests } = setup(synthesisResponseWith(validSynthesis()))
  const other = { ...caller, actorId: 'stranger' }
  await expect(api.lookupSynthesis(other, synthesis, 'trace-test')).rejects.toMatchObject({ status: 403 })
  await expect(api.getSynthesis(other, 'syn_test_001', 'trace-test')).rejects.toMatchObject({ status: 403 })
  expect(requests).toHaveLength(0)
})
it('预检后并发已有在途预留，不能第二次执行', async () => {
  const { api, requests, store } = setup(synthesisResponseWith(validSynthesis()))
  store.reserveCallBudget.mockResolvedValueOnce([
    { ...scope, userId: 'author', usageId: null, metadata: { pendingSubmissions: ['first'] } },
  ])
  await api.submitSynthesis(caller, synthesis, 'trace-test')
  expect(requests.map((r) => r.path)).toEqual(['/v1/speech/syntheses/lookup'])
})
it('按号读取也要拒绝删除旧单非默认的静音设置', async () => {
  const { api, store } = setup(analysisResponseWith(validAnalysis()), 200, known)
  await expect(api.lookupAnalysis(caller, { ...analysis, analysis: {} }, 'trace-test')).rejects.toMatchObject(
    { status: 409 },
  )
  expect(store.bindSpeechOrder).not.toHaveBeenCalled()
})
it.each([
  { voice: 'other' },
  { text: '你好，世界 ' },
  { rate: 1 },
  { profileKey: 'switched' },
  { parameters: { extra: 1 } },
])('合成回执换参 %j 不得补账', async (change) => {
  const { api, store } = setup(synthesisResponseWith({ ...validSynthesis(), ...change }))
  await expect(api.lookupSynthesis(caller, synthesis, 'trace-test')).rejects.toMatchObject({ status: 502 })
  expect(store.bindSpeechOrder).not.toHaveBeenCalled()
})
it('预留不属于原发起人时不出站', async () => {
  const { api, requests } = setup(synthesisResponseWith(validSynthesis()), 200, { userId: 'other' })
  await expect(api.submitSynthesis(caller, synthesis, 'trace-test')).rejects.toMatchObject({ status: 403 })
  expect(requests).toHaveLength(0)
})
it('查单不接受提交的 202', async () => {
  const { api, store } = setup(synthesisResponseWith(validSynthesis()), 202)
  await expect(api.lookupSynthesis(caller, synthesis, 'trace-test')).rejects.toMatchObject({ status: 502 })
  expect(store.bindSpeechOrder).not.toHaveBeenCalled()
})

it('已知的转写单号也不能用另一种标准化采样率对账', async () => {
  const { api, store, requests } = setup(responseWith(validTranscription()), 200, {
    metadata: { speechOrder: 'speech_transcription:spc_test_001' },
  })
  const input = {
    idempotencyKey: 'original',
    model: { ...analysis.model, purpose: 'speech.transcribe', profileKey: 'transcription-default' },
    source,
    normalization: { sampleRate: 8000 },
  }
  await expect(api.lookupTranscription(caller, input, 'trace-test')).rejects.toMatchObject({ status: 409 })
  expect(store.bindSpeechOrder).not.toHaveBeenCalled()
  expect(requests.map((r) => r.method)).toEqual(['GET'])
})

it('查单只签读权限，静态配置不能夹带语音执行权限', async () => {
  const { api, requests } = setup(
    synthesisResponseWith(validSynthesis()),
    200,
    undefined,
    'platform.probe speech.execute',
  )
  await api.lookupSynthesis(caller, synthesis, 'trace-limited')
  expect(requests.map((r) => r.scope)).toEqual(['platform.probe speech.read'])
})

it('主动查无原单不改变已有账本，只有再次提交遇到不明结果才补待核记录', async () => {
  const { api, requests, store } = setup({ code: 'SPEECH_SYNTHESIS_NOT_FOUND' }, 404, { model: 'retired' })
  await expect(api.lookupSynthesis(caller, synthesis, 'trace-test')).rejects.toMatchObject({ status: 404 })
  expect(store.markBudgetReview).not.toHaveBeenCalled()
  expect(requests.map((r) => r.path)).toEqual(['/v1/speech/syntheses/lookup'])
})
