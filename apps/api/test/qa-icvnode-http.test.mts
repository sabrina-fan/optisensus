import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import {
  runNodes,
  saveNodeText,
  nodeProfiles,
  type NodeRun,
} from '../../web/app/ic-001/canvas/canvas-node-client.ts'
import { saveCanvasDocument } from '../../web/lib/canvas-archive-client.ts'
import type { CanvasProject } from '../../web/lib/canvas-archive-types.ts'
import * as flow from './support/mp-005-generation-flow.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'

const first = { assetId: flow.GEN_IMAGE_OWNER, versionId: flow.GEN_IMAGE_OWNER_VERSION }
const second = { assetId: flow.GEN_IMAGE_SECOND, versionId: flow.GEN_IMAGE_SECOND_VERSION }
const key = 'ic-vision'
const model = 'synthetic-vision'
const draft = '  对照@[node:b]和@[node:a]，再看@[node:b]。\n@[node:t]  '
const system = { role: 'system', content: '逐项描述。\n保留标点！' }
const text = '对照图片2和图片1，再看图片2。\n【文本1】\n\n【文本1】\n  合成\n尾。'
const user = { role: 'user', content: text }

function synthetic() {
  const node = (id: string, type: string, metadata: Record<string, unknown>) => ({
    id,
    title: id,
    type,
    metadata,
    position: { x: 0, y: 0 },
    width: 240,
    height: 120,
  })
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: true,
    nodes: [
      node('c', 'config', { generationMode: 'text', composerContent: draft }),
      node('a', 'image', { assetReference: first }),
      node('b', 'image', { assetReference: second }),
      node('t', 'text', { content: '  合成\n尾。  ' }),
    ],
    edges: ['b', 't', 'a'].map((id, i) => ({
      id: 'edge' + i,
      fromNodeId: id,
      toNodeId: 'c',
      referenceOrder: [2, 3, 1][i],
    })),
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}
function localBrowser(t: TestContext, fx: flow.GenerationFixture) {
  const storage = new Map<string, string>()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
  })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
  const fetchLocal = globalThis.fetch
  const base = fx.harness.base
  const posts: { path: string; body: Record<string, unknown> }[] = []
  const session = { account: fx.sc.group.account, posts, storage }
  t.mock.method(globalThis, 'fetch', (path: string, init: RequestInit) => {
    if (path.startsWith(base + '/')) return fetchLocal(path, init)
    assert.ok(path.startsWith('/api/'))
    if (init.method === 'POST' && typeof init.body === 'string')
      posts.push({ path, body: JSON.parse(init.body) as Record<string, unknown> })
    const headers = new Headers(init.headers)
    headers.set('Cookie', session.account.cookie)
    const target = path
      .replace(
        '/api/ic/canvas/' + fx.sc.group.workspaceId,
        '/v1/workbench/workspaces/' + fx.sc.group.workspaceId + '/workbenches/ic',
      )
      .replace(/^\/api\/workbench\//u, '/v1/workbench/')
    return fetchLocal(base + target, { ...init, headers, redirect: 'error' })
  })
  return session
}
async function setup(fx: flow.GenerationFixture) {
  const { sc, harness: h } = fx
  const { workspaceId, account } = sc.group
  seedLProfile(h.simulator, fx.ns, {
    profileKey: key,
    modelId: model,
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  await configureTestModelBudget(h.base, account, {
    entitlementId: openingIdFor(sc.group.namespace),
    workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model,
  })
  const path = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic'
  const response = await h.request(path + '/canvases', {
    method: 'POST',
    cookie: account.cookie,
    body: { name: '合成画布', document: synthetic() },
  })
  assert.equal(response.status, 201, (response.body as { message?: string }).message)
  const { canvas } = response.body as { canvas: CanvasProject }
  const profile = (await nodeProfiles(workspaceId, 'text')).find((p) => p.profileKey === key)
  assert.ok(profile)
  const run: NodeRun = {
    canvas,
    profile,
    workspaceId,
    nodeId: 'c',
    draft,
    systemPrompt: '  ' + system.content + '  ',
    projectId: fx.projectA.id,
  }
  return { run, path }
}
function checkInput(fx: flow.GenerationFixture) {
  const calls = modelRequests(fx.harness.simulator)
  assert.equal(calls.length, 1)
  const sent = modelSubmitBody(calls[0]!)
  assert.deepEqual(sent.parameters, {})
  assert.equal(sent.profileKey, key)
  assert.equal(sent.purpose, 'text.generate')
  assert.deepEqual(sent.input, {
    messages: [
      system,
      {
        role: 'user',
        content: [
          { type: 'text', text },
          {
            type: 'image_asset',
            sample: { assetVersionId: first.versionId, digest: '1'.repeat(64), mediaType: 'image/png' },
          },
          {
            type: 'image_asset',
            sample: { assetVersionId: second.versionId, digest: '3'.repeat(64), mediaType: 'image/jpeg' },
          },
        ],
      },
    ],
  })
}
async function billing(fx: flow.GenerationFixture, path: string) {
  const result = await fx.harness.request(path + '/usage/summary', { cookie: fx.sc.group.account.cookie })
  assert.equal(result.status, 200)
  const { totals, reservations, ledgerEntries } = result.body as {
    totals: { settledAmount: number; reservedAmount: number }
    reservations: { usageId: string }[]
    ledgerEntries: { kind: string }[]
  }
  assert.equal(totals.reservedAmount, 0)
  assert.equal(totals.settledAmount, 17)
  assert.equal(ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
  assert.equal(new Set(reservations.map((r) => r.usageId)).size, 1)
}
test('IC-003 节点实际 HTTP 丢回执同键查询，项目授权、写回和单次结算', { timeout: 110000 }, async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const member = await fx.harness.addMember(fx.sc)
  const browser = localBrowser(t, fx)
  const { run, path } = await setup(fx)
  const sim = fx.harness.simulator
  await assert.rejects(runNodes({ ...run, projectId: '' }), /项目/u)
  assert.equal(browser.posts.length, 0)
  sim.loseNextResponseAfterCommit()
  await assert.rejects(runNodes(run))
  const post = browser.posts[0]!
  assert.equal(post.path, path.replace('/v1/', '/api/') + '/projects/' + fx.projectA.id + '/models/vision')
  const { idempotencyKey } = post.body
  assert.match(String(idempotencyKey), /^ic003-[a-f0-9]{64}$/u)
  assert.deepEqual(post.body, {
    idempotencyKey,
    profileKey: key,
    purpose: 'text.generate',
    parameters: {},
    references: [first, second],
    input: { messages: [system, user] },
  })
  checkInput(fx)
  const start = sim.requests.length
  const results = await runNodes(run)
  assert.equal(results[0]?.output, 'synthetic:' + model + ':v1')
  assert.deepEqual(browser.posts[1], post)
  assert.ok(sim.requests.slice(start).some((r) => r.method === 'GET' && r.path.includes('/lookup')))
  checkInput(fx)
  await assert.rejects(runNodes({ ...run, projectId: fx.projectB.id }, results), /原单/u)
  await assert.rejects(runNodes({ ...run, draft: draft + '追加' }, results), /原单/u)
  await assert.rejects(runNodes({ ...run, projectId: fx.projectB.id }))
  checkInput(fx)
  browser.account = member
  const before = browser.posts.length
  await assert.rejects(runNodes(run, results))
  assert.equal(browser.posts.length, before)
  browser.account = fx.sc.group.account
  assert.deepEqual(await runNodes(run, results), results)
  sim.setAuthorization(fx.ns, key, 'revoked', null)
  await assert.rejects(saveNodeText(run, results), /授权/u)
  sim.setAuthorization(fx.ns, key, 'active', null)
  await saveNodeText(run, results)
  checkInput(fx)
  assert.equal(browser.posts.at(-1)?.path, post.path + '/recover')
  const read = await fx.harness.request(path + '/canvases/' + run.canvas.id, {
    cookie: fx.sc.group.account.cookie,
  })
  const { canvas } = read.body as { canvas: CanvasProject }
  assert.equal(canvas.document.nodes.length, 5)
  assert.equal(canvas.document.nodes.at(-1)?.metadata.content, results[0]?.output)
  await assert.rejects(runNodes(run), /画布/u)
  await billing(fx, path)
  await verifyVersions(fx, { ...run, canvas }, results)
})

async function verifyVersions(
  fx: flow.GenerationFixture,
  run: NodeRun,
  results: Awaited<ReturnType<typeof runNodes>>,
) {
  const sim = fx.harness.simulator
  assert.deepEqual(await runNodes(run, results), results)
  const begin = modelRequests(sim).length
  const changed = await changeImage(run, results)
  await billing(fx, '/v1/workbench/workspaces/' + run.workspaceId + '/workbenches/ic')
  assert.equal(sim.operations.filter((op) => op.kind === 'submit').length, 1)
  sim.publish(fx.ns, key, { capabilities: ['text.generate'] })
  await assert.rejects(runNodes(changed), /授权或版本/u)
  const updated = (await nodeProfiles(run.workspaceId, 'text')).find((p) => p.profileKey === key)
  assert.ok(updated)
  await assert.rejects(runNodes({ ...changed, profile: updated }), /媒体引用/u)
  assert.equal(modelRequests(sim).length, begin)
}

async function changeImage(run: NodeRun, results: Awaited<ReturnType<typeof runNodes>>) {
  const doc = structuredClone(run.canvas.document)
  const a = doc.nodes.find((n) => n.id === 'a')!
  const b = doc.nodes.find((n) => n.id === 'b')!
  let current = run
  for (const refs of [
    [{ ...first, versionId: second.versionId }, second],
    [second, first],
  ]) {
    a.metadata.assetReference = refs[0]
    b.metadata.assetReference = refs[1]
    const updated = await saveCanvasDocument(run.workspaceId, run.canvas.id, current.canvas.version, doc)
    assert.ok(updated.ok)
    current = { ...run, canvas: updated.value }
    await assert.rejects(runNodes(current, results), /原单/u)
  }
  return current
}
