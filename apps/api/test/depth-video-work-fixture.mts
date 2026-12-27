import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { VersionLinkRecord } from '../src/asset-records.ts'
import { clip } from './depth-video-clips.mts'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  canvasDocumentOf,
  SOURCE_ASSET,
  SOURCE_VERSION,
  CANVAS_SOURCE_NODE,
} from './support/depth-http-fixture-data.mts'

const { DepthService } = (await import(
  new URL('../dist/depth.service.js', import.meta.url).href
)) as typeof import('../src/depth.service.js')
const { jobData, toJobRecord } = (await import(
  new URL('../dist/depth-store-records.js', import.meta.url).href
)) as typeof import('../src/depth-store-records.js')
const { AccessError } = (await import(
  new URL('../dist/access-policy.js', import.meta.url).href
)) as typeof import('../src/access-policy.js')
const { canonicalJson, sha256Hex } = (await import(
  new URL('../dist/mp-003-contract.js', import.meta.url).href
)) as typeof import('../src/mp-003-contract.js')

export const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const contentType = 'video/mp4'
const assetId = SOURCE_ASSET,
  versionId = SOURCE_VERSION,
  projectId = 'project'
const route = { workspaceId: 'ws', projectId, workbench: 'ic', cookieHeader: undefined } as const

const ownerNamespace = 'owner'

type VideoLink = Pick<
  VersionLinkRecord,
  'assetId' | 'platformVersionId' | 'contentType' | 'byteSize' | 'sha256'
>

export function videoCanvasDocument(link: VideoLink) {
  const canvas = canvasDocumentOf()
  const media = { mimeType: link.contentType, bytes: link.byteSize, sha256: link.sha256 }
  const assetReference = { assetId: link.assetId, versionId: link.platformVersionId }
  return {
    ...canvas,
    nodes: canvas.nodes.map((node) => ({
      ...node,
      metadata: { ...node.metadata, ...media, assetReference },
    })),
    media: canvas.media.map((entry) => ({ ...entry, ...media })),
  }
}

type Trigger = 'canvas' | 'remake'
type Files = Map<string, Buffer>
async function mediaFiles(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'depth-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  clip(dir, false)
  clip(dir, true)
  const source = await readFile(join(dir, 'source.mp4'))
  const depth = await readFile(join(dir, 'depth.mp4'))
  const files = new Map([
    [SOURCE_VERSION, source],
    ['hevc', depth],
  ])
  t.mock.method(globalThis, 'fetch', async (raw: string, options: RequestInit) => {
    const url = new URL(raw)
    assert.equal(url.origin, 'http://127.0.0.1')
    const id = url.pathname.slice(1)
    if (options.method === 'PUT') {
      files.set(id, Buffer.from(options.body as Uint8Array))
      return new Response(null)
    }
    return new Response(files.get(id), { headers: { 'content-type': 'video/mp4' } })
  })
  return { files, source, depth }
}

function projectAssets(source: Buffer, scenario: string) {
  const link = {
    workspaceId: route.workspaceId,
    ownerNamespace,
    assetId,
    platformVersionId: versionId,
    sha256: digest(source),
    byteSize: source.length,
    contentType,
  }
  const assets = {
    store: async () => ({
      assetById: () => ({
        id: assetId,
        workspaceId: route.workspaceId,
        ownerNamespace,
        status: 'active',
        projectId: scenario === 'other-project' ? 'other' : projectId,
      }),
      referenceFor: () => null,
      versionLinksForAsset: () => [link],
      versionLinkByPlatformId: () => link,
    }),
  }
  const reference = {
    ...link,
    id: 'ref',
    sourceVersionId: versionId,
    sourceObjectVersion: 'obj',
    probe: {
      assetVersionId: versionId,
      sourceObjectVersion: 'obj',
      width: 480,
      height: 270,
      codedWidth: 480,
      codedHeight: 270,
      rotation: 0,
      firstPts: 0,
      durationPts: 270000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 90000,
      frameRateNumerator: 30,
      frameRateDenominator: 1,
      endConfirmed: true,
      hasAudio: false,
      videoCodec: 'h264',
      formatName: 'mp4',
    },
  }
  return { assets, reference, link }
}

function mediaPlatform(files: Files, scenario: string) {
  return {
    issueReadGrant: (_: unknown, id: string) => ({
      versionId: id,
      method: 'GET',
      purpose: 'transfer',
      expiresAt: new Date(
        Date.now() + (scenario === 'expired' && id === 'hevc' ? -1000 : 60000),
      ).toISOString(),
      url: 'http://127.0.0.1/' + id,
    }),
    createUpload: (_: unknown, input: { retentionClass: string; byteSize: number }) => ({
      ...input,
      uploadId: input.retentionClass,
      partCount: 1,
      partSizeBytes: input.byteSize,
      uploadGrant: { url: 'http://127.0.0.1/' + input.retentionClass },
    }),
    completeUpload: (_: unknown, id: string) => ({
      version: {
        versionId: id,
        sha256: digest(files.get(id)!),
        byteSize: files.get(id)!.length,
        status: 'ready',
        contentType: id === 'temp' ? contentType : 'video/x-msvideo',
      },
    }),
    acquireHold: () => {},
  }
}

function modelProfile(scenario: string) {
  return {
    purpose: 'vision.depth',
    profileKey: 'depth-mk',
    modelId: 'mk',
    configVersion: 3,
    provider: 'volcengine-mediakit',
    available: true,
    authorization: {
      authorized: scenario !== 'revoked',
      state: scenario === 'revoked' ? 'revoked' : 'active',
      expiresAt: null,
    },
    inputDigest: '',
    parameters: {},
  }
}

function assertRequest(
  request: unknown,
  sample: { assetVersionId: string; digest: string; mediaType: string },
) {
  assert.deepEqual(request, {
    purpose: 'vision.depth',
    profileKey: 'depth-mk',
    expectedModel: { modelId: 'mk', configVersion: 3 },
    idempotencyKey: 'once',
    parameters: {},
    input: {
      mediaTool: {
        kind: 'video-depth',
        sample,
        width: 480,
        height: 270,
        durationMs: 3000,
        frameCount: 90,
        fpsNumerator: 30,
        fpsDenominator: 1,
      },
    },
  })
}

function modelGateway(files: Files, depth: Buffer, scenario: string, trigger: Trigger) {
  const profile = modelProfile(scenario)
  const counts = { submissions: 0, lookups: 0 }
  function sample() {
    return { assetVersionId: 'temp', digest: digest(files.get('temp')!), mediaType: contentType }
  }
  const model = {
    listCapabilities: () => [profile],
    submitInvocation: (_: unknown, request: unknown) => {
      counts.submissions++
      assertRequest(request, sample())
      profile.inputDigest = sha256Hex(canonicalJson((request as { input: unknown }).input))
      if (trigger === 'remake') throw new AccessError('MODEL_PROVIDER_UNAVAILABLE', 'lost', 503, 'lost')
      return { invocation: { ...profile, invocationId: 'order', status: 'running' } }
    },
    cancelInvocation: () => ({ ...profile, invocationId: 'order', status: 'succeeded' }),
    lookupInvocation: () => {
      counts.lookups++
      return { ...profile, invocationId: 'order', status: 'running' }
    },
    getInvocation: () => ({
      ...profile,
      configVersion: scenario === 'wrong-model' ? 4 : 3,
      inputDigest: scenario === 'wrong-digest' ? 'c'.repeat(64) : profile.inputDigest,
      invocationId: 'order',
      status: 'succeeded',
      output: {
        kind: 'video-depth',
        sample: sample(),
        durationMs: 3000,
        codec: 'hevc',
        representation: 'relative-grayscale',
        artifact: {
          platformVersionId: 'hevc',
          digest: digest(depth),
          mediaType: contentType,
          byteSize: depth.length,
        },
      },
    }),
  }
  return { model, counts }
}

function jobStore(trigger: Trigger, link: VideoLink) {
  let saved: ReturnType<typeof toJobRecord>
  return {
    findCanvas: () => ({ id: 'canvas', version: 1, status: 'active', document: videoCanvasDocument(link) }),
    findJobByKey: () => saved,
    findJob: () => saved,
    createJob: (job: typeof saved) => {
      const row = jobData(job, {})
      assert.equal(row.frameIntervalMs, 33)
      saved = toJobRecord(row)
      assert.equal(saved.frameIntervalMs, 1000 / 30)
      return { record: saved, created: true }
    },
    updatePendingJob: (_: unknown, _id: string, patch: object) => (saved = { ...saved, ...patch }),
    createOutbox: () => {},
    completeJob: (input: typeof saved & { canvas?: { expectedVersion: number } }) => {
      if (trigger === 'canvas') assert.equal(input.canvas?.expectedVersion, 1)
      saved = {
        ...saved,
        status: 'succeeded',
        result: input.result,
        writeback: input.writeback,
        invocations: input.invocations,
      }
      return { outcome: 'succeeded', job: saved }
    },
  }
}

function submitBody(trigger: Trigger, scenario: string) {
  const body = {
    trigger,
    assetId,
    versionId,
    idempotencyKey: 'once',
    profileKey: 'depth-mk',
    frameCount: 30,
    frameIntervalMs: 100,
    parameters: {
      videoDepth: {
        cuts: [30, 60],
        calibration: [
          { frame: 0, near: [40, 60], far: [5, 5] },
          { frame: 29, near: [100, 60], far: [5, 5] },
        ],
      },
    },
    ...(trigger === 'canvas'
      ? { sourceNodeId: CANVAS_SOURCE_NODE, canvasId: 'canvas', expectedVersion: 1 }
      : { referenceId: 'ref' }),
  }
  if (scenario === 'no-foreground')
    body.parameters.videoDepth.cuts = Array.from({ length: 89 }, (_, i) => i + 1)
  return body
}

export async function workFixture(t: TestContext, scenario: string, trigger: Trigger) {
  const { files, source, depth } = await mediaFiles(t)
  const { assets, reference, link } = projectAssets(source, scenario)
  const platform = mediaPlatform(files, scenario)
  const { model, counts } = modelGateway(files, depth, scenario, trigger)
  const store = jobStore(trigger, link)
  const access = {
    authorizeProjectScope: () => ({
      ...route,
      userId: 'user',
      ownerNamespace,
      project: { id: projectId },
      canWrite: true,
    }),
  }
  const service = new DepthService(
    access as never,
    { forAssets: () => platform, forModel: () => model } as never,
    assets as never,
    { store: () => ({ findReference: () => reference }) } as never,
    { store: () => store } as never,
  )
  return { route, service, files, counts, store, body: submitBody(trigger, scenario) }
}
