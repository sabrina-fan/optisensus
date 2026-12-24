import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  validateMediaOutputForRequest,
  type PlatformContext,
  type ReadGrantV3,
  type WriteGrantV3,
} from '../src/mp-003-contract.ts'
import { buildConcatJob, type ShotSpec } from '../src/mp-003-composition.ts'
import { startMp003Simulator, type Mp003Simulator } from './support/mp-003-simulator.mts'
import { clientFor, completedJob, requireOutput, storedExecution } from './support/mp003-v3-fixtures.mts'

let simulator: Mp003Simulator

before(async () => {
  simulator = await startMp003Simulator()
})

after(async () => {
  await simulator?.close()
})

const shots: readonly ShotSpec[] = [
  {
    shotId: 'shot-1',
    assetVersionId: 'demo-002',
    objectVersion: 'seg-1',
    sha256: 'a'.repeat(64),
    byteSize: 8192,
    width: 1920,
    height: 1080,
    fps: { numerator: 30, denominator: 1 },
    hasAudio: true,
  },
  {
    shotId: 'shot-2',
    assetVersionId: 'demo-002',
    objectVersion: 'seg-2',
    sha256: 'b'.repeat(64),
    byteSize: 8192,
    width: 1920,
    height: 1080,
    fps: { numerator: 30, denominator: 1 },
    hasAudio: true,
  },
  {
    shotId: 'shot-3',
    assetVersionId: 'demo-002',
    objectVersion: 'seg-3',
    sha256: 'c'.repeat(64),
    byteSize: 8192,
    width: 1280,
    height: 720,
    fps: { numerator: 24, denominator: 1 },
    hasAudio: true,
  },
]

const writeGrant: WriteGrantV3 = {
  url: 'https://cos.example.invalid/compose.mp4',
  expiresAt: '2030-01-01T00:05:00Z',
  maxBytes: 1_048_576,
  contentType: 'video/mp4',
}

function contextFor(namespace: string): PlatformContext {
  return {
    clientId: 'example-app',
    environment: 'test',
    tenantId: 'tenant-1',
    namespace,
    actorId: 'user-1',
    traceId: `trace-${namespace}-compose`,
  }
}

function readGrantFor(shot: ShotSpec): ReadGrantV3 {
  return {
    role: 'source',
    url: `https://cos.example.invalid/${shot.objectVersion}.mp4`,
    expiresAt: '2030-01-01T00:05:00Z',
    sha256: shot.sha256,
    byteSize: shot.byteSize,
    objectVersion: shot.objectVersion,
  }
}

test('业务同规格镜头规划为直拼请求并可由平台执行', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const copyBuilt = buildConcatJob({
    context: contextFor('wb:ic'),
    idempotencyKey: 'v3-compose-copy-1',
    assetVersionId: 'demo-002',
    shots: shots.slice(0, 2),
    readGrantFor,
    writeGrant,
  })
  assert.equal(copyBuilt.ok, true)
  if (!copyBuilt.ok) return
  assert.deepEqual(copyBuilt.plan.output, { mode: 'copy', format: 'mp4' })
  const copyExecution = await completedJob(simulator, ic, copyBuilt.request)
  assert.deepEqual(validateMediaOutputForRequest(copyExecution.output, copyBuilt.request), [])
  const copyOutput = requireOutput(copyExecution)
  assert.equal(copyOutput.width, 1920)
  assert.equal(copyOutput.height, 1080)
  assert.deepEqual(copyOutput.sourceObjectVersions, ['seg-1', 'seg-2'])
})

test('业务混合规格镜头规划为裁切转码拼接并可由平台执行', async () => {
  const jm = clientFor(simulator, 'wb:jm')
  const mixedBuilt = buildConcatJob({
    context: contextFor('wb:jm'),
    idempotencyKey: 'v3-compose-mixed-1',
    assetVersionId: 'demo-002',
    shots: [shots[0]!, shots[2]!],
    readGrantFor,
    writeGrant,
    options: {
      mode: 'transcode',
      width: 1280,
      height: 720,
      fps: 30,
      fit: 'contain',
      crop: { x: 0, y: 0, width: 640, height: 360 },
    },
  })
  assert.equal(mixedBuilt.ok, true)
  if (!mixedBuilt.ok) return
  assert.deepEqual(mixedBuilt.plan.output, {
    mode: 'transcode',
    format: 'mp4',
    width: 1280,
    height: 720,
    fps: 30,
    fit: 'contain',
    crop: { x: 0, y: 0, width: 640, height: 360 },
  })
  const mixedExecution = await completedJob(simulator, jm, mixedBuilt.request)
  assert.deepEqual(validateMediaOutputForRequest(mixedExecution.output, mixedBuilt.request), [])
  const mixedOutput = requireOutput(mixedExecution)
  assert.equal(mixedOutput.width, 1280)
  assert.equal(mixedOutput.height, 720)
  assert.deepEqual(mixedOutput.sourceObjectVersions, ['seg-1', 'seg-3'])
  const stored = storedExecution(simulator, mixedExecution.executionId).request
  assert.equal(stored.operation, 'media.concat')
  if (stored.operation === 'media.concat') {
    assert.equal(stored.output.mode, 'transcode')
  }
})
