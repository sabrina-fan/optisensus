import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { TestContext } from 'node:test'
import { sanitizedEnv } from '@optisensus/database'
import { startRemakePlanHarness, type RemakePlanHarness } from './remake-plan-http-harness.mts'
import { startMp003Simulator } from './mp-003-simulator.mts'
import { startCombinedProxy } from './remake-http-proxy.mts'
import { createActiveAccount, inviteMember, acceptInvitation } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { canvasDocumentOf, CANVAS_SOURCE_NODE } from './depth-http-fixture-data.mts'
import { canvasBase, assistantPath } from './canvas-assistant-http.mts'
import { syntheticVideo } from './jm-008-reference-http-media.mts'

const path = '/v1/storage/write-grants'
// MP-002 的通用桩对临时写入返回 HTTP。仅为 MP-003 的合成传输声明 HTTPS，
// 与已有 derive 夹具一致，由模拟 worker 校验本机签名路径后在回环完成 PUT。
async function temporaryWrite(h: RemakePlanHarness, req: IncomingMessage, res: ServerResponse) {
  assert.equal(req.method, 'POST')
  assert.equal(req.url, path)
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  const body = Buffer.concat(chunks)
  const input = JSON.parse(body.toString()) as {
    retentionClass: string
    contentType: string
    maxBytes: number
  }
  assert.equal(input.retentionClass, 'temp')
  const upstream = await fetch(h.platform.url + path, {
    method: 'POST',
    body: new Uint8Array(body),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { authorization: req.headers.authorization ?? '', 'content-type': 'application/json' },
  })
  const result = (await upstream.json()) as { grant: { url: string } }
  // 宫格整页由 API 自己按实际长度上传，只有 MP-003 的写授权需要 HTTPS。
  if (upstream.status === 201 && (input.contentType === 'video/mp4' || input.maxBytes === 4 * 1024 * 1024)) {
    const url = new URL(result.grant.url)
    assert.equal(url.origin, h.platform.url)
    url.protocol = 'https:'
    result.grant.url = url.href
  }
  res.writeHead(upstream.status, { 'content-type': 'application/json' }).end(JSON.stringify(result))
}

async function startEdges(t: TestContext, h: RemakePlanHarness, worker?: GridWorker) {
  const sim = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  t.after(() => sim.close())
  const writes = createServer((req, res) => {
    void temporaryWrite(h, req, res).catch(() => res.destroy())
  })
  writes.listen(0, '127.0.0.1')
  await once(writes, 'listening')
  t.after(
    () =>
      new Promise<void>((resolve) => {
        writes.closeAllConnections()
        writes.close(() => resolve())
      }),
  )
  const address = writes.address()
  assert.ok(address && typeof address === 'object')
  const proxy = await startCombinedProxy((route) => {
    if (route === path) return 'http://127.0.0.1:' + address.port
    if (route.startsWith('/v3/') || route.startsWith('/v2/')) return sim.url
    if (route.startsWith('/v1/models/')) return h.modelSimulator.url
    return h.platform.url
  })
  t.after(() => proxy.close())
  const restart = () => h.restart({ TC_PLATFORM_BASE_URL: proxy.url, ...worker?.env })
  await restart()
  return { sim, restart }
}
async function employee(h: RemakePlanHarness, g: SyntheticGroup, role: 'member' | 'viewer') {
  const ctx = h.context()
  const email = 'cut-' + randomUUID() + '@example.test'
  const account = await createActiveAccount(ctx, email, '画布' + role)
  const invite = await inviteMember(ctx, g.account.cookie, g.workspaceId, email, role)
  await acceptInvitation(ctx, account.cookie, invite)
  return account.cookie
}
const size = { width: 320, height: 180 }
async function sourceCanvas(t: TestContext, h: RemakePlanHarness, videoBytes?: Buffer) {
  const sc = await h.scenario('media-cut')
  const { group, project } = sc
  const bytes = videoBytes ?? syntheticVideo({ ...size, seconds: 2, color: 'green' })
  const video = await h.uploadMedia(sc, {
    fileName: 'green.mp4',
    contentType: 'video/mp4',
    category: 'video',
    bytes,
  })
  const versionId = video.version.versionId
  t.after(h.platform.enableDeriveGrants(versionId))
  const document = canvasDocumentOf()
  Object.assign(document.media[0]!, { sha256: video.sha256, bytes: bytes.length })
  Object.assign(document.nodes[0]!.metadata, {
    bytes: bytes.length,
    assetReference: { assetId: video.asset.id, versionId },
  })
  const created = await h.context().client.request(canvasBase(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { name: '剪段恢复', document },
  })
  assert.equal(created.status, 201)
  const { canvas } = created.body as { canvas: { id: string; version: number } }
  assert.equal(canvas.version, 1)
  return { group, projectId: project.id, versionId, canvasId: canvas.id }
}

type GridWorker = {
  env: {
    OPTISENSUS_RENDER_SANDBOX_DRIVER: string
    OPTISENSUS_RENDER_SANDBOX_IMAGE: string
    OPTISENSUS_RENDER_WORKER_SOCKET: string
    OPTISENSUS_RENDER_WORK_ROOT: string
  }
  video: Buffer
}
export async function startLive(t: TestContext, worker?: GridWorker) {
  // 公共夹具在首次启动和每次重启时都会展开进程环境。仅本用例使用白名单，隔离宿主数据库和凭据。
  t.mock.property(
    process,
    'env',
    sanitizedEnv({
      NODE_ENV: 'test',
      OPTISENSUS_HYPIT_LICENSE: 'internal-synthetic',
      OPTISENSUS_HYPIT_PRICE: 'internal-no-charge',
      OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
      OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    }),
  )
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const { restart, sim } = await startEdges(t, h, worker)
  const source = await sourceCanvas(t, h, worker?.video)
  const { group, versionId, canvasId } = source
  const member = await employee(h, group, 'member')
  const viewer = await employee(h, group, 'viewer')
  const clip = syntheticVideo({ ...size, seconds: 1, color: 'green' })
  sim.setProbe(versionId, {
    ...size,
    firstPts: 0,
    durationPts: 2000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    videoCodec: 'h264',
  })
  sim.setDeriveFixture(versionId, { output: { format: 'mp4', startMs: 500, endMs: 1500 }, bytes: clip })
  const post = (suffix: string, body: unknown, cookie = group.account.cookie) =>
    h.context().client.request(assistantPath(group, canvasId, suffix), { method: 'POST', cookie, body })
  const open = (cookie = group.account.cookie) =>
    h.context().client.request(canvasBase(group, canvasId), { cookie })
  return { h, sim, restart, post, open, clip, member, viewer, ...source, nodeId: CANVAS_SOURCE_NODE }
}
export type Live = Awaited<ReturnType<typeof startLive>>
