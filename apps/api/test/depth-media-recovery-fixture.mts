import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { DepthCompleteInput, DepthJobRecord, DepthPendingPatch } from '../src/depth-store-types.ts'
import {
  canvasDocumentOf,
  SOURCE_ASSET,
  SOURCE_VERSION,
  CANVAS_SOURCE_NODE,
} from './support/depth-http-fixture-data.mts'

const built = (file: string) => import(new URL('../dist/' + file, import.meta.url).href)
const { DepthService } = (await built('depth.service.js')) as typeof import('../src/depth.service.ts')
const { AccessError } = (await built('access-policy.js')) as typeof import('../src/access-policy.ts')
const { canonicalJson, sha256Hex } = (await built(
  'mp-003-contract.js',
)) as typeof import('../src/mp-003-contract.ts')
const route = { workspaceId: 'space', workbench: 'ic', projectId: 'project', cookieHeader: undefined }
const body = {
  trigger: 'canvas',
  assetId: SOURCE_ASSET,
  versionId: SOURCE_VERSION,
  canvasId: 'canvas',
  expectedVersion: 1,
  sourceNodeId: CANVAS_SOURCE_NODE,
  idempotencyKey: 'video-once',
  profileKey: 'video-profile',
  frameCount: 30,
  frameIntervalMs: 100,
  parameters: {
    videoDepth: { calibration: [0, 15].map((frame) => ({ frame, near: [20, 20], far: [5, 5] })) },
  },
}
function clip(codec: string) {
  const picture = 'color=black:size=480x270:rate=30:duration=1,drawbox=x=12:y=12:w=80:h=80:color=white:t=fill'
  const input = ['-v', 'error', '-f', 'lavfi', '-i', picture, '-threads', '1', '-c:v', codec]
  const options =
    codec === 'libx265' ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error:bframes=0'] : []
  const format = codec === 'libvpx' ? ['-f', 'webm'] : ['-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
  return execFileSync('ffmpeg', [...input, ...options, ...format, 'pipe:1'], { timeout: 10000 })
}
const source = clip('libx264')
const depth = clip('libx265')
const webm = clip('libvpx')
function video(flags: { contentType: string }) {
  return flags.contentType === 'video/webm' ? webm : source
}
const origin = 'http://127.0.0.1'
function orderGateway(
  flags: { lost: boolean; missing: boolean; expiresAt: string | null; onSubmit: () => Promise<void> },
  counts: { submits: number; gets: number; lookups: number; cancels: number },
) {
  const profile = {
    purpose: 'vision.depth',
    profileKey: body.profileKey,
    provider: 'volcengine-mediakit',
    modelId: 'mk',
    configVersion: 2,
    available: true,
  }
  const receipt = {
    output: undefined as unknown,
    ...profile,
    inputDigest: '',
    parameters: {},
    invocationId: 'original',
    status: 'running',
  }
  const model = {
    listCapabilities: () => [
      { ...profile, authorization: { authorized: true, state: 'active', expiresAt: flags.expiresAt } },
    ],
    submitInvocation: async (_: unknown, input: { input: unknown; idempotencyKey: string }) => {
      counts.submits++
      assert.equal(input.idempotencyKey, body.idempotencyKey)
      receipt.inputDigest = sha256Hex(canonicalJson(input.input))
      await flags.onSubmit()
      if (flags.lost) throw new AccessError('MODEL_PROVIDER_UNAVAILABLE', 'lost', 503, 'lost')
      return { invocation: { ...receipt } }
    },
    lookupInvocation: (_: unknown, key: string) => {
      counts.lookups++
      assert.equal(key, body.idempotencyKey)
      if (flags.missing) throw new AccessError('MODEL_INVOCATION_NOT_FOUND', 'not found', 404, 'not_found')
      return { ...receipt }
    },
    getInvocation: (_: unknown, id: string) => {
      counts.gets++
      if (receipt.status === 'succeeded')
        throw new AccessError('MODEL_PROVIDER_UNAVAILABLE', 'lost', 503, 'lost')
      assert.equal(id, 'original')
      return { ...receipt }
    },
    cancelInvocation: () => {
      counts.cancels++
      return { ...receipt, status: 'cancelled' }
    },
  }
  return { model, receipt }
}

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T00:00:00Z') })
  const counts = { uploads: 0, reads: 0, submits: 0, lookups: 0, gets: 0, cancels: 0 }
  const flags = {
    delay: 0,
    lost: false,
    missing: false,
    expiresAt: null as string | null,
    contentType: 'video/mp4',
    revoked: false,
    sessionExpired: false,
    afterUpload: () => {},
    onCreate: () => {},
    onSubmit: async () => {},
  }
  const { model, receipt } = orderGateway(flags, counts)
  const platform = mediaPlatform(t, counts, flags)
  const store = repository(flags)
  const access = {
    authorizeProjectScope: () => {
      if (flags.sessionExpired) throw new AccessError('SESSION_EXPIRED', '会话失效', 401, 'expired')
      return {
        ...route,
        userId: 'actor',
        project: { id: route.projectId },
        ownerNamespace: 'tenant',
        canWrite: true,
      }
    },
  }
  const service = (Service = DepthService) =>
    new Service(
      access as never,
      { forAssets: () => platform, forModel: () => model } as never,
      { store: () => store } as never,
      {} as never,
      { store: () => store } as never,
    )
  const api = service()
  return {
    api,
    service,
    counts,
    flags,
    receipt,
    store,
    submit: () => api.submit(route, body),
    reconcile: () => api.reconcileJob(route, store.findJob().id),
  }
}

function mediaPlatform(
  t: TestContext,
  counts: { reads: number; uploads: number },
  flags: { delay: number; contentType: string; afterUpload: () => void },
) {
  const types = new Map<string, string>()
  const files = new Map<string, Uint8Array>([['/depth', new Uint8Array(depth)]])
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).origin, origin)
    if (options.method === 'PUT') {
      files.set(new URL(url).pathname, options.body as Uint8Array)
      return new Response(null)
    }
    counts.reads++
    return new Response(new Uint8Array(files.get(new URL(url).pathname) ?? video(flags)), {
      headers: { 'content-type': flags.contentType },
    })
  })
  return {
    issueReadGrant: (_: unknown, versionId: string) => ({
      versionId,
      purpose: 'transfer',
      method: 'GET',
      url: origin + '/' + versionId,
      expiresAt: new Date(Date.now() + 5000).toISOString(),
    }),
    createUpload: (_: unknown, info: { byteSize: number; contentType: string }) => {
      const uploadId = 'work-' + ++counts.uploads
      types.set(uploadId, info.contentType)
      return {
        ...info,
        uploadId,
        partCount: 1,
        partSizeBytes: info.byteSize,
        uploadGrant: { url: origin + '/' + uploadId },
      }
    },
    acquireHold: () => {},
    completeUpload: (_: unknown, versionId: string, info: object) => {
      t.mock.timers.tick(flags.delay)
      flags.afterUpload()
      return { version: { ...info, versionId, contentType: types.get(versionId), status: 'ready' } }
    },
  }
}

function repository(flags: { contentType: string; revoked: boolean; onCreate: () => void }) {
  let saved: DepthJobRecord
  const canvas = canvasDocumentOf()
  const link = () => ({
    assetId: SOURCE_ASSET,
    platformVersionId: SOURCE_VERSION,
    contentType: flags.contentType,
    byteSize: video(flags).length,
    sha256: createHash('sha256').update(video(flags)).digest('hex'),
  })
  return {
    findCanvas: () => ({
      id: 'canvas',
      status: 'active',
      version: 1,
      document: canvasDocumentOf({
        nodes: canvas.nodes.map((node) => ({
          ...node,
          metadata: { ...node.metadata, mimeType: flags.contentType },
        })),
        media: canvas.media.map((media) => ({ ...media, mimeType: flags.contentType })),
      }),
    }),
    assetById: () => ({
      id: SOURCE_ASSET,
      status: flags.revoked ? 'deleted' : 'active',
      projectId: route.projectId,
    }),
    referenceFor: () => null,
    versionLinksForAsset: () => [link()],
    versionLinkByPlatformId: link,
    createOutbox: () => {},
    completeJob: (input: DepthCompleteInput) => {
      saved = {
        ...saved,
        status: 'succeeded',
        result: input.result,
        writeback: input.writeback,
        invocations: input.invocations,
      }
      return { outcome: 'succeeded', job: saved }
    },
    findJob: () => saved,
    findJobByKey: () => saved,
    createJob: (record: DepthJobRecord) => {
      if (saved) return { record: saved, created: false }
      flags.onCreate()
      saved = record
      return { record, created: true }
    },
    updatePendingJob: (_: unknown, id: string, patch: DepthPendingPatch) => {
      assert.equal(id, saved.id)
      if (saved.status !== 'pending') return null
      const values = JSON.parse(JSON.stringify(patch)) as Partial<DepthJobRecord>
      saved = { ...saved, ...values }
      return saved
    },
  }
}

export { body, built, depth, fixture, route }
