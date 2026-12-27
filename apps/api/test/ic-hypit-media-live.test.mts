import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { startLive, type Live } from './support/ic-hypit-media-live.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { renameCanvas } from './support/canvas-http-client.mts'
import { canvasBase } from './support/canvas-assistant-http.mts'
import { runBody } from './support/canvas-assistant-suite.mts'

const profileKey = 'cut-chat'
const turnKey = 'cut-request'
const name = 'hypit_media_inspect'
async function propose({ h, group, post, nodeId }: Live, key = turnKey) {
  const created = await post('/grants', { allowedTools: ['hypit_media_cut'], allowedNodeIds: [nodeId] })
  assert.equal(created.status, 201)
  assert.doesNotMatch(created.text, /"token"/u)
  const grantId = (created.body as { grant: { id: string } }).grant.id
  const model = h.modelSimulator
  seedLProfile(model, group.namespace, { profileKey, modelId: 'cut-chat-v1' })
  const path = canvasBase(group).replace(/canvases$/u, 'models/invocations')
  const submitted = await h.context().client.request(path, {
    method: 'POST',
    cookie: group.account.cookie,
    body: submitBody('seed-' + key, { profileKey }),
  })
  const invocation = invocationOf(submitted, 202)
  const args = { action: 'cut', nodeId, startSec: 0.5, endSec: 1.5 }
  model.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-cut',
    replayed: false,
    invocation: {
      ...invocation,
      output: { text: '', toolCalls: [{ name, id: 'call-cut', arguments: args }] },
    },
  })
  const request = await post('/run', { ...runBody(grantId, profileKey), idempotencyKey: key })
  assert.equal(request.status, 200)
  const { toolResults } = request.body as { toolResults: unknown[] }
  assert.deepEqual(toolResults, [
    {
      callId: 'call-cut',
      kind: 'write',
      name,
      result: { status: 'awaiting_confirmation', arguments: args, maxJobs: 1, maxPages: 1 },
    },
  ])
  return grantId
}
async function recover(f: Live) {
  const { post, sim, projectId, member, viewer } = f
  const confirm = { turnKey, projectId, expectedVersion: 1, confirmedJobs: 1 }
  const submit = (cookie?: string) => post('/media/confirm', confirm, cookie)
  assert.equal((await post('/media/confirm', { ...confirm, confirmedJobs: 0 })).status, 400)
  assert.equal((await post('/media/confirm', { ...confirm, expectedVersion: 2 })).status, 409)
  for (const cookie of [member, viewer]) assert.equal((await submit(cookie)).status, 403)
  assert.equal(sim.requests.length, 0)
  sim.dropNextReceiptAfterPersist()
  const first = await submit()
  assert.equal(first.status, 202, first.text)
  assert.deepEqual(first.body, {
    status: 'pending',
    result: { status: 'pending', action: 'cut', completedJobs: 0, maxJobs: 1 },
  })
  const job = [...sim.executions.values()][0]
  assert.ok(job)
  assert.equal(job.assetVersionId, f.versionId)
  assert.equal(job.request.operation, 'media.trim')
  assert.deepEqual(job.request.output, { format: 'mp4', startMs: 500, endMs: 1500 })
  assert.equal(job.usageState, 'settled')
  assert.equal(sim.submissionsFor(job.idempotencyKey)[0]?.status, 'dropped')
  await f.restart()
  const requests = sim.requests.length
  for (const cookie of [member, viewer]) assert.equal((await submit(cookie)).status, 403)
  assert.equal(sim.requests.length, requests)
  sim.failNextLookup('404')
  assert.equal((await submit()).status, 202)
  const done = await submit()
  assert.equal(done.status, 200, done.text)
  const completed = sim.requests.length
  const replay = await submit()
  assert.equal(replay.status, 200)
  assert.deepEqual(replay.body, done.body)
  assert.equal(sim.requests.length, completed)
  const lookups = sim.requests.filter((r) => r.path === '/v3/executions/lookup')
  assert.deepEqual(
    lookups.map((r) => [(r.body as { idempotencyKey: string }).idempotencyKey, r.status]),
    [
      [job.idempotencyKey, 404],
      [job.idempotencyKey, 200],
    ],
  )
  assert.ok(sim.requests.some((r) => r.path === '/v3/usage/' + job.usageId && r.status === 200))
  return done
}
test(
  'IC-010/013 正式 HTTP、PG 与剪段原单跨重启恢复，按本人授权读取临时文件',
  { timeout: 175000 },
  async (t) => {
    const f = await startLive(t)
    const before = await f.open()
    assert.equal(before.status, 200)
    for (const cookie of [f.member, f.viewer]) assert.equal((await f.open(cookie)).status, 200)
    const grantId = await propose(f)
    const done = await recover(f)
    const {
      turnKey: jobId,
      result,
      change,
    } = done.body as { turnKey: string; result: unknown; change: unknown }
    assert.match(jobId, /^media-[a-f0-9]{64}$/u)
    assert.equal(change, null)
    assert.deepEqual(result, {
      status: 'succeeded',
      jobId,
      nodeId: f.nodeId,
      action: 'cut',
      maxJobs: 1,
      completedJobs: 1,
      pageCount: 1,
      data: {
        startMs: 500,
        endMs: 1500,
        durationPts: 1000,
        timeBaseNumerator: 1,
        timeBaseDenominator: 1000,
        width: 320,
        height: 180,
      },
    })
    await f.restart()
    const history = await f.post('/media/history', { grantId, profileKey, turnKey })
    assert.equal(history.status, 200)
    assert.equal((history.body as { turnKey: string }).turnKey, jobId)
    assert.deepEqual(
      (history.body as { turns: { tool: { result: unknown } }[] }).turns.at(-1)?.tool.result,
      result,
    )
    assert.doesNotMatch(
      history.text,
      /https?:|versionId|writeId|usageId|executionId|ownerNamespace|readGrant|storageKey/u,
    )
    await verifyFile(f, grantId, jobId)
    assert.deepEqual((await f.open()).body, before.body)
    await staleProposal(f)
    assert.equal(f.sim.executions.size, 1)
    assert.equal(f.sim.requests.filter((r) => r.path === '/v3/media/jobs').length, 1)
  },
)
async function verifyFile(f: Live, grantId: string, jobId: string) {
  const { clip, post } = f
  const query = { turnKey: jobId, grantId, profileKey, page: 1 }
  const metadata = await post('/media/result', query)
  assert.equal(metadata.status, 200)
  assert.deepEqual(metadata.body, {
    status: 'ok',
    file: {
      page: 1,
      contentType: 'video/mp4',
      byteSize: clip.length,
      sha256: createHash('sha256').update(clip).digest('hex'),
      width: 320,
      height: 180,
    },
    frames: [],
  })
  const file = await post('/media/file', query)
  assert.equal(file.status, 200)
  assert.equal(file.headers.get('content-type'), 'video/mp4')
  assert.equal(file.headers.get('cache-control'), 'no-store')
  assert.equal(file.bytes.length, clip.length)
  assert.equal(
    createHash('sha256').update(file.bytes).digest('hex'),
    createHash('sha256').update(clip).digest('hex'),
  )
  const reads = f.h.platform.readGrants.length
  assert.equal((await post('/media/file', { ...query, page: 2 })).status, 400)
  assert.equal((await post('/media/file', { ...query, versionId: f.versionId })).status, 400)
  for (const cookie of [f.member, f.viewer]) {
    assert.equal((await post('/media/result', query, cookie)).status, 403)
    assert.equal((await post('/media/file', query, cookie)).status, 403)
  }
  const revoke = await post('/grants/' + grantId + '/revoke', { expectedRevision: 1 })
  assert.equal(revoke.status, 200)
  for (const path of ['/media/result', '/media/file']) assert.equal((await post(path, query)).status, 403)
  assert.equal((await post('/media/history', { turnKey, grantId, profileKey })).status, 403)
  const replay = await post('/media/confirm', {
    turnKey,
    projectId: f.projectId,
    expectedVersion: 1,
    confirmedJobs: 1,
  })
  assert.equal(replay.status, 403)
  assert.equal(f.h.platform.readGrants.length, reads)
}

async function staleProposal(f: Live) {
  const key = 'before-rename'
  await propose(f, key)
  const updated = await renameCanvas(f.h.context(), f.group, {
    canvasId: f.canvasId,
    expectedVersion: 1,
    name: '新版本',
  })
  assert.equal(updated.version, 2)
  const response = await f.post('/media/confirm', {
    turnKey: key,
    projectId: f.projectId,
    expectedVersion: 1,
    confirmedJobs: 1,
  })
  assert.equal(response.status, 409)
  assert.equal((response.body as { code: string }).code, 'ASSISTANT_CHANGE_STALE')
}
