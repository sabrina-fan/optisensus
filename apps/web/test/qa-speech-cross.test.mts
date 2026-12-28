import { EventEmitter, once } from 'node:events'
import { speechReader } from './support/qa-speech-cross-http.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test, type TestContext } from 'node:test'
import { startLocalStack } from './support/qa-cy-local-stack.mts'
import { ensureModelProfile } from './support/qa-cy-local-stack-platform.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import {
  createProject,
  inviteMember,
  acceptInvitation,
  listProjects,
  updateMemberRole,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
} from './support/permissions-web-api.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import type { SummaryView } from '../../api/test/support/budgeted-call-http-fixtures.mts'

type UnifiedUsageDetail = {
  usageId: string
  state: string
  receipts: { providerRequestId: string }[]
  totals: { unit: string; measured: number }[]
}
type Order = Record<string, unknown> & { status: string; usageId: string }

function syntheticAudio() {
  const audio = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=6:sample_rate=16000',
      '-f',
      'wav',
      'pipe:1',
    ],
    { timeout: 10000 },
  )
  audio.writeUInt32LE(audio.length - 8, 4)
  // ffmpeg 输出到管道时 WAV 头中的两个长度为占位值。
  const data = audio.indexOf('data')
  assert.ok(data >= 0)
  audio.writeUInt32LE(audio.length - data - 8, data + 4)
  return audio
}

async function startSpeech(t: TestContext) {
  const audio = syntheticAudio()
  const requests: Record<string, unknown>[] = []
  const events = new EventEmitter()
  const speech = {
    uploaded: () => events.emit('uploaded'),
    audio,
    dropPath: '/v1/speech/syntheses',
    provider: (body: Record<string, unknown>, base: string) => {
      requests.push(body)
      return body.purpose === 'speech.analyze'
        ? {
            voiceIntervals: [{ beginMs: 0, endMs: 6000 }],
            words: [{ text: '测试', beginMs: 120, endMs: 900 }],
          }
        : body.purpose === 'speech.synthesize'
          ? { audio: { url: base + '/qa-speech.wav', contentType: 'audio/wav' } }
          : undefined
    },
  }
  const stack = await startLocalStack({ speech, keepWorkspaceOnClose: false })
  t.after(async () => {
    assert.equal((await stack.stop()).workspaceRemoved, true)
  })
  return { stack, audio, events, speech, requests }
}

async function setup(t: TestContext) {
  const fixture = await startSpeech(t)
  const { stack, audio } = fixture
  const { apiBase, modelAdmin } = stack
  await ensurePlatformAdminSession(apiBase, stack.secrets.adminToken)
  const a = await createSessionAccount(apiBase, 'qa-a@example.test', '甲')
  const manager = await createSessionAccount(apiBase, 'qa-admin@example.test', '空间负责人')
  const workspaceId = await createWorkspace(apiBase, manager.email, '合成测试')
  const namespace = await grantEntitlement(apiBase, manager.cookie, workspaceId, 'cy')
  await acceptInvitation(
    apiBase,
    a.cookie,
    await inviteMember(apiBase, manager.cookie, workspaceId, a.email, 'admin'),
  )
  const setRole = (role: 'viewer' | 'admin') =>
    updateMemberRole(apiBase, manager.cookie, workspaceId, a.userId, role)
  const b = await createSessionAccount(apiBase, 'qa-b@example.test', '乙')
  await acceptInvitation(
    apiBase,
    b.cookie,
    await inviteMember(apiBase, a.cookie, workspaceId, b.email, 'member'),
  )
  const project = await createProject(apiBase, a.cookie, workspaceId, 'cy', '语音协作')
  assert.ok(
    (await listProjects(apiBase, b.cookie, workspaceId, 'cy')).projects.some((p) => p.id === project.id),
  )
  const asset = await uploadCyAsset(apiBase, a.cookie, workspaceId, project.id, {
    bytes: audio,
    fileName: 'tone.wav',
    contentType: 'audio/wav',
    name: '合成音频',
    category: 'audio',
    purpose: 'reference',
  })
  const owner = speechReader(stack, namespace, a.userId)
  const other = speechReader(stack, namespace, b.userId)
  const { grant: issued } = (await owner('/v1/storage/assets/' + asset.versionId + '/read-grants', 201, {
    purpose: 'transfer',
  })) as { grant: { url: string; expiresAt: string } }
  const identity = { sha256: asset.sha256, byteSize: audio.length, objectVersion: asset.versionId }
  const grant = { url: issued.url, expiresAt: issued.expiresAt, ...identity }
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/cy'
  const summary = async () =>
    (await permissionApiRequest(apiBase, base + '/usage/summary', { cookie: a.cookie })).body as SummaryView
  return {
    ...fixture,
    apiBase,
    modelAdmin,
    a,
    b,
    workspaceId,
    identity,
    grant,
    summary,
    owner,
    other,
    base,
    setRole,
  }
}

type Fixture = Awaited<ReturnType<typeof setup>>
function scenarios(grant: Fixture['grant']) {
  return [
    {
      name: 'synthesis',
      route: 'syntheses',
      profileKey: 'synthesis-default',
      purpose: 'speech.synthesize',
      modelId: 'qa-tts',
      parameters: {
        voice: { type: 'enum', enum: ['test-voice'] },
        rate: { type: 'number', min: 0.5, max: 2 },
      },
      input: { synthesis: { text: '合成样例。', voice: 'test-voice', rate: 1.25 } },
    },
    {
      name: 'transcription',
      route: 'transcriptions',
      profileKey: 'transcription-default',
      purpose: 'speech.transcribe',
      modelId: 'qacy-asr-synthetic-v1',
      parameters: {},
      input: { source: { readGrant: grant } },
    },
    {
      name: 'analysis',
      route: 'analyses',
      profileKey: 'analysis-default',
      purpose: 'speech.analyze',
      modelId: 'qa-analysis',
      parameters: {},
      input: { source: { readGrant: grant }, analysis: { silence: { noiseDb: -33 } } },
    },
  ]
}

type Profile = ReturnType<typeof scenarios>[number]

async function loseReceipt(fixture: Fixture, profile: Profile) {
  const { events, speech, modelAdmin, stack, apiBase, a, b, workspaceId, base, summary } = fixture
  const path = '/speech/' + profile.route
  const uploaded =
    profile.name === 'synthesis'
      ? undefined
      : once(events, 'uploaded', { signal: AbortSignal.timeout(20000) })
  speech.dropPath = '/v1' + path
  if (profile.name !== 'transcription') await ensureModelProfile(modelAdmin, profile, stack.providerBase)
  await configureWebModelBudget(apiBase, a, {
    workspaceId,
    workbench: 'cy',
    alsoFund: [b.userId],
    model: profile.modelId,
    operation: profile.purpose,
    taskKind: 'speech',
    terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
  })
  const body = {
    idempotencyKey: 'qa-lost-' + profile.name,
    ...profile.input,
    model: { purpose: profile.purpose, profileKey: profile.profileKey, parameters: {} },
  }
  const submit = () => permissionApiRequest(apiBase, base + path, { cookie: a.cookie, method: 'POST', body })
  const revoke = async () => {
    assert.equal(
      (
        await modelAdmin.request('POST', '/v1/models/profiles/' + profile.profileKey + '/authorization', {
          state: 'revoked',
        })
      ).status,
      200,
    )
  }
  const lost = await submit()
  assert.equal(lost.status, 503, String(lost.body.code))
  assert.equal(
    stack.proxyLogs.filter((l) => l.path === '/v1' + path && l.injected === 'speechReceipt').length,
    1,
  )
  const before = (await summary()).reservations.find((r) => r.model === profile.modelId)
  assert.equal(before?.status, 'reserved')
  assert.equal(before.usageId, null)
  assert.equal(before.estimatedAmount, 100)

  const refused = await permissionApiRequest(apiBase, base + path, { cookie: b.cookie, method: 'POST', body })
  assert.equal(refused.status, 403, String(refused.body.code))
  assert.equal(refused.body.code, 'SPEECH_ACCESS_DENIED')
  if (profile.name === 'synthesis') await revoke()
  else await uploaded
  return { path, body, submit, revoke, before }
}

type Attempt = Awaited<ReturnType<typeof loseReceipt>>
async function recover(fixture: Fixture, profile: Profile, attempt: Attempt) {
  const { identity, owner, other, stack, apiBase, a, b, base } = fixture
  const { path, body, submit } = attempt
  const lookup = '/v1' + path + '/lookup'
  const compact = profile.name === 'synthesis' ? body : { ...body, source: { readGrant: identity } }
  const count = stack.providerLogs.length
  const original = await owner(lookup, 200, compact)
  await other(lookup, 404, compact)
  const mismatch =
    profile.name === 'synthesis'
      ? { synthesis: { ...profile.input.synthesis, rate: 1.5 } }
      : profile.name === 'analysis'
        ? { analysis: { silence: { noiseDb: -40 } } }
        : { normalization: { sampleRate: 8000 } }
  const conflict = await owner(lookup, 409, { ...compact, ...mismatch })
  assert.equal(conflict.code, 'SPEECH_IDEMPOTENCY_CONFLICT')
  assert.equal(stack.providerLogs.length, count)
  const start = stack.proxyLogs.length
  const recovered = await submit()
  const replay = stack.proxyLogs
    .slice(start)
    .filter((l) => l.method === 'POST' && l.path.startsWith('/v1/speech/'))
    .map((l) => l.path)
  assert.equal(
    stack.proxyLogs.slice(start).filter((l) => l.method === 'POST' && l.path === lookup && l.status === 200)
      .length,
    1,
  )
  assert.equal(recovered.status, 202, String(recovered.body.code))
  const result = recovered.body[profile.name] as Order
  const id = result[profile.name + 'Id']
  assert.ok(typeof id === 'string' && id.length > 0)
  assert.equal((original[profile.name] as Order)[profile.name + 'Id'], id)
  const denied = await permissionApiRequest(apiBase, base + path + '/' + id, { cookie: b.cookie })
  assert.equal(denied.status, 404, String(denied.body.code))
  if (profile.name !== 'synthesis') {
    assert.equal(result.status, 'normalizing')
    assert.equal(stack.providerLogs.length, count)
    await fixture.setRole('viewer')
    const limited = await permissionApiRequest(apiBase, base + path + '/' + id, { cookie: a.cookie })
    assert.equal(limited.status, 200)
    assert.equal((limited.body[profile.name] as Order).status, 'normalizing')
    assert.equal(stack.providerLogs.length, count, '只读成员刷新不得向供应商发单')
    await fixture.setRole('admin')
  }
  const read = await permissionApiRequest(apiBase, base + path + '/' + id, { cookie: a.cookie })
  assert.equal(read.status, 200, String(read.body.code))
  const final = read.body[profile.name] as Order
  assert.equal(final[profile.name + 'Id'], id)
  assert.equal(final.status, 'succeeded')
  assert.ok(final.usageId)
  return { final, lookup, compact, start, replay }
}

type Recovery = Awaited<ReturnType<typeof recover>>
async function checkRevoked(fixture: Fixture, profile: Profile, attempt: Attempt, recovery: Recovery) {
  const { owner, stack, apiBase, a, base } = fixture
  const { path, body, submit, revoke } = attempt
  const { final, lookup, compact, start } = recovery
  if (profile.name !== 'synthesis') await revoke()
  const blocked = await permissionApiRequest(apiBase, base + path, {
    method: 'POST',
    cookie: a.cookie,
    body: { ...body, idempotencyKey: body.idempotencyKey + '-new' },
  })
  assert.equal(blocked.status, 403, String(blocked.body.code))
  assert.equal(blocked.body.code, 'MODEL_AUTHORIZATION_REVOKED')
  if (profile.name === 'transcription') {
    const found = await owner(lookup, 200, compact)
    assert.deepEqual(found.transcription, final)
    const reread = await permissionApiRequest(apiBase, base + path + '/' + String(final.transcriptionId), {
      cookie: a.cookie,
    })
    assert.equal(reread.status, 200)
    assert.deepEqual(reread.body.transcription, final)
  }
  const again = await submit()
  assert.equal(again.status, 202)
  assert.deepEqual(again.body[profile.name], final)
  assert.equal(
    stack.proxyLogs.slice(start).filter((l) => l.method === 'POST' && l.path === '/v1' + path).length,
    0,
  )
}

function checkProvider(fixture: Fixture, profile: Profile, final: Order) {
  const { stack, requests, identity } = fixture
  const providers = stack.providerLogs.filter((log) => log.purpose === profile.purpose)
  assert.equal(providers.length, 1)
  assert.ok(providers[0])
  assert.equal(providers[0].status, 200)
  assert.equal(providers[0].invocationId, final.modelInvocationId)
  const request = requests.find((r) => r.purpose === profile.purpose)
  assert.ok(request)
  assert.equal(request.modelId, profile.modelId)
  if (profile.name === 'synthesis') {
    assert.deepEqual(request.input, { text: '合成样例。' })
    assert.deepEqual(request.parameters, { voice: 'test-voice', rate: 1.25 })
    assert.equal((final.audio as { sha256: string }).sha256, identity.sha256)
  } else {
    assert.deepEqual(final.source, identity)
    const normalized = final.normalizedAudio as { versionId: string; sha256: string; byteSize: number }
    assert.deepEqual(request.input, {
      assetVersionId: normalized.versionId,
      audioSha256: normalized.sha256,
      audioByteSize: normalized.byteSize,
      format: 'wav',
      sampleRate: 16000,
      channels: 1,
      durationMs: 6000,
      ...(profile.name === 'analysis' && { mode: 'speech.analysis' }),
    })
    if (profile.name === 'transcription')
      assert.deepEqual(
        (final.timeline as { sentences: { text: string }[] }).sentences.map((s) => s.text),
        ['今天天气很好。', '今天天气很好。'],
      )
    else assert.equal((final.analysis as { silence: { noiseDb: number } }).silence.noiseDb, -33)
  }
  return providers[0].providerRequestId
}

async function checkSettlement(fixture: Fixture, profile: Profile, attempt: Attempt, final: Order) {
  const { owner, other, summary } = fixture
  const { before } = attempt
  const providerRequestId = checkProvider(fixture, profile, final)
  assert.ok(providerRequestId)
  const detailPath = '/v1/usage/' + final.usageId + '/detail'
  const detail = (await owner(detailPath, 200)) as UnifiedUsageDetail
  assert.equal(detail.usageId, final.usageId)
  assert.equal(detail.state, 'settled')
  assert.equal(detail.receipts.length, 1)
  assert.equal(detail.receipts[0]?.providerRequestId, providerRequestId)
  assert.equal(detail.totals.find((total) => total.unit === 'provider_fee_micros')?.measured, 37)
  await other(detailPath, 404)
  const after = await summary()
  const sameModel = after.reservations.filter((r) => r.model === profile.modelId)
  assert.equal(sameModel.length, 2)
  assert.equal(
    sameModel.filter((r) => r.status === 'released' && r.usageId === null && r.settledAmount === 0).length,
    1,
  )
  const rows = sameModel.filter((r) => r.id === before.id)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.id, before.id)
  assert.equal(rows[0]?.usageId, final.usageId)
  assert.equal(rows[0]?.executionId, providerRequestId)
  assert.equal(rows[0]?.status, 'settled')
  assert.equal(rows[0]?.settledAmount, 37)
  assert.equal(after.ledgerEntries.filter((e) => e.taskId === before.taskId && e.kind === 'settle').length, 1)
}

test('MP-006/MP-010 同项目协作与语音原单隔离，丢回执后只读恢复、一次核销', { timeout: 150000 }, async (t) => {
  const fixture = await setup(t)
  await t.test('同批次启动冲突不能关闭原有数据库或删除工作目录', async () => {
    await assert.rejects(startLocalStack({ runId: fixture.stack.runId }), { code: 'EEXIST' })
  })
  for (const profile of scenarios(fixture.grant)) {
    await t.test(profile.name, { timeout: 30000 }, async (sub) => {
      const attempt = await loseReceipt(fixture, profile)
      const recovery = await recover(fixture, profile, attempt)
      await checkRevoked(fixture, profile, attempt, recovery)
      await checkSettlement(fixture, profile, attempt, recovery.final)
      await sub.test('工作台丢号重放只允许查单', { timeout: 2000 }, () => {
        assert.deepEqual(recovery.replay, [recovery.lookup])
      })
    })
  }
})
