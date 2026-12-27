import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { checkAnalysisRecovery } from './support/ic-015-speech-assertions.mts'
import { startRemakePeer } from './support/ic-015-peer.mts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  type RemakePlanHarness,
} from './support/remake-plan-http-harness.mts'
import { modelRequests } from './support/script-video-http-model-helpers.mts'

let h: RemakePlanHarness
before(async () => {
  h = await startRemakePlanHarness()
})
after(async () => h?.close())

async function fixture(name: string) {
  const sc = await h.scenario(name, 'ic')
  h.seedOcrProfiles(sc.group.namespace)
  h.seedSpeechProfiles(sc.group.namespace)
  const video = await h.uploadMedia(sc, {
    category: 'video',
    purpose: 'reference',
    fileName: 'recovery.mp4',
    contentType: 'video/mp4',
    bytes: syntheticMultiShotBytes(),
  })
  const ref = await h.refReq(sc, '', {
    method: 'POST',
    body: { assetId: video.asset.id, versionId: video.version.versionId },
  })
  assert.equal(ref.status, 201, ref.text)
  const referenceId = (ref.body as { reference: { id: string } }).reference.id
  const input = {
    referenceId,
    name,
    requestKey: 'same-key',
    cuts: [10, 40],
    ocrProfileKey: 'ocr-default',
    speechProfileKey: 'speech-analysis-default',
  }
  const post = (body: unknown = input) => h.planReq(sc, '', { method: 'POST', body })
  return { sc, input, post }
}

function speechPosts() {
  return h.modelSimulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/analyses')
}

test('IC-015 两个 API 进程同键并发只受理三镜 OCR 和一次语音', async (t) => {
  const { sc, input, post } = await fixture('parallel')
  const other = await startRemakePeer(t, h)
  const path =
    '/v1/workbench/workspaces/' +
    sc.group.workspaceId +
    '/workbenches/ic/projects/' +
    sc.project.id +
    '/remake-plans'
  const start = modelRequests(h.modelSimulator).length
  const speech = speechPosts().length
  const results = await Promise.all([
    post(),
    other.request(path, { method: 'POST', cookie: sc.group.account.cookie, body: input }),
  ])
  assert.ok(
    results.some((r) => r.status === 201),
    results.map((r) => r.status).join(','),
  )
  for (const result of results) {
    if (result.status === 409)
      assert.equal((result.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_CONFLICT')
    else assert.ok([200, 201].includes(result.status), result.text.slice(0, 100))
  }
  assert.equal(modelRequests(h.modelSimulator).length - start, 3)
  assert.equal(speechPosts().length - speech, 1)
  const replay = await post()
  assert.equal(replay.status, 200, replay.text)
  assert.equal(modelRequests(h.modelSimulator).length - start, 3)
  assert.equal(speechPosts().length - speech, 1)
})

test('IC-015 OCR 受理后丢回执，重启按原键查单，不重复上传或计量', async () => {
  const { post, sc } = await fixture('lost')
  const sim = h.modelSimulator
  const start = modelRequests(sim).length
  const at = sim.requests.length
  const assetsAt = h.platform.requests.length
  sim.loseNextResponseAfterCommit()
  const lost = await post()
  assert.equal(lost.status, 503, lost.text)
  const list = await h.planReq(sc, '')
  assert.deepEqual((list.body as { plans: unknown[] }).plans, [])
  await h.restart()
  const restored = await post()
  assert.equal(restored.status, 201, restored.text)
  const sent = modelRequests(sim).slice(start)
  assert.equal(sent.length, 3)
  const first = sent[0]!.body as { idempotencyKey: string }
  const lookup = sim.requests.slice(at).find((r) => r.path.endsWith('/invocations/lookup'))
  assert.ok(lookup)
  assert.equal(new URLSearchParams(lookup.search).get('idempotencyKey'), first.idempotencyKey)
  assert.ok(!restored.text.includes(first.idempotencyKey))
  assert.equal(
    h.platform.requests.slice(assetsAt).filter((r) => r.pathname === '/v1/storage/write-grants').length,
    3,
  )
  for (const entry of sent) {
    const { assetVersionId } = (entry.body as { input: { ocr: { sample: { assetVersionId: string } } } })
      .input.ocr.sample
    assert.equal(h.platform.version(assetVersionId)?.retentionClass, 'temp')
    assert.deepEqual(h.platform.activeHolds(assetVersionId), [])
  }
})

test('IC-015 同键换 OCR、语音档案、语音参数或输入冲突，空间独立', async () => {
  const { post, input } = await fixture('config')
  const original = await post()
  assert.equal(original.status, 201, original.text)
  const start = h.modelSimulator.requests.length
  for (const change of [
    { ocrProfileKey: 'ocr-blank' },
    { speechProfileKey: 'speech-analysis-review' },
    { speechOptions: { voice: { minSpeechMs: 280 } } },
    { cuts: [10] },
    { fontFamily: 'Arial' },
    { referenceId: 'other-ref' },
  ]) {
    const changed = await post({ ...input, ...change })
    assert.equal(changed.status, 409, JSON.stringify(change))
    assert.equal((changed.body as { code: string }).code, 'REMAKE_PLAN_REQUEST_CONFLICT')
  }
  assert.equal(h.modelSimulator.requests.length, start)
  const other = await fixture('other-space')
  assert.equal((await other.post()).status, 201)
})

test('IC-015 按受理键找回 pending，查单超时仍保留原编号，重开只查原单', async () => {
  const { post, input, sc } = await fixture('pending')
  const submit = () => post({ ...input, cuts: [], speechProfileKey: undefined })
  const sim = h.modelSimulator
  const start = modelRequests(sim).length
  sim.loseNextResponseAfterCommit()
  assert.equal((await submit()).status, 503)
  const op = sim.operations.findLast((o) => o.kind === 'submit')
  assert.ok(op)
  const saved = sim.invocation(sc.group.namespace, op.invocationId)
  assert.ok(saved)
  const pending = {
    ...invocationView(saved),
    status: 'pending',
    output: null,
    usage: null,
    completedAt: null,
  }
  sim.overrideNext(200, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-ic015-lookup',
    invocation: pending,
  })
  const waiting = await submit()
  assert.equal(waiting.status, 503, waiting.text.slice(0, 100))
  assert.equal((waiting.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
  sim.failNext(504, 'UPSTREAM_TIMEOUT')
  assert.ok((await submit()).status >= 500)
  await h.restart()
  const restored = await submit()
  assert.equal(restored.status, 201, restored.text)
  assert.equal(modelRequests(sim).length - start, 1)
  assert.ok(sim.requests.some((r) => r.method === 'GET' && r.path.endsWith('/' + saved.id)))
  assert.ok(restored.text.includes('合成字幕'))
})

for (const accepted of [false, true])
  test(
    accepted
      ? 'IC-015 语音受理后丢回执，同键只读恢复，已知分析编号后只查单'
      : 'IC-015 语音提交失联，明确查无且重新授权后同键补交，已知分析编号后只查单',
    async () => {
      const { sc, post, input } = await fixture(accepted ? 'speech-found' : 'speech-loss')
      const sim = h.modelSimulator
      const start = speechPosts().length
      const ocr = modelRequests(sim).length
      const at = sim.requests.length
      if (accepted) sim.loseNextSpeechResponseAfterCommit()
      else sim.loseNextAnalysisBeforeCommit()
      const lost = await post()
      assert.equal(lost.status, 503, lost.text)
      assert.equal((await post({ ...input, speechProfileKey: 'speech-analysis-review' })).status, 409)
      assert.equal(speechPosts().length - start, 1)
      const grants = h.platform.readGrants.length
      await h.restart()
      const recovered = await post()
      assert.equal(recovered.status, 201, recovered.text)
      checkAnalysisRecovery(h, at, grants, accepted)
      if (!accepted) {
        const sent = speechPosts()
          .slice(start)
          .map((r) => r.body as { idempotencyKey: string; source: { readGrant: { objectVersion: string } } })
        assert.equal(sent.length, 2)
        assert.equal(sent[0]!.idempotencyKey, sent[1]!.idempotencyKey)
        assert.equal(sent[0]!.source.readGrant.objectVersion, sent[1]!.source.readGrant.objectVersion)
      } else assert.equal(speechPosts().length - start, 1)
      assert.equal(modelRequests(sim).length - ocr, 3)
      const { plan } = recovered.body as { plan: { planId: string; activeAnalysisId: string } }
      assert.ok(plan.activeAnalysisId)
      const reconcile = () =>
        h.planReq(sc, '/' + plan.planId + '/analysis/reconcile', { method: 'POST', body: {} })
      sim.failNextSpeech(504, 'UPSTREAM_TIMEOUT')
      assert.ok((await reconcile()).status >= 500)
      assert.equal((await reconcile()).status, 200)
      assert.ok(sim.requests.some((r) => r.method === 'GET' && r.path.endsWith('/' + plan.activeAnalysisId)))
      assert.equal((await post()).status, 200)
      if (accepted) assert.equal(speechPosts().length - start, 1)
      else assert.equal(speechPosts().length - start, 2)
    },
  )

test('IC-015 重新分析丢回执后按原版本恢复，换参和并发编辑不覆盖分析', async () => {
  const { sc, post, input } = await fixture('reanalyze')
  const created = await post({ ...input, ocrProfileKey: undefined, speechProfileKey: undefined })
  assert.equal(created.status, 201, created.text)
  const { plan } = created.body as { plan: { planId: string } }
  const path = '/' + plan.planId
  const run = (ocrProfileKey = 'ocr-default') =>
    h.planReq(sc, path + '/analyze', {
      method: 'POST',
      body: { ocrProfileKey, cuts: [10, 40], speechProfileKey: 'speech-analysis-default' },
    })
  const sim = h.modelSimulator
  const start = modelRequests(sim).length
  const requestsAt = sim.requests.length
  sim.loseNextSpeechResponseAfterCommit()
  assert.equal((await run()).status, 503)
  const opened = await h.planReq(sc, path)
  assert.equal(opened.status, 200)
  assert.ok(!opened.text.includes('remake-speech-'))
  assert.equal((await run('ocr-blank')).status, 409)
  const edit = await h.planReq(sc, path, { method: 'PATCH', body: { expectedVersion: 1, name: '更名' } })
  assert.equal(edit.status, 409, edit.text.slice(0, 100))
  const grants = h.platform.readGrants.length
  const restored = await run()
  assert.equal(restored.status, 200, restored.text)
  assert.equal(h.platform.readGrants.length, grants)
  assert.deepEqual(
    sim.requests
      .slice(requestsAt)
      .filter((r) => r.path.startsWith('/v1/speech/'))
      .map((r) => r.path),
    ['/v1/speech/analyses', '/v1/speech/analyses/lookup'],
  )
  const { plan: updated } = restored.body as {
    plan: {
      activeAnalysisId: string
      analysis: { sound: { speech: { analysisId: string; status: string } } }
    }
  }
  assert.match(updated.activeAnalysisId, /^spa_sim_/u)
  assert.equal(updated.analysis.sound.speech.analysisId, updated.activeAnalysisId)
  assert.equal(updated.analysis.sound.speech.status, 'normalizing')
  assert.equal((restored.body as { plan: { latestVersion: number } }).plan.latestVersion, 2)
  assert.equal(modelRequests(sim).length - start, 3)
})

test('IC-015 本地预检失败释放未发出的受理占位，修正输入可再次创建', async () => {
  const { post, input } = await fixture('invalid-initial')
  const start = h.modelSimulator.requests.length
  const invalid = await post({ ...input, requireDepth: true })
  assert.equal(invalid.status, 422, invalid.text)
  assert.equal(h.modelSimulator.requests.length, start)
  const fixed = await post()
  assert.equal(fixed.status, 201, fixed.text)
})

test('IC-015 首次受理 pending 按编号查询成功，不写成阻断或重复提交', async () => {
  const { post, input, sc } = await fixture('accepted-pending')
  const sim = h.modelSimulator
  const body = { ...input, cuts: [], speechProfileKey: undefined }
  const seed = await post({ ...body, requestKey: 'seed' })
  assert.equal(seed.status, 201)
  const op = sim.operations.findLast((o) => o.kind === 'submit')
  assert.ok(op)
  const saved = sim.invocation(sc.group.namespace, op.invocationId)
  assert.ok(saved)
  const start = sim.requests.length
  sim.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-ic015-pending',
    replayed: false,
    invocation: { ...invocationView(saved), status: 'pending', output: null, usage: null, completedAt: null },
  })
  const done = await post(body)
  assert.equal(done.status, 201, done.text.slice(0, 100))
  assert.ok(done.text.includes('合成字幕'))
  assert.equal(
    sim.requests.slice(start).filter((r) => r.method === 'GET' && r.path.endsWith('/' + saved.id)).length,
    1,
  )
})

test('IC-015 首交失败，查询超时不补交，明确查无受理才补交同一帧和键', async () => {
  const { post } = await fixture('unknown')
  const sim = h.modelSimulator
  const start = modelRequests(sim).length
  const speech = speechPosts().length
  sim.failNextSubmit(503, 'PLATFORM_UNAVAILABLE')
  assert.equal((await post()).status, 503)
  sim.failNext(504, 'PLATFORM_UNAVAILABLE')
  const uncertain = await post()
  assert.equal(uncertain.status, 503, uncertain.text.slice(0, 100))
  assert.equal((uncertain.body as { code: string }).code, 'PLATFORM_UNAVAILABLE')
  assert.ok(sim.requests.at(-1)?.path.endsWith('/invocations/lookup'))
  assert.equal(modelRequests(sim).length - start, 1)
  assert.equal(speechPosts().length, speech)
  const restored = await post()
  assert.equal(restored.status, 201, restored.text.slice(0, 100))
  assert.equal((await post()).status, 200)
  const sent = modelRequests(sim).slice(start)
  assert.equal(sent.length, 4)
  const keys = sent.map((r) => (r.body as { idempotencyKey: string }).idempotencyKey)
  assert.equal(keys[0], keys[1])
  assert.equal(new Set(keys).size, 3)
  assert.deepEqual((sent[1]!.body as { input: unknown }).input, (sent[0]!.body as { input: unknown }).input)
  assert.equal(speechPosts().length - speech, 1)
})

for (const status of ['failed', 'cancelled'] as const) {
  test('IC-015 语音首次回执为 ' + status + ' 直接保存终态，重开不再查单', async (t) => {
    const { sc, input, post } = await fixture('speech-' + status)
    const sim = h.modelSimulator
    sim.setAnalysisScenario({ submitStatus: status })
    t.after(() => sim.setAnalysisScenario(undefined))
    const created = await post({ ...input, ocrProfileKey: undefined })
    assert.equal(created.status, 201, created.text.slice(0, 160))
    const plan = (
      created.body as {
        plan: { planId: string; analysisStatus: string; analysis: { sound: { speech: { status: string } } } }
      }
    ).plan
    assert.equal(plan.analysis.sound.speech.status, status)
    assert.equal(plan.analysisStatus, status)
    assert.ok(!created.text.includes('等待结果协调'))
    const start = sim.requests.length
    const opened = await h.planReq(sc, '/' + plan.planId + '/analysis/reconcile', {
      method: 'POST',
      body: {},
    })
    assert.equal(opened.status, 200)
    assert.deepEqual((opened.body as { plan: unknown }).plan, plan)
    assert.equal(sim.requests.length, start)
  })
}

test('IC-015 查单拒绝、超时、其他 404、unknown 或已有编号查无结果时不补交', async () => {
  const { post, input, sc } = await fixture('lookup-errors')
  const sim = h.modelSimulator
  const run = () => post({ ...input, cuts: [], speechProfileKey: undefined })
  const start = modelRequests(sim).length
  sim.loseNextResponseAfterCommit()
  assert.equal((await run()).status, 503)
  const op = sim.operations.findLast((o) => o.kind === 'submit')
  assert.ok(op)
  const saved = sim.invocation(sc.group.namespace, op.invocationId)
  assert.ok(saved)
  for (const [status, code, expected] of [
    [403, 'MODEL_ACCESS_DENIED', 'MODEL_ACCESS_DENIED'],
    [504, 'MODEL_INVOCATION_NOT_FOUND', 'PLATFORM_UNAVAILABLE'],
    [404, 'MODEL_PROFILE_NOT_FOUND', 'MODEL_PROFILE_NOT_FOUND'],
  ] as const) {
    sim.failNext(status, code)
    const failed = await run()
    assert.equal((failed.body as { code: string }).code, expected, failed.text.slice(0, 120))
  }
  sim.overrideNext(200, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-ic015-unknown',
    invocation: { ...invocationView(saved), status: 'unknown', output: null, usage: null, completedAt: null },
  })
  const unknown = await run()
  assert.equal(
    (unknown.body as { code: string }).code,
    'REMAKE_PLAN_ANALYSIS_PENDING',
    unknown.text.slice(0, 120),
  )
  sim.failNext(404, 'MODEL_INVOCATION_NOT_FOUND')
  assert.equal((await run()).status, 503)
  assert.ok(sim.requests.at(-1)?.path.endsWith('/' + saved.id))
  assert.equal((await run()).status, 201)
  assert.equal(modelRequests(sim).length - start, 1)
})

test('IC-015 补交仍未到达时保留原键，后续只查单', async () => {
  const { post, input } = await fixture('resubmit-once')
  const sim = h.modelSimulator
  const run = () => post({ ...input, cuts: [], speechProfileKey: undefined })
  const start = modelRequests(sim).length
  for (let i = 0; i < 2; i++) {
    sim.failNextSubmit(503, 'PLATFORM_UNAVAILABLE')
    const response = await run()
    assert.equal(
      (response.body as { code: string }).code,
      'PLATFORM_UNAVAILABLE',
      response.text.slice(0, 120),
    )
  }
  await h.restart()
  const waiting = await run()
  assert.equal((waiting.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
  const sent = modelRequests(sim).slice(start)
  assert.equal(sent.length, 2)
  const keys = sent.map((x) => (x.body as { idempotencyKey: string }).idempotencyKey)
  assert.equal(keys[0], keys[1])
})
