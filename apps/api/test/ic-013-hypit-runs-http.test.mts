import { syntheticVideo } from './support/jm-008-reference-http-media.mts'
import { waitFor } from './support/worker-process.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fixturePath } from './support/hypit-fixtures.mts'
import { startRemakePlanHarness } from './support/remake-plan-http-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { canvasDocumentOf } from './support/depth-http-fixture-data.mts'
import { assistantPath, canvasBase } from './support/canvas-assistant-http.mts'
import { runBody } from './support/canvas-assistant-suite.mts'

type Harness = Awaited<ReturnType<typeof startRemakePlanHarness>>
type Scenario = Awaited<ReturnType<Harness['scenario']>>
async function canvasDocument(h: Harness, sc: Scenario) {
  const bytes = readFileSync(fixturePath('project/rounded.png'))
  const image = await h.uploadMedia(sc, {
    fileName: 'rounded.png',
    contentType: 'image/png',
    category: 'image',
    bytes,
  })
  const doc = canvasDocumentOf()
  const node = doc.nodes[0]!
  const ref = { assetId: image.asset.id, versionId: image.version.versionId }
  const media = { storageKey: 'image:card', mimeType: 'image/png', bytes: bytes.length }
  Object.assign(node, {
    id: 'card',
    type: 'image',
    title: '卡片',
    metadata: { ...media, status: 'success', assetReference: ref },
  })
  for (const port of node.ports) Object.assign(port, { mediaType: 'image' })
  Object.assign(doc.media[0]!, {
    ...media,
    path: 'projects/card/files/rounded.png',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })
  return doc
}
async function checked(h: Harness, sc: Scenario) {
  const { group, project } = sc
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { method: 'POST', body, cookie: group.account.cookie })
  const doc = await canvasDocument(h, sc)
  const canvas = await post(canvasBase(group), { name: '编译受理', document: doc })
  assert.equal(canvas.status, 201, canvas.text)
  const canvasId = (canvas.body as { canvas: { id: string } }).canvas.id
  const assistant = (suffix: string, body: unknown) => post(assistantPath(group, canvasId, suffix), body)
  const name = 'hypit_build_svml'
  const grant = await assistant('/grants', { allowedTools: [name], allowedNodeIds: ['card'] })
  assert.equal(grant.status, 201, grant.text)
  const grantId = (grant.body as { grant: { id: string } }).grant.id
  const profileKey = 'ic013-chat'
  seedLProfile(h.modelSimulator, group.namespace, { profileKey, modelId: 'ic013-chat-v1' })
  const base = canvasBase(group).replace(/canvases$/u, '')
  const invocation = invocationOf(
    await post(base + 'models/invocations', submitBody('sample-build', { profileKey })),
    202,
  )
  const files = Object.fromEntries(
    ['one-clip.svml', 'recipes.svs'].map((n) => [
      n,
      readFileSync(fixturePath('project/' + n), 'utf8').replace('duration="5s"', 'duration="1s"'),
    ]),
  )
  const args = { entryFile: 'one-clip.svml', files, checkOnly: true }
  h.modelSimulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-build',
    replayed: false,
    invocation: { ...invocation, output: { text: '', toolCalls: [{ name, id: 'check', arguments: args }] } },
  })
  const proposalTurnKey = 'private-build'
  const proposal = await assistant('/run', {
    ...runBody(grantId, profileKey),
    idempotencyKey: proposalTurnKey,
  })
  assert.match(proposal.text, /awaiting_confirmation/u)
  const result = await assistant('/media/confirm', {
    turnKey: proposalTurnKey,
    projectId: project.id,
    expectedVersion: 1,
    images: { 'rounded.png': 'card' },
  })
  assert.match(result.text, /"sourceKind":"author"/u)
  const path = base + 'projects/' + project.id + '/hypit/builds'
  const input = {
    canvasId,
    expectedVersion: 1,
    proposalTurnKey,
    images: [{ name: 'rounded.png', nodeId: 'card' }],
  }
  return { path, post, input, grantId, assistant }
}

test('IC-013 助手只检查，受控构建另行确认且默认未许可不得开工', async (t) => {
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const sc = await h.scenario('build')
  const { path, post, input, grantId, assistant } = await checked(h, sc)
  const prepare = await post(path + '/prepare', input)
  assert.equal(prepare.status, 200, prepare.text)
  const { draft } = prepare.body as {
    draft: { draftId: string; snapshotSha256: string; canSubmit: boolean; blockedCode: string }
  }
  assert.equal(draft.canSubmit, false)
  assert.equal(draft.blockedCode, 'HYPIT_LICENSE_BLOCKED')
  const submit = await post(path, {
    draftId: draft.draftId,
    snapshotSha256: draft.snapshotSha256,
    requestKey: randomUUID(),
  })
  assert.equal(submit.status, 503, submit.text)
  const url = path + '/' + draft.draftId
  const get = (target: string, cookie = sc.group.account.cookie) =>
    h.context().client.request(target, { cookie })
  assert.equal((await post(path, { ...request(draft), snapshotSha256: '0'.repeat(64) })).status, 409)
  assert.equal((await post(path + '/prepare', { ...input, files: {} })).status, 400)
  assert.equal((await post(path + '/prepare', { ...input, expectedVersion: 2 })).status, 409)
  assert.equal((await post(path + '/prepare', { ...input, images: [] })).status, 403)
  assert.equal((await post(path + '/prepare', { ...input, proposalTurnKey: 'other' })).status, 403)
  assert.equal((await post(url + '/transfer', {})).status, 409)
  const other = await h.scenario('foreign')
  assert.equal((await get(url, other.group.account.cookie)).status, 403)
  const history = await get(path + '?canvasId=' + input.canvasId)
  assert.equal(history.status, 200, history.text)
  assert.equal((history.body as { runs: Job[] }).runs.length, 1)
  assert.doesNotMatch(history.text, /files|ownerNamespace|leaseToken|writeId|storageKey/u)
  await h.restart({ OPTISENSUS_HYPIT_LICENSE: 'internal-synthetic' })
  assert.match((await post(path, request(draft))).text, /HYPIT_PRICE_UNKNOWN/u)
  assert.equal((await watch(h, sc, url)).state, 'prepared')
  assert.equal((await assistant('/grants/' + grantId + '/revoke', {})).status, 200)
  assert.equal((await get(url)).status, 403)
  assert.equal((await post(path + '/prepare', input)).status, 403)
  assert.equal(h.platform.requests.filter((r) => r.pathname.includes('/write-grants')).length, 0)
})

type Draft = { draftId: string; snapshotSha256: string; canSubmit: boolean }
type Job = {
  runId: string
  attempt: number
  state: string
  revision: number
  output: { versionId: string; bytes: number; sha256: string }
}
function request(draft: Draft) {
  return { draftId: draft.draftId, snapshotSha256: draft.snapshotSha256, requestKey: randomUUID() }
}
async function watch(h: Harness, sc: Scenario, url: string) {
  const result = await h.context().client.request(url, { cookie: sc.group.account.cookie })
  assert.equal(result.status, 200, result.text)
  return (result.body as { run: Job }).run
}
const enabled = {
  NODE_ENV: 'production',
  OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
  OPTISENSUS_HYPIT_LICENSE: 'internal-synthetic',
  OPTISENSUS_HYPIT_PRICE: 'internal-no-charge',
}
if (process.env.IC013_RUN_SANDBOX === '1')
  test('IC-013 Linux 单目标真实构建，同键并发、原单恢复和成片取回', async (t) => {
    const h = await startRemakePlanHarness()
    t.after(() => h.close())
    const sc = await h.scenario('linux')
    const { path, post, input, assistant, grantId } = await checked(h, sc)
    const cancelScenario = await h.scenario('cancel')
    const cancellation = await checked(h, cancelScenario)
    await h.restart(enabled)
    const prepare = await post(path + '/prepare', input)
    assert.equal(prepare.status, 200, prepare.text)
    const { draft } = prepare.body as { draft: Draft }
    assert.equal(draft.canSubmit, true, prepare.text)
    const body = request(draft)
    const url = path + '/' + draft.draftId
    await cancelDuringRead(h, cancelScenario, cancellation)
    h.platform.failNext('writeComplete')
    const accepted = await Promise.all([post(path, body), post(path, body)])
    for (const r of accepted) assert.equal(r.status, 202, r.text)
    assert.equal((await post(path, request(draft))).status, 409)
    const job = await terminal(h, sc, url)
    assert.equal(job.state, 'succeeded', JSON.stringify(job))
    assert.equal(job.attempt, 1)
    await h.restart(enabled)
    assert.deepEqual(await watch(h, sc, url), job)
    assert.equal((await post(path, body)).status, 202)
    const transfer = await post(url + '/transfer', {})
    assert.equal(transfer.status, 200, transfer.text)
    const { grant } = transfer.body as { grant: { url: string; versionId: string } }
    assert.equal(grant.versionId, job.output.versionId)
    const bytes = await h.fetchGrant(grant.url)
    assert.equal(bytes.length, job.output.bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), job.output.sha256)
    const writes = h.platform.requests
      .filter((r) => r.pathname.includes('/write-grants'))
      .map((r) => r.pathname)
    assert.equal(writes.filter((p) => p.endsWith('/write-grants')).length, 1)
    const completions = writes.filter((p) => p.endsWith('/complete'))
    assert.equal(completions.length, 2)
    assert.equal(new Set(completions).size, 1)
    assert.equal(h.platform.isHeld(job.output.versionId, 'asset:' + job.runId), true)
    assert.equal((await assistant('/grants/' + grantId + '/revoke', {})).status, 200)
    assert.equal((await post(url + '/transfer', {})).status, 403)
  })
async function terminal(h: Harness, sc: Scenario, url: string) {
  return waitFor(
    async () => {
      const run = await watch(h, sc, url)
      return ['succeeded', 'failed', 'cancelled', 'reconcile_required'].includes(run.state) && run
    },
    { timeoutMs: 146000, intervalMs: 1000, label: '成片终态' },
  )
}

async function cancelDuringRead(
  h: Harness,
  sc: Scenario,
  { path, post, input }: Awaited<ReturnType<typeof checked>>,
) {
  const prepared = await post(path + '/prepare', input)
  assert.equal(prepared.status, 200, prepared.text)
  const { draft } = prepared.body as { draft: Draft }
  const url = path + '/' + draft.draftId
  const gate = h.platform.pauseNextRead()
  try {
    const accepted = await post(path, request(draft))
    assert.equal(accepted.status, 202, accepted.text)
    await gate.started
    const running = await watch(h, sc, url)
    assert.equal(running.state, 'running')
    const executor = path.replace(/hypit\/builds$/u, 'executor/jobs/hypit_' + draft.draftId)
    assert.equal((await post(executor + '/complete', {})).status, 404)
    assert.equal((await post(url + '/cancel', { revision: 1 })).status, 409)
    const cancellation = await post(url + '/cancel', { revision: running.revision })
    assert.equal(cancellation.status, 200, cancellation.text)
    assert.equal((cancellation.body as { run: Job }).run.state, 'cancel_requested')
  } finally {
    gate.release()
  }
  assert.equal((await terminal(h, sc, url)).state, 'cancelled')
  assert.equal((await post(url + '/transfer', {})).status, 409)
  assert.equal(
    h.platform.requests.some((r) => r.pathname.includes('/write-grants')),
    false,
  )
}

async function published(h: Harness, sc: Scenario, id: string) {
  const mod = (await import(
    new URL('../dist/asset-store-hypit-runs.js', import.meta.url).href
  )) as typeof import('../src/asset-store-hypit-runs.ts')
  const assetsUrl = h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
  const store = new mod.HypitRunStore({ accessDatabaseUrls: () => ({ assetsUrl }) })
  const { group, project } = sc
  const ownerNamespace = group.namespace
  try {
    const draft = await store.find(
      {
        ownerNamespace,
        workspaceId: group.workspaceId,
        workbench: 'ic',
        userId: group.account.userId,
        projectId: project.id,
      },
      id,
    )
    await store.submit(draft, randomUUID())
    const run = await store.claim()
    assert.ok(run)
    assert.equal(run.id, id)
    const { plan } = draft.snapshot
    const bytes = syntheticVideo({ width: 320, height: 180, seconds: 0.5, color: 'green', audioHz: 440 })
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const versionId = h.platform.seedUnregisteredVersion({
      ownerNamespace,
      bytes,
      contentType: 'video/mp4',
      fileName: 'hypit-' + id + '.mp4',
      retentionClass: 'result',
    })
    const built = await store.advance(run, 'built', {
      proof: {
        outcome: 'succeeded',
        outputCount: 1,
        projectVersion: 1,
        buildId: 'synthetic',
        projectSha256: plan.projectSha256,
        programSha256: plan.programSha256,
        targets: [plan.target],
        video: {
          ...plan,
          sha256,
          bytes: bytes.length,
          hasAudio: true,
          audioPolicy: 'silent-aac',
          chineseFonts: ['font'],
        },
      },
    })
    const writing = await store.advance(built, 'publishing', { writeId: 'synthetic' })
    await store.complete(writing, versionId)
    return { bytes, versionId }
  } finally {
    await store.onApplicationShutdown()
  }
}
test('IC-HYPIT-DOWNLOAD 重开后仅向原账号重签同版，撤权不再签发', async (t) => {
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const sc = await h.scenario('download')
  const { path, post, input, assistant, grantId } = await checked(h, sc)
  const prepare = await post(path + '/prepare', input)
  assert.equal(prepare.status, 200)
  const { draft } = prepare.body as { draft: Draft }
  const url = path + '/' + draft.draftId
  const transfer = url + '/transfer'
  assert.equal((await post(transfer, {})).status, 409)
  const { bytes, versionId } = await published(h, sc, draft.draftId)
  await h.restart()
  const before = await watch(h, sc, url)
  const other = await h.scenario('another')
  assert.equal(
    (
      await h
        .context()
        .client.request(transfer, { method: 'POST', cookie: other.group.account.cookie, body: {} })
    ).status,
    403,
  )
  assert.equal((await post(transfer, { versionId: 'other' })).status, 400)
  const ids = new Set<string>()
  for (let i = 0; i < 2; i++) {
    const response = await post(transfer, {})
    assert.equal(response.status, 200)
    const { grant, fileName } = response.body as {
      fileName: string
      grant: { url: string; grantId: string; purpose: string; versionId: string }
    }
    assert.equal(fileName, 'hypit-' + draft.draftId + '.mp4')
    assert.equal(grant.versionId, versionId)
    assert.equal(grant.purpose, 'transfer')
    assert.ok(grant.grantId)
    ids.add(grant.grantId)
    assert.ok((await h.fetchGrant(grant.url)).equals(bytes))
  }
  assert.equal(ids.size, 2)
  assert.deepEqual(await watch(h, sc, url), before)
  assert.equal((await assistant('/grants/' + grantId + '/revoke', {})).status, 200)
  assert.equal((await post(transfer, {})).status, 403)
  assert.equal(h.platform.readGrants.filter((r) => r.versionId === versionId).length, 2)
  assert.equal(h.platform.requests.filter((r) => r.pathname.includes('/write-grants')).length, 0)
})

test('IC-HYPIT-DOWNLOAD 平台 HTTPS 基址、路径、用途、版本及短时签名须同时匹配', async () => {
  const { matchesTransferGrant } = (await import(
    new URL('../dist/hypit-runs/transfer-grant.js', import.meta.url).href
  )) as typeof import('../src/hypit-runs/transfer-grant.ts')
  const base = 'https://node.invalid/platform-api'
  const url = base + '/v1/cos/grants/g1?sig=synthetic'
  const grant = {
    url,
    grantId: 'g1',
    method: 'GET',
    versionId: 'v1',
    purpose: 'transfer',
    expiresAt: new Date(Date.now() + 55000).toISOString(),
  }
  assert.equal(matchesTransferGrant(grant, 'v1', base), true)
  for (const patch of [
    { method: 'PUT' },
    { purpose: 'preview' },
    { versionId: 'v2' },
    { grantId: 'g2' },
    { expiresAt: new Date(0).toISOString() },
    { expiresAt: new Date(Date.now() + 3600000).toISOString() },
    { url: url.replace('https:', 'http:') },
    { url: url.replace('node.invalid', 'other.invalid') },
    { url: url.replace('/platform-api', '') },
    { url: url.split('?')[0]! },
    { url: url + '&sig=duplicate' },
    { url: url + '#fragment' },
    { url: url.replace('node.invalid', 'user@node.invalid') },
  ])
    assert.equal(matchesTransferGrant({ ...grant, ...patch }, 'v1', base), false)
})
