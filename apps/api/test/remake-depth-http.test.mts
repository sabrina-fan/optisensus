import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { Module, type Type } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { generateSyntheticMultiShotMp4 } from './support/remake-plan-media-fixtures.mts'
import { planRequestHash } from '../src/remake-plan/snapshot.ts'
import type { RemakePlanRecord, RemakePlanVersionRecord } from '../src/remake-plan/types.ts'

const base = '/v1/workbench/workspaces/ws/workbenches/ic/projects/project/remake-plans'
const analysis = {
  requireDepth: true,
  depthJobId: 'depth_1',
  cuts: [30, 60],
  speechProfileKey: 'speech',
  ocrProfileKey: 'ocr',
}
const create = { requestKey: 'depth-case', referenceId: 'rr_1', name: '深度复刻' }
const probe = {
  assetVersionId: 'av_1',
  sourceObjectVersion: 'av_1',
  width: 320,
  height: 180,
  codedWidth: 320,
  codedHeight: 180,
  rotation: 0,
  firstPts: 0,
  durationPts: 270000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mp4',
}
function videoBytes() {
  const dir = mkdtempSync(join(tmpdir(), 'depth-route-'))
  try {
    const path = join(dir, 'reference.mp4')
    generateSyntheticMultiShotMp4('ffmpeg', path)
    return readFileSync(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function planStore() {
  let plan: RemakePlanRecord | undefined
  const versions: RemakePlanVersionRecord[] = []
  function save(next: RemakePlanRecord, version: RemakePlanVersionRecord) {
    versions.push(version)
    plan = next
    return plan
  }
  return {
    versions,
    findPlanByRequestKey: () => plan,
    findPlan: () => plan,
    findVersion: () => versions.at(-1),
    listVersions: () => versions,
    listRuns: () => [],
    createPlanWithVersion: save,
    appendVersion: ({ version }: { version: RemakePlanVersionRecord }) => {
      assert.ok(plan)
      return save({ ...plan, latestVersion: version.version }, version)
    },
    reserve: () => undefined,
    checkpoint: () => undefined,
    discard: () => undefined,
    finish: (_: unknown, _token: string, version: RemakePlanVersionRecord, next: RemakePlanRecord) =>
      save(next, version),
  }
}

function platformFixture(bytes: Buffer) {
  const calls: string[] = []
  const keys = Array.from({ length: 90 }, (_, frameIndex) => ({
    frameIndex,
    dx: 0.1,
    dy: 0,
    weight: 1,
    angle: 0,
  }))
  return {
    calls,
    probeSource: () => probe,
    assets: { callerOf: () => ({}), downloadInput: () => ({ bytes }) },
    loadDepthTrajectory: (_: unknown, _ref: string, jobId: string) => ({
      jobId,
      frameCount: 90,
      trajectory: {
        sourceFrameCount: 90,
        keys: jobId === 'empty' ? [] : keys,
        trackedFrames: jobId === 'empty' ? 0 : 90,
        cameraCompensated: true,
      },
    }),
    runOcrOnFrame: () => {
      calls.push('ocr')
      return { lines: [], blocked: null }
    },
    recoverSpeechAnalysis: () => {
      calls.push('lookup')
      return null
    },
    submitSpeechAnalysis: () => {
      calls.push('speech')
      return { analysisId: 'speech_1', status: 'pending' }
    },
  }
}

async function component(file: string, name: string) {
  const mod = (await import(new URL('../dist/' + file + '.js', import.meta.url).href)) as Record<
    string,
    Type<unknown>
  >
  return mod[name]!
}

function mediaFixture(t: TestContext) {
  const prior = process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
  process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
  t.after(() => {
    if (prior === undefined) delete process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
    else process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = prior
  })
  return videoBytes()
}

async function routes(t: TestContext) {
  const bytes = mediaFixture(t)
  const platform = platformFixture(bytes)
  const store = planStore()
  const reference = {
    id: 'rr_1',
    sourceVersionId: 'av_1',
    sourceObjectVersion: 'av_1',
    sha256: 'a'.repeat(64),
    assetId: 'asset',
    byteSize: bytes.length,
    probe,
  }
  const scope = {
    userId: 'actor',
    workspaceId: 'ws',
    project: { id: 'project' },
    ownerNamespace: 'ns',
    workbench: 'ic',
    canWrite: true,
  }
  const service = (file: string, name: string) =>
    component('remake-plan/' + file + '.service', 'RemakePlan' + name + 'Service')
  class RouteModule {}
  Module({
    controllers: [await component('remake-plan/controller', 'RemakePlanController')],
    providers: [
      await service('http', 'Http'),
      await service('plans', ''),
      await service('analysis', 'Analysis'),
      await service('context', 'Context'),
      { provide: await service('database', 'Database'), useValue: { store: () => store } },
      { provide: await service('platform', 'Platform'), useValue: platform },
      { provide: await service('runs', 'Runs'), useValue: { views: () => [] } },
      {
        provide: await component('remake-database.service', 'RemakeDatabaseService'),
        useValue: { store: () => ({ findReference: () => reference }) },
      },
      {
        provide: await component('workbench-access.service', 'WorkbenchAccessService'),
        useValue: { authorizeProjectScope: () => scope },
      },
      {
        provide: await component('observability-recorder', 'ObservabilityRecorder'),
        useValue: { record: () => undefined },
      },
    ],
  })(RouteModule)
  const app = await NestFactory.create<NestFastifyApplication>(RouteModule, new FastifyAdapter(), {
    logger: false,
    abortOnError: false,
  })
  t.after(() => app.close())
  await app.init()
  const post = (payload: object, suffix = '') => app.inject({ method: 'POST', url: base + suffix, payload })
  return { app, post, store, calls: platform.calls }
}

function rejected(response: { statusCode: number; body: string }, code: string) {
  assert.equal(response.statusCode, 422, response.body.slice(0, 200))
  assert.equal((JSON.parse(response.body) as { code: string }).code, code)
}

test('MP-DEPTH HTTP 全片手动运镜禁止再分析改回跟随并送 OCR、语音或写入新版本', async (t) => {
  const { app, post, store, calls } = await routes(t)
  const initial = await post({ ...create, cuts: analysis.cuts })
  assert.equal(initial.statusCode, 201, initial.body.slice(0, 200))
  const first = store.versions[0]!
  assert.equal(first.snapshot.shots.length, 3)
  const path = '/' + first.planId
  const shots = first.snapshot.shots.map(({ index }) => ({ index, camera: index === 0 ? 'fixed' : 'push' }))
  const patch = await app.inject({
    method: 'PATCH',
    url: base + path,
    payload: { expectedVersion: 1, shots },
  })
  assert.equal(patch.statusCode, 200, patch.body.slice(0, 200))
  const before = store.versions[1]!
  assert.deepEqual(
    before.snapshot.shots.map((s) => s.camera),
    ['fixed', 'push', 'push'],
  )
  rejected(await post(analysis, path + '/analyze'), 'REMAKE_DEPTH_NO_TRACK')
  assert.deepEqual(calls, [])
  assert.equal(store.versions.length, 2)
  assert.equal(store.findVersion(), before)
})

test('MP-DEPTH HTTP 缺深度或无轨迹均拒绝，正常轨迹允许 OCR 和语音', async (t) => {
  const { post, store, calls } = await routes(t)
  const body = { ...create, ...analysis }
  rejected(await post({ ...body, depthJobId: undefined }), 'REMAKE_DEPTH_REQUIRED')
  rejected(await post({ ...body, depthJobId: 'empty' }), 'REMAKE_DEPTH_NO_TRACK')
  assert.deepEqual(calls, [])
  assert.equal(store.versions.length, 0)
  const ok = await post(body)
  assert.equal(ok.statusCode, 201, ok.body.slice(0, 200))
  assert.equal(store.versions[0]?.snapshot.depth?.applied, true)
  assert.ok(store.versions[0]?.snapshot.shots.some((s) => s.mediaKeys?.length))
  assert.equal(calls.filter((c) => c === 'ocr').length, 3)
  assert.equal(calls.filter((c) => c === 'speech').length, 1)
})

function pending(body: typeof analysis & typeof create, prepared?: unknown) {
  const hash = planRequestHash(body)
  const acceptance = {
    initial: true,
    hash,
    actor: 'actor',
    leaseUntil: 0,
    ocr: [],
    speechKey: 'original',
    prepared,
  }
  return JSON.parse(JSON.stringify({ requestHash: hash, acceptance })) as RemakePlanRecord
}

test('MP-DEPTH HTTP 恢复旧快照缺应用标记或有效分镜时拒绝，禁止查补语音或生成普通版本', async (t) => {
  const { post, store, calls } = await routes(t)
  const body = { ...create, ...analysis }
  const prepared = {
    depth: { jobId: 'depth_1' },
    shots: [
      {
        camera: 'follow',
        amount: 100,
        frames: 30,
        mediaKeys: Array.from({ length: 7 }, (_, i) => [i, 0, 0, 1, 0]),
      },
    ],
  }
  const depth = { jobId: 'depth_1', applied: true }
  for (const snapshot of [prepared, { depth, shots: [] }, { depth, shots: null }, { depth, shots: [null] }]) {
    store.findPlanByRequestKey = () => pending(body, snapshot)
    rejected(await post(body), 'REMAKE_DEPTH_NO_TRACK')
  }
  assert.deepEqual(calls, [])
  assert.equal(store.versions.length, 0)
})

test('MP-DEPTH HTTP 旧受理无分镜快照且查无原单时，无轨迹不可补交语音', async (t) => {
  const { post, store, calls } = await routes(t)
  const body = { ...create, ...analysis, depthJobId: 'empty' }
  store.findPlanByRequestKey = () => pending(body)
  rejected(await post(body), 'REMAKE_DEPTH_NO_TRACK')
  assert.deepEqual(calls, ['lookup'])
  assert.equal(store.versions.length, 0)
})
