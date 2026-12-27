import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import Fastify from 'fastify'
import type { CanvasAssistantService } from '../src/canvas-assistant-http.service.ts'
const { CanvasAssistantController } = (await import(
  new URL('../dist/canvas-assistant-http.controller.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant-http.controller.ts')
const { CanvasAssistantService: Service } = (await import(
  new URL('../dist/canvas-assistant-http.service.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant-http.service.ts')
const { turnId, digest } = (await import(
  new URL('../dist/canvas-assistant/turn-key.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/turn-key.ts')
const scope = { workspaceId: 'w', ownerNamespace: 'ns', workbench: 'ic' as const, userId: 'u' }
const origin = turnId(scope, 'c', 'proposal')
const jobId = 'media-' + digest(origin)
const args = { action: 'cut', nodeId: 'n', startSec: 0, endSec: 1 }
const confirm = { turnKey: 'proposal', projectId: 'p', expectedVersion: 1, confirmedJobs: 1 }
const read = { turnKey: jobId, grantId: 'g', profileKey: 'model', page: 1 }
const bytes = Buffer.from('synthetic')
const sha256 = createHash('sha256').update(bytes).digest('hex')
const source = { assetId: 'a', versionId: 'original', sha256: 'a'.repeat(64), byteSize: 120 }
const page = {
  versionId: 'temporary',
  contentType: 'video/mp4',
  byteSize: bytes.length,
  sha256,
  width: 320,
  height: 180,
  indexes: [],
}
function scopeFixture() {
  const grant = {
    id: 'g',
    revision: 1,
    allowedTools: ['hypit_media_cut'],
    allowedNodeIds: ['n'],
    status: 'active',
  }
  const canvas = {
    id: 'c',
    version: 1,
    document: {
      nodes: [
        {
          id: 'n',
          type: 'video',
          metadata: {
            status: 'success',
            storageKey: 'k',
            assetReference: { assetId: 'a', versionId: 'original' },
          },
        },
      ],
      media: [{ storageKey: 'k', bytes: 120, sha256: source.sha256, mimeType: 'video/mp4' }],
    },
  }
  const order = {
    ...scope,
    ...source,
    jobId,
    canvasId: 'c',
    grantId: 'g',
    grantRevision: 1,
    profileKey: 'model',
    projectId: 'p',
    expectedVersion: 1,
    action: 'cut',
    nodeId: 'n',
  }
  return { grant, canvas, order }
}
function fixture() {
  const { grant, canvas, order } = scopeFixture()
  const tool = { name: 'hypit_media_inspect', callId: 'tool' }
  const receipt = (result: object) => ({
    conversation: { grantId: 'g', messages: [] },
    fingerprint: 'f',
    body: { canvasVersion: 1, invocation: { profileKey: 'model' }, toolResults: [{ ...tool, result }] },
  })
  const proposal = receipt({ status: 'awaiting_confirmation', arguments: args, maxJobs: 1, maxPages: 1 })
  const decision = receipt({ status: 'succeeded', action: 'cut', nodeId: 'n', jobId })
  const store = {
    getGrant: async () => grant,
    readTurn: async ({ id }: { id: string }) =>
      id === origin ? proposal : id === turnId(scope, 'c', jobId) ? decision : null,
  }
  const workbench = {
    authorizeScope: async () => scope,
    authorizeProjectScope: async () => ({ ...scope, project: { id: 'p' } }),
  }
  const assetStore = {
    assetById: async () => ({ id: 'a', projectId: 'p', status: 'active' }),
    referenceFor: async () => null,
    versionLinksForAsset: async () => [
      { ...source, platformVersionId: 'original', contentType: 'video/mp4' },
    ],
  }
  const downloads: string[] = []
  const deps = {
    workbench,
    canvases: { store: async () => ({ open: async () => canvas }) },
    assistants: { store: async () => store },
    assets: { store: async () => assetStore },
    hypitLedger: { read: async () => ({ order, state: 'succeeded', progress: { jobs: [], pages: [page] } }) },
    platform: {
      downloadInput: async (_: unknown, id: string) => {
        downloads.push(id)
        return { bytes, version: { ...page, status: 'ready' } }
      },
    },
  }
  const service = Object.assign(Reflect.construct(Service, []) as CanvasAssistantService, deps)
  return { service, grant, canvas, downloads, order, store, workbench, assetStore }
}
async function http(t: test.TestContext) {
  const f = fixture()
  const controller = new CanvasAssistantController(f.service)
  const app = Fastify()
  t.after(() => app.close())
  for (const method of ['confirmMedia', 'resultMedia', 'fileMedia'] as const) {
    const handler = controller[method]
    assert.equal(typeof handler, 'function')
    const path = Reflect.getMetadata('path', handler) as string
    app.post('/' + path, handler.bind(controller))
  }
  const post = (action: string, payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/v1/workbench/workspaces/w/workbenches/ic/canvases/c/assistant/media/' + action,
      payload,
    })
  return { ...f, post }
}
test('正式路由拒绝低报和缺账本，读取只返回临时结果并重验撤权', async (t) => {
  const f = await http(t)
  assert.equal((await f.post('confirm', { ...confirm, confirmedJobs: 0 })).statusCode, 400)
  Reflect.deleteProperty(f.service, 'hypitLedger')
  assert.equal((await f.post('confirm', confirm)).statusCode, 503)
  assert.deepEqual(f.downloads, [])
})
test('正式结果和文件路由限制页、版本、用户、画布和权限，二进制不缓存', async (t) => {
  const f = await http(t)
  const meta = await f.post('result', read)
  assert.equal(meta.statusCode, 200)
  assert.doesNotMatch(meta.body, /temporary|original|versionId/u)
  const response = await f.post('file', read)
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.rawPayload, bytes)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.headers['content-type'], 'video/mp4')
  const before = f.downloads.length
  assert.equal((await f.post('file', { ...read, page: 2 })).statusCode, 400)
  assert.equal((await f.post('file', { ...read, versionId: 'original' })).statusCode, 400)
  assert.equal((await f.post('file', { ...read, profileKey: 'other' })).statusCode, 403)
  f.order.userId = 'other'
  assert.equal((await f.post('file', read)).statusCode, 403)
  f.order.userId = 'u'
  f.canvas.version++
  assert.equal((await f.post('file', read)).statusCode, 409)
  f.canvas.version--
  f.grant.status = 'revoked'
  assert.equal((await f.post('file', read)).statusCode, 403)
  assert.equal(f.downloads.length, before)
  assert.ok(f.downloads.every((id) => id === 'temporary'))
})

const { mediaRequest } = (await import(
  new URL('../dist/canvas-assistant/media-history.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/media-history.ts')
function confirmationFixture() {
  const { canvas, workbench, store, assetStore, grant } = fixture()
  let saved: unknown = null
  const claims: unknown[] = []
  const ledger = {
    claim: async (order: unknown) => {
      claims.push(order)
      return {
        kind: 'done',
        run: {
          order,
          state: 'succeeded',
          progress: {
            pages: [page],
            jobs: [{ usage: { state: 'settled', quantity: 1 } }],
            duration: { durationPts: 1000, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
          },
        },
      }
    },
  }
  const turns = {
    ...store,
    readTurn: async ({ id }: { id: string }) => (id === origin ? store.readTurn({ id }) : saved),
    beginTurn: async () => 'initial',
    finishTurn: async ({
      conversation,
      response,
      fingerprint,
    }: {
      conversation: object
      response: object
      fingerprint: string
    }) => {
      saved = { conversation, body: { ...response, change: null }, fingerprint }
      return saved
    },
  }
  const services = {
    assets: { store: async () => assetStore },
    ledger,
    workbench,
    openCanvas: async () => canvas,
    runtime: () => ({}),
  }
  const ctx = {
    services,
    scope,
    canvas,
    store: turns,
    route: { workspaceId: 'w', workbench: 'ic' },
    workbench,
  } as unknown as Parameters<typeof mediaRequest>[0]
  return { ctx, claims, grant }
}
test('正式确认恢复已结算原单，重放不再次占额，拒绝和撤权不占额', async () => {
  const { ctx, claims, grant } = confirmationFixture()
  const result = await mediaRequest(ctx, confirm, 'confirm')
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, {
    status: 'ok',
    turnKey: jobId,
    change: null,
    result: {
      status: 'succeeded',
      action: 'cut',
      jobId,
      nodeId: 'n',
      maxJobs: 1,
      completedJobs: 1,
      pageCount: 1,
      data: {
        startMs: 0,
        endMs: 1000,
        durationPts: 1000,
        timeBaseNumerator: 1,
        timeBaseDenominator: 1000,
        width: 320,
        height: 180,
      },
    },
  })
  assert.deepEqual(await mediaRequest(ctx, confirm, 'confirm'), result)
  assert.equal(claims.length, 1)
  grant.status = 'revoked'
  await assert.rejects(mediaRequest(ctx, confirm, 'confirm'), { code: 'ASSISTANT_GRANT_REVOKED' })
  assert.equal(claims.length, 1)
  const rejected = confirmationFixture()
  assert.equal((await mediaRequest(rejected.ctx, { turnKey: 'proposal' }, 'reject')).status, 200)
  assert.equal(rejected.claims.length, 0)
})

test('宫格缺少渲染工作进程时在占额和发单前阻断', async (t) => {
  const { ctx, claims, grant } = confirmationFixture()
  grant.allowedTools = ['hypit_media_tiles']
  const proposal = await ctx.store.readTurn({ scope, canvasId: 'c', id: origin })
  assert.ok(proposal)
  Object.assign(proposal.body.toolResults[0]!.result, {
    arguments: { action: 'tiles', nodeId: 'n', frames: 1 },
    maxJobs: 2,
  })
  ctx.services.tiles = {
    renderTilePage: async () => {
      throw new Error('unexpected render')
    },
  }
  const vars = {
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render-sandbox:1',
    OPTISENSUS_RENDER_WORKER_SOCKET: '/missing-' + jobId + '.sock',
  }
  for (const [key, value] of Object.entries(vars)) {
    const previous = process.env[key]
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
    process.env[key] = value
  }
  await assert.rejects(mediaRequest(ctx, { ...confirm, confirmedJobs: 2 }, 'confirm'), {
    code: 'ASSISTANT_MEDIA_UNAVAILABLE',
  })
  assert.equal(claims.length, 0)
})
