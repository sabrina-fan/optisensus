import { openingIdFor, revokeEntitlement } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertPauseAccessBoundaries } from './support/editor-pause-http-guards.mts'
import {
  editorContext,
  requestEditor,
  saveEditorRevision,
  editorStateOf,
} from './support/editor-http-flow.mts'
import {
  analysisOf,
  seedSource,
  INITIAL_SUBTITLES,
  type PauseSeed,
  type PauseAnalysisView,
} from './support/editor-pause-http-setup.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { FEE, usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { parseAnalysisResponse } from '../src/mp-006-analysis-views.ts'

const analyses = '/v1/speech/analyses'

function readBody(message: IncomingMessage, done: (raw: string) => void) {
  let raw = ''
  message.setEncoding('utf8')
  message.on('data', (chunk: string) => {
    raw += chunk
  })
  message.on('end', () => done(raw))
}

function waitingForExecution(env: ApiHttpTestEnvironment, req: IncomingMessage) {
  if (req.method !== 'GET' || !req.url?.startsWith(analyses + '/')) return false
  const permissions = env.modelsSimulator!.requests.at(-1)?.claims?.scope.split(' ')
  return !permissions?.includes('speech.execute')
}

function lookupFixture(holdUntilAuthorized: boolean) {
  const lookups: unknown[] = []
  let unavailable = !holdUntilAuthorized
  const record = { receipt: '', lookups }
  function readLookup(req: IncomingMessage, res: ServerResponse) {
    readBody(req, (body) => {
      lookups.push(JSON.parse(body) as unknown)
      if (unavailable) {
        unavailable = false
        res.destroy()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(record.receipt)
    })
  }
  return { record, readLookup }
}

function intercept(env: ApiHttpTestEnvironment, holdUntilAuthorized: boolean) {
  const calls: string[] = []
  const { record, readLookup } = lookupFixture(holdUntilAuthorized)
  let wrongVersion = !holdUntilAuthorized
  const server = createServer((req, res) => {
    const path = req.url ?? '/'
    calls.push(path)
    if (path === analyses + '/lookup') {
      readLookup(req, res)
      return
    }
    const target = path.startsWith('/v1/storage/') ? env.platform : env.modelsSimulator
    const upstream = request(target!.url + path, { method: req.method, headers: req.headers }, (reply) => {
      if (path === analyses && reply.statusCode === 202 && !record.receipt) {
        readBody(reply, (raw) => {
          record.receipt = raw
          if (holdUntilAuthorized) {
            res.writeHead(202, { 'content-type': 'application/json' })
            res.end(raw)
          } else res.destroy()
        })
        return
      }
      if (holdUntilAuthorized && waitingForExecution(env, req)) {
        reply.resume()
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(record.receipt)
        return
      }
      if (wrongVersion && waitingForExecution(env, req)) {
        wrongVersion = false
        readBody(reply, (raw) => {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(raw.replace(/"objectVersion":"[^"]+"/u, '"objectVersion":"av_wrong_version"'))
        })
        return
      }
      res.writeHead(reply.statusCode ?? 502, reply.headers)
      reply.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  return {
    server,
    calls,
    lookups: record.lookups,
    original: () => parseAnalysisResponse(JSON.parse(record.receipt)),
  }
}

function seedAnalysis(env: ApiHttpTestEnvironment, namespace: string, modelId: string) {
  seedLProfile(env.modelsSimulator!, namespace, {
    modelId,
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    parameters: {},
  })
}

async function configure(env: ApiHttpTestEnvironment, seed: PauseSeed) {
  const { group } = seed.target
  const model = 'synthetic-pause'
  seedAnalysis(env, group.namespace, model)
  const usage = (suffix: string, options = {}) =>
    editorContext(env).client.request(usagePath(seed.target, suffix), {
      cookie: group.account.cookie,
      ...options,
    })
  const account = await usage('/budgets', {
    method: 'PUT',
    body: {
      entitlementId: openingIdFor(group.namespace),
      userId: group.account.userId,
      model,
      unit: FEE,
      limitAmount: 10000,
    },
  })
  assert.equal(account.status, 200, account.text)
  const rule = await usage('/pricing-rules', {
    method: 'POST',
    body: {
      entitlementId: openingIdFor(group.namespace),
      taskKind: 'speech',
      operation: 'speech.analyze',
      model,
      terms: [{ unit: FEE, estimateAmount: 600, multiplierNumerator: 1, multiplierDenominator: 1 }],
    },
  })
  assert.equal(rule.status, 201, rule.text)
  return async () => (await usage('/summary')).body as SummaryView
}

async function setup(t: TestContext, holdUntilAuthorized = false) {
  const extraEnv: Record<string, string> = { OPTISENSUS_EDITOR_PAUSE_WAIT_MS: '1500' }
  const env = await startApiHttpTestEnvironment({
    batch: 'pausereplay',
    label: '停顿恢复',
    models: true,
    partSizeBytes: 1024 * 1024,
    extraEnv,
  })
  t.after(() => env.stop())
  const seed = await seedSource(editorContext(env), 'pausereplay')
  const summary = await configure(env, seed)
  const { group, project } = seed.target
  const { server, calls, original, lookups } = intercept(env, holdUntilAuthorized)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await server[Symbol.asyncDispose]()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  extraEnv.TC_PLATFORM_BASE_URL = 'http://127.0.0.1:' + address.port
  await env.restart()
  const post = (body: object = {}) =>
    requestEditor(editorContext(env), group, project.id, '/pause-trim/analyses', { method: 'POST', body })
  return { env, post, summary, calls, original, lookups, group, extraEnv }
}

function assertLookup(env: ApiHttpTestEnvironment, lookups: unknown[], source: unknown) {
  const submitted = env.modelsSimulator!.requests.find((r) => r.path === analyses)?.body as Record<
    string,
    unknown
  >
  const expected = { ...submitted, source: { readGrant: source } }
  const traces = new Set<string>()
  for (const payload of [expected, ...lookups]) {
    assert.ok(payload && typeof payload === 'object' && 'context' in payload)
    const context = payload.context
    assert.ok(
      context && typeof context === 'object' && 'traceId' in context && typeof context.traceId === 'string',
    )
    assert.match(context.traceId, /^editor-pause-.+/u)
    traces.add(context.traceId)
    assert.deepEqual(payload, {
      ...expected,
      context: { ...(submitted.context as Record<string, unknown>), traceId: context.traceId },
    })
  }
  assert.equal(traces.size, 3)
  assert.deepEqual(submitted.model, {
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    parameters: { language_hints: ['zh'] },
  })
}

test('CY-001 已受理丢号，重启撤权后不换签，只读恢复原单并只结算一次', async (t) => {
  const { env, post, summary, calls, original, lookups, group } = await setup(t)
  const lost = await post()
  assert.equal(lost.status, 502, lost.text)
  const order = original()
  assert.ok(order?.usageId)
  const before = await summary()
  assert.equal(before.reservations[0]?.status, 'reserved')
  const uncertain = await post()
  assert.equal((await summary()).reservations.length, 1)
  assert.equal(uncertain.status, 502)
  env.modelsSimulator!.setAuthorization(group.namespace, 'analysis-default', 'revoked', null)
  await env.restart()
  const mismatch = await post()
  assert.equal(mismatch.status, 502, mismatch.text)
  assert.equal((await summary()).totals.settledAmount, 0)
  assert.ok(!calls.some((path) => path.endsWith('/cancel')))
  seedAnalysis(env, group.namespace, 'synthetic-replacement')
  await env.restart()
  const recovered = await post()
  assert.equal(calls.filter((path) => path.endsWith('/read-grants')).length, 1)
  const result = analysisOf(recovered)
  assert.equal(result.speechAnalysisId, order.analysisId)
  assert.deepEqual(result.options, { noiseDb: -45, minDurationMs: 620 })
  await env.restart()
  assert.deepEqual(analysisOf(await post()), result)
  assert.equal(calls.filter((path) => path === analyses).length, 1)
  assert.equal(calls.filter((path) => path === analyses + '/lookup').length, 2)
  assertLookup(env, lookups, order.source)
  const after = await summary()
  assert.equal(after.reservations.length, 1)
  assert.equal(after.reservations[0]?.id, before.reservations[0]?.id)
  assert.equal(after.reservations[0]?.usageId, order.usageId)
  assert.equal(after.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(after.totals.settledAmount, 500)
  seedAnalysis(env, group.namespace, 'synthetic-pause')
  const redo = { redoOf: result.analysisId }
  assert.equal((await post({ redoOf: 'pta_missing' })).status, 404)
  assert.equal((await post({ ...redo, userId: 'other' })).status, 400)
  const fresh = analysisOf(await post(redo))
  assert.notEqual(fresh.speechAnalysisId, order.analysisId)
  assert.deepEqual(analysisOf(await post(redo)), fresh)
  assert.equal(calls.filter((path) => path === analyses).length, 2)
  assert.equal((await summary()).totals.settledAmount, 1000)
})

test('CY-001 受理后按号先只读核实，再凭执行权限完成标准化，重复读取仅扣一次', async (t) => {
  const { env, post, summary, calls } = await setup(t, true)
  const response = await post()
  assert.equal(response.status, 201, response.text)
  const id = analysisOf(response).speechAnalysisId
  const reads = env.modelsSimulator!.requests.filter(
    (r) => r.method === 'GET' && r.path === analyses + '/' + id,
  )
  assert.deepEqual(
    reads.map((r) => r.claims?.scope),
    ['platform.probe speech.read', 'platform.probe speech.read speech.execute'],
  )
  assert.equal(analysisOf(await post()).speechAnalysisId, id)
  assert.equal(calls.filter((p) => p === analyses).length, 1)
  assert.equal((await summary()).totals.settledAmount, 500)
})

test('CY-001 切换 FFmpeg 后存在未结语音原单仅查回，不另行分析', async (t) => {
  const { env, post, original, calls, extraEnv, summary } = await setup(t)
  assert.equal((await post()).status, 502)
  const order = original()
  assert.ok(order?.usageId)
  extraEnv.OPTISENSUS_CY_PAUSE_ENGINE = 'ffmpeg'
  await env.restart()
  assert.equal((await post()).status, 502)
  assert.equal((await post()).status, 502)
  assert.equal(analysisOf(await post()).speechAnalysisId, order.analysisId)
  assert.equal(calls.filter((path) => path.endsWith('/read-grants')).length, 1)
  assert.equal(calls.filter((path) => path === analyses).length, 1)
  assert.equal((await summary()).totals.settledAmount, 500)
})

function verifySilence(analysis: PauseAnalysisView) {
  assert.equal(analysis.speechAnalysisId, 'ffmpeg:' + analysis.analysisId)
  assert.partialDeepStrictEqual(analysis.evidence, {
    engine: 'ffmpeg',
    schemaVersion: 'ffmpeg.silence.v1',
    silence: { noiseDb: -45, minDurationMs: 620 },
  })
  for (const key of ['voice', 'localVoice', 'voiceComparison']) assert.ok(!(key in analysis.evidence))
  assert.deepEqual(
    analysis.cutPoints.map((p) => p.status),
    ['uncertain', 'pending', 'uncertain'],
  )
  const [head, middle, tail] = analysis.cutPoints
  assert.ok(head && head.reasons.includes('edge_pause') && tail?.reasons.includes('edge_pause'))
  assert.ok(middle && Math.abs(middle.fromFrame - 51) <= 1 && Math.abs(middle.toFrame - 114) <= 1)
  return { head, middle }
}

async function revokeDuringRead(
  local: ApiHttpTestEnvironment,
  seed: PauseSeed,
  submit: () => Promise<{ status: number }>,
) {
  const gate = local.platform.pauseNextRead()
  const pending = submit()
  const { group } = seed.target
  try {
    await gate.started
    await revokeEntitlement(editorContext(local), group.account.cookie, group.workspaceId, 'cy')
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 403)
}

async function localEnvironment(t: TestContext) {
  const local = await startApiHttpTestEnvironment({
    batch: 'cyffpause',
    label: '本地静音',
    models: true,
    partSizeBytes: 1024 * 1024,
    extraEnv: { OPTISENSUS_CY_PAUSE_ENGINE: 'ffmpeg', OPTISENSUS_MODEL_METER_ONLY: 'true' },
  })
  t.after(() => local.stop())
  return local
}

test('CY-001 FFmpeg 仅读授权原片，头尾保护，手动确认后重开不重投', async (t) => {
  const local = await localEnvironment(t)
  const seed = await seedSource(editorContext(local), 'ffpause', 'pauses')
  const { target } = seed
  const path = '/pause-trim/analyses'
  const post = (body = {}) =>
    requestEditor(editorContext(local), target.group, target.project.id, path, { method: 'POST', body })
  const grants = local.platform.readGrants
  const start = grants.length
  const analysis = analysisOf(await post())
  const { head, middle } = verifySilence(analysis)
  assert.deepEqual(analysisOf(await post()), analysis)
  assert.equal(grants.length, start + 1)
  assert.partialDeepStrictEqual(grants[start], {
    versionId: seed.source.version.versionId,
    ownerNamespace: target.group.namespace,
    actorId: target.group.account.userId,
    purpose: 'transfer',
  })
  await assertPauseAccessBoundaries(editorContext(local), seed, analysis.analysisId)
  const save = (expectedRevision: number, confirmedCutPointIds: string[]) =>
    saveEditorRevision(editorContext(local), target, {
      expectedRevision,
      replacements: [],
      subtitles: INITIAL_SUBTITLES,
      pauseTrim: { enabled: true, analysisId: analysis.analysisId, confirmedCutPointIds },
    })
  assert.equal((await save(0, [head.id])).status, 422)
  assert.equal(editorStateOf(await save(0, []), 201).active?.summary.frameCount, 180)
  const frames = 180 - (middle.toFrame - middle.fromFrame)
  assert.equal(editorStateOf(await save(1, [middle.id]), 201).active?.summary.frameCount, frames)
  await local.restart()
  const read = (suffix: string) =>
    requestEditor(editorContext(local), target.group, target.project.id, suffix)
  assert.deepEqual(analysisOf(await read(path + '/' + analysis.analysisId), 200), analysis)
  assert.equal(editorStateOf(await read(''), 200).active?.summary.frameCount, frames)
  assert.deepEqual(analysisOf(await post()), analysis)
  local.platform.corruptNextRead('content-type')
  const redo = { redoOf: analysis.analysisId }
  assert.equal((await post(redo)).status, 404)
  assert.deepEqual(analysisOf(await post()), analysis)
  const next = analysisOf(await post(redo))
  assert.notEqual(next.analysisId, analysis.analysisId)
  assert.deepEqual(analysisOf(await post(redo)), next)
  const usage = await editorContext(local).client.request(usagePath(target, '/summary'), {
    cookie: target.group.account.cookie,
  })
  assert.equal(usage.status, 200, usage.text)
  assert.deepEqual((usage.body as SummaryView).counts, { accounts: 0, reservations: 0, ledgerEntries: 0 })
  await revokeDuringRead(local, seed, () => post({ redoOf: next.analysisId }))
  assert.equal(local.modelsSimulator!.requests.length, 0)
})

test('CY-001 FFmpeg 无音轨时提示原片不支持，保留完整时间线，不改投模型', async (t) => {
  const env = await localEnvironment(t)
  const ctx = editorContext(env)
  const { target } = await seedSource(ctx, 'ffmute', 'no-audio')
  const { group, project } = target
  const response = await requestEditor(ctx, group, project.id, '/pause-trim/analyses', {
    method: 'POST',
    body: {},
  })
  assert.equal(response.status, 422, response.text)
  assert.partialDeepStrictEqual(response.body, { code: 'EDITOR_SOURCE_UNSUPPORTED' })
  const state = editorStateOf(await requestEditor(ctx, group, project.id, ''), 200)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.active?.summary.frameCount, 180)
  assert.equal(env.modelsSimulator!.requests.length, 0)
})
