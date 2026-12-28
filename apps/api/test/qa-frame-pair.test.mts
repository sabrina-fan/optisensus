import { seededOpeningId } from './support/qa-load-pricing.mts'
import { frameModel as model, verifyImage, verifyExecution } from './qa-frame-pair-evidence.mts'
import assert from 'node:assert/strict'
import { jm } from './qa-frame-pair-jm.mts'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import { startQaLoadEnvironment } from './support/qa-load-environment.mts'
import type { QaLoadEnvironment } from './support/qa-load-environment-types.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import { referenceOf, frameOf } from './support/remake-http-harness-assertions.mts'
import { rotatedClip } from './support/qa-runtime-jm-media.mts'
import { sourceOf, attachmentsOf } from './support/frame-studio-http-helpers.mts'
import { FULL_SERVICE_SCOPE } from '../../../tools/dev/integration/identity-token.mts'

function offsetClip(env: QaLoadEnvironment) {
  const bytes = rotatedClip(270)
  const target = join(env.dirs.businessTmp, 'offset.mp4')
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      'pipe:0',
      '-c',
      'copy',
      '-output_ts_offset',
      '2.5',
      '-movflags',
      '+faststart',
      target,
    ],
    { input: bytes, timeout: 15000 },
  )
  return readFileSync(target)
}

async function prepare(env: QaLoadEnvironment, bench: 'ic' | 'cy') {
  const group = env.groups[bench]
  const { ctx } = env
  const project = await createNamedProject(ctx, group, '旋转取帧')
  const benchPath = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/' + bench
  const root = benchPath + '/projects/' + project.id
  const post = (path: string, body?: unknown) =>
    ctx.client.request(root + path, {
      cookie: group.account.cookie,
      method: 'POST',
      ...(body === undefined ? {} : { body }),
    })
  const usage = benchPath + '/usage'
  const terms = ['compute_ms', 'provider_fee_micros'].map((unit) => ({
    unit,
    estimateAmount: 1000,
    multiplierNumerator: 1,
    multiplierDenominator: 1,
  }))
  const entitlementId = seededOpeningId(env.context, group)
  for (const { unit } of terms) {
    const budget = await ctx.client.request(usage + '/budgets', {
      cookie: group.account.cookie,
      method: 'PUT',
      body: { entitlementId, userId: group.account.userId, model, unit, limitAmount: 100000 },
    })
    assert.equal(budget.status, 200)
  }
  const price = await ctx.client.request(usage + '/pricing-rules', {
    cookie: group.account.cookie,
    method: 'POST',
    body: { entitlementId, taskKind: bench === 'ic' ? 'remake_frame' : 'clip_frame', model, terms },
  })
  assert.equal(price.status, 201, price.text)
  const uploaded = await uploadNewAsset(ctx, group, project, {
    fileName: 'pair.mp4',
    name: 'pair',
    category: 'video',
    purpose: bench === 'ic' ? 'reference' : 'source',
    bytes: bench === 'ic' ? rotatedClip(90) : offsetClip(env),
    contentType: 'video/mp4',
  })
  return { group, post, uploaded }
}

async function ic(env: QaLoadEnvironment) {
  const { group, post, uploaded } = await prepare(env, 'ic')
  const imported = await post('/remake-references', {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  })
  const ref = referenceOf(imported, 201)
  assert.equal(ref.probe.rotation, 90)
  const path = '/remake-references/' + ref.id + '/frames'
  const bad = await post(path, { timeSeconds: '4', requestKey: 'pair-end' })
  assert.equal(bad.status, 422, bad.text)
  let frame = frameOf(await post(path, { timeSeconds: '3.875', requestKey: 'pair-point' }), 201)
  const deadline = Date.now() + 15000
  while (frame.status === 'pending' && Date.now() < deadline) {
    await delay(100)
    frame = frameOf(await post(path + '/' + frame.id + '/reconcile'), 200)
  }
  assert.equal(frame.status, 'ready', JSON.stringify(frame.error))
  const basis = frame.basis
  assert.ok(basis)
  assert.equal(basis.selection.point.pts, 63488)
  assert.equal(basis.actual.pts, 61440)
  await verifyImage(env, group, basis.output.objectVersion, basis.output.sha256)
  assert.equal(await verifyExecution(env, group, uploaded.sha256, basis.output.sha256), frame.executionId)
}

async function cy(env: QaLoadEnvironment) {
  const { group, post, uploaded } = await prepare(env, 'cy')
  const path = '/frame-jobs'
  const versionId = uploaded.version.versionId
  const time = { timeBaseNumerator: 1, timeBaseDenominator: 16384 }
  const source = sourceOf(
    { assetId: uploaded.asset.id, version: uploaded.version },
    { width: 720, height: 1280, fileName: 'pair.mp4' },
  )
  const body = {
    intentKey: 'pair-cy',
    projectRevision: 1,
    source,
    selection: { strategy: 'timestamp', point: { pts: 104448, ...time } },
    mapping: {
      version: 'pair-map',
      ...time,
      frameIndex: 15,
      frameStartPts: 102400,
      frameEndPts: 106496,
      sourceFirstPts: 40960,
    },
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
    attachmentsBefore: 0,
    attachments: attachmentsOf(versionId, 15, { seconds: '3.875', width: 720, height: 1280 }),
  }
  const created = await post(path, body)
  assert.equal(created.status, 201, created.text)
  type Job = {
    jobId: string
    executionId: string
    status: string
    error?: unknown
    output: {
      verification: { actual: { pts: number }; savedSeconds: string; requestPoint: { pts: number } }
      registration: { purpose: string; platformVersionId: string }
      objectVersion: string
      sha256: string
    }
  }
  let job = (created.body as { job: Job }).job
  const deadline = Date.now() + 15000
  while (!['succeeded', 'failed', 'cancelled'].includes(job.status) && Date.now() < deadline) {
    const response = await post(path + '/' + job.jobId + '/reconcile')
    assert.equal(response.status, 200, response.text)
    job = (response.body as { job: Job }).job
    if (job.status !== 'succeeded') await delay(100)
  }
  assert.equal(job.status, 'succeeded', JSON.stringify(job.error))
  assert.equal(job.output.verification.actual.pts, 102400)
  assert.equal(job.output.verification.requestPoint.pts, 104448)
  assert.equal(job.output.verification.savedSeconds, '3.875')
  assert.equal(job.output.registration.purpose, 'output')
  assert.equal(job.output.registration.platformVersionId, job.output.objectVersion)
  await verifyImage(env, group, job.output.objectVersion, job.output.sha256)
  assert.equal(await verifyExecution(env, group, uploaded.sha256, job.output.sha256), job.executionId)
}

test('QA-RUNTIME 业务取帧与本机媒体服务联验', async (t) => {
  const env = await startQaLoadEnvironment({
    businessEnv: { OPTISENSUS_SERVICE_JWT_SCOPE: FULL_SERVICE_SCOPE },
    platformEnv: { PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true' },
  })
  t.after(async () => {
    await env.dispose()
    assert.equal(existsSync(env.workspace), false)
    t.diagnostic('已回收 ' + env.runId)
  })
  await t.test('IC-015', () => ic(env))
  await t.test('CY-007', () => cy(env))
  await t.test('JM-006 首段尾帧与 JM-012 异版本重做保护', () => jm(env))
})
