import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  BADSHA_ASSET,
  BADSHA_VERSION,
  IMAGE_ASSET,
  IMAGE_REFERENCE,
  IMAGE_VERSION,
  INDET_ASSET,
  INDET_VERSION,
  INDETERMINATE_REFERENCE,
  MISMATCH_SHA_REFERENCE,
  MISSING_LINK_REFERENCE,
  NOLINK_ASSET,
  NOLINK_REF_VERSION,
  OTHER_ASSET,
  OTHER_VERSION,
  SOURCE_ASSET,
  jobOf,
  jobsOf,
  startDepthHttpFixture,
  type DepthHttpFixture,
} from './support/depth-http-fixture.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

let fx: DepthHttpFixture

before(async () => {
  fx = await startDepthHttpFixture()
})

after(async () => {
  await fx?.close()
})

function assertError(response: ApiResponse, status: number, code: string, message?: string): void {
  assert.equal(response.status, status, response.text)
  const body = response.body as { code: string; message: string }
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  assert.equal(body.code, code)
  if (message !== undefined) assert.equal(body.message, message)
  else assert.ok(body.message.length > 0)
  for (const field of [
    'ownerNamespace',
    'owner_namespace',
    'workspaceId',
    'workspace_id',
    'createdByUserId',
  ]) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
}

function invalidFieldBodies(
  base: Record<string, unknown>,
  remakes: Record<string, unknown>,
  canvasId: string,
): [unknown, number, string, string?][] {
  return [
    [{}, 400, 'INVALID_DEPTH_REQUEST', 'trigger 必须是 canvas 或 remake'],
    [[], 400, 'INVALID_DEPTH_REQUEST', '请求正文必须是对象'],
    [{ ...base, extra: 'tamper' }, 400, 'INVALID_DEPTH_REQUEST', '请求包含未知或不适用的字段'],
    [{ ...base, referenceId: 'ref_extra' }, 400, 'INVALID_DEPTH_REQUEST', '请求包含未知或不适用的字段'],
    [{ ...remakes, canvasId }, 400, 'INVALID_DEPTH_REQUEST', '请求包含未知或不适用的字段'],
    [
      { ...base, includeMotionTrack: false },
      400,
      'DEPTH_TRACK_REQUIRED',
      '深度任务必须生成完整轨迹，不能关闭运动轨迹',
    ],
    [
      { ...base, parameters: { depthRangeStartFrame: 0 } },
      400,
      'DEPTH_PARAMETERS_RESERVED',
      'parameters 不能包含深度分段保留字段',
    ],
    [
      { ...base, parameters: { depthRangeEndFrame: 3 } },
      400,
      'DEPTH_PARAMETERS_RESERVED',
      'parameters 不能包含深度分段保留字段',
    ],
    [{ ...base, parameters: [] }, 400, 'INVALID_DEPTH_REQUEST', 'parameters 必须是合法 JSON 对象'],
    [{ ...base, frameCount: 0 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, frameCount: 5401 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, frameCount: 1.5 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, frameCount: '3' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, frameIntervalMs: 0 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, frameIntervalMs: 60_001 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, frameIntervalMs: 2.5 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, segmentFrameLimit: 1 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, segmentFrameLimit: 1001 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, segmentOverlapFrames: -1 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, segmentOverlapFrames: 65 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, assetId: 'bad id' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, versionId: '' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, profileKey: 'bad profile' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, idempotencyKey: '' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, canvasId: 'bad id' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, sourceNodeId: '' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, expectedVersion: 0 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, expectedVersion: 1.5 }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, expectedVersion: '1' }, 400, 'INVALID_DEPTH_REQUEST'],
  ]
}

function invalidMotionBodies(
  base: Record<string, unknown>,
  remakes: Record<string, unknown>,
): [unknown, number, string, string?][] {
  return [
    [{ ...base, cameraMotion: 'x' }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, cameraMotion: [{ frame: 0, dx: 0, dy: 0, extra: 1 }] }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, cameraMotion: [{ frame: 0, dx: 0 }] }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...base, cameraMotion: [{ frame: 3, dx: 0, dy: 0 }] }, 400, 'INVALID_DEPTH_REQUEST'],
    [
      {
        ...base,
        cameraMotion: [
          { frame: 2, dx: 0, dy: 0 },
          { frame: 2, dx: 1, dy: 0 },
        ],
      },
      400,
      'INVALID_DEPTH_REQUEST',
    ],
    [{ ...base, cameraMotion: [{ frame: 1, dx: null, dy: 0 }] }, 400, 'INVALID_DEPTH_REQUEST'],
    [{ ...remakes, referenceId: 'bad ref' }, 400, 'INVALID_DEPTH_REQUEST'],
  ]
}

test('depth submit validates request fields strictly before any model call', async () => {
  const canvas = await fx.createCanvas('输入校验')
  const base = fx.canvasJob(canvas, { frameCount: 3 })
  const remakes = fx.remakeJob({ frameCount: 3 })
  const invalidBodies = [
    ...invalidFieldBodies(base, remakes, canvas.id),
    ...invalidMotionBodies(base, remakes),
  ]
  for (const [body, status, code, message] of invalidBodies) {
    const response = await fx.submit(fx.projectA.id, body)
    assertError(response, status, code, message)
  }
  const missingKey: Record<string, unknown> = { ...base }
  delete missingKey.idempotencyKey
  const missing = await fx.submit(fx.projectA.id, missingKey)
  assert.equal(missing.status, 400, missing.text)
  assert.equal((missing.body as { code: string }).code, 'INVALID_DEPTH_REQUEST')
  assert.match((missing.body as { message: string }).message, /^缺少字段 /u)
  const missingRemakeRef: Record<string, unknown> = { ...remakes }
  delete missingRemakeRef.referenceId
  const missingRef = await fx.submit(fx.projectA.id, missingRemakeRef)
  assert.equal(missingRef.status, 400, missingRef.text)
  assert.match((missingRef.body as { message: string }).message, /^缺少字段 /u)
  const invalidTrackType = await fx.submit(fx.projectA.id, { ...base, includeMotionTrack: 'yes' })
  assertError(invalidTrackType, 400, 'INVALID_DEPTH_REQUEST', 'includeMotionTrack 必须是布尔值')
  assert.equal(fx.harness.simulator.requests.length, 0)
  assert.deepEqual(jobsOf(await fx.listJobs(fx.projectA.id)), [])
  const still = await fx.openCanvas(canvas.id)
  assert.equal(still.version, 1)
})

function remakeTargetCases(): [Record<string, unknown>, number, string, string][] {
  return [
    [{ referenceId: 'ref_missing' }, 404, 'REMAKE_REFERENCE_NOT_FOUND', '参考片不存在或无权访问'],
    [
      { assetId: OTHER_ASSET, versionId: OTHER_VERSION },
      422,
      'DEPTH_SOURCE_MISMATCH',
      '请求素材与参考片锁定来源不一致',
    ],
    [
      { referenceId: INDETERMINATE_REFERENCE, assetId: INDET_ASSET, versionId: INDET_VERSION },
      422,
      'REMAKE_SOURCE_INDETERMINATE',
      '参考片结束位置未确认，无法提交深度任务',
    ],
    [
      { referenceId: MISSING_LINK_REFERENCE, assetId: NOLINK_ASSET, versionId: NOLINK_REF_VERSION },
      409,
      'REMAKE_SOURCE_UNAVAILABLE',
      '参考片源版本不可用',
    ],
    [
      { referenceId: MISMATCH_SHA_REFERENCE, assetId: BADSHA_ASSET, versionId: BADSHA_VERSION },
      409,
      'REMAKE_SOURCE_MISMATCH',
      '参考片源版本与锁定信息不一致',
    ],
    [
      { referenceId: IMAGE_REFERENCE, assetId: IMAGE_ASSET, versionId: IMAGE_VERSION },
      422,
      'DEPTH_SOURCE_NOT_VIDEO',
      '深度任务仅支持视频素材',
    ],
  ]
}

test('canvas and remake targets reject missing, mismatched, stale and unconfirmed sources', async () => {
  const canvas = await fx.createCanvas('目标校验')
  const missingCanvas = await fx.submit(
    fx.projectA.id,
    fx.canvasJob(canvas, { canvasId: 'prj_missing_canvas' }),
  )
  assertError(missingCanvas, 404, 'DEPTH_CANVAS_NOT_FOUND', '画布项目不存在或无权访问')
  const staleCanvas = await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { expectedVersion: 9 }))
  assertError(staleCanvas, 412, 'CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  const sourceMismatch = await fx.submit(
    fx.projectA.id,
    fx.canvasJob(canvas, { assetId: OTHER_ASSET, versionId: OTHER_VERSION }),
  )
  assertError(sourceMismatch, 422, 'DEPTH_SOURCE_MISMATCH', '请求素材与画布来源视频节点不一致')
  const versionMismatch = await fx.submit(
    fx.projectA.id,
    fx.canvasJob(canvas, { assetId: SOURCE_ASSET, versionId: OTHER_VERSION }),
  )
  assertError(versionMismatch, 422, 'DEPTH_SOURCE_MISMATCH', '请求素材与画布来源视频节点不一致')
  const missingNode = await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { sourceNodeId: 'missing-node' }))
  assert.equal(missingNode.status, 422, missingNode.text)
  assert.equal((missingNode.body as { code: string }).code, 'CANVAS_FRAME_SOURCE_INVALID')

  const remakeCases = remakeTargetCases()
  for (const [overrides, status, code, message] of remakeCases) {
    const response = await fx.submit(fx.projectA.id, fx.remakeJob({ frameCount: 3, ...overrides }))
    assertError(response, status, code, message)
  }
  assert.equal(fx.harness.simulator.requests.length, 0)
  assert.deepEqual(jobsOf(await fx.listJobs(fx.projectA.id)), [])
  assert.equal((await fx.openCanvas(canvas.id)).version, 1)
})

test('depth jobs enforce project permissions, roles and ic workbench only', async () => {
  const canvas = await fx.createCanvas('授权校验')
  const body = fx.canvasJob(canvas, { frameCount: 3 })
  const anonymous = await fx.harness.request(
    `/v1/workbench/workspaces/${fx.sc.group.workspaceId}/workbenches/ic/projects/${fx.projectA.id}/depth-jobs`,
    { method: 'POST', body },
  )
  assert.equal(anonymous.status, 401, anonymous.text)
  assert.deepEqual(Object.keys(anonymous.body as object).sort(), ['code', 'message'])
  const foreign = await fx.submit(fx.projectA.id, body, { cookie: 'better-auth.session_token=invalid' })
  assert.equal(foreign.status, 401, foreign.text)
  const missingProject = await fx.submit('prj_missing_depth_project', body)
  assertError(missingProject, 403, 'PROJECT_FORBIDDEN', '项目不存在或无权访问')
  const viewer = await fx.harness.addViewer(fx.sc)
  const viewerSubmit = await fx.submit(fx.projectA.id, body, { cookie: viewer.cookie })
  assertError(viewerSubmit, 403, 'ROLE_FORBIDDEN', '当前角色无权执行该操作')
  const cyBody = fx.remakeJob({ frameCount: 3, referenceId: 'ref_workbench_check' })
  const cyResponse = await fx.harness.request(
    `/v1/workbench/workspaces/${fx.cySc.group.workspaceId}/workbenches/cy/projects/${fx.cyProject.id}/depth-jobs`,
    { method: 'POST', body: cyBody, cookie: fx.cySc.group.account.cookie },
  )
  assertError(cyResponse, 403, 'DEPTH_WORKBENCH_FORBIDDEN', '云深度仅属于无限画布工作台')
  const crossScenario = await fx.harness.request(
    `/v1/workbench/workspaces/${fx.otherSc.group.workspaceId}/workbenches/${fx.otherSc.group.workbench}/projects/${fx.otherProject.id}/depth-jobs`,
    { method: 'POST', body: cyBody, cookie: fx.sc.group.account.cookie },
  )
  assert.equal(crossScenario.status, 403, crossScenario.text)
  assert.equal(fx.harness.simulator.requests.length, 0)
  assert.deepEqual(jobsOf(await fx.listJobs(fx.projectA.id)), [])
})

test('depth job read, reconcile, cancel and video are isolated by project and role', async () => {
  const canvas = await fx.createCanvas('项目隔离')
  const job = jobOf(await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { frameCount: 3 })), 202)
  assert.equal(job.status, 'succeeded')
  assert.ok(job.result)
  const viewer = await fx.harness.addViewer(fx.sc)
  const viewerList = await fx.listJobs(fx.projectA.id, { cookie: viewer.cookie })
  assert.equal(viewerList.status, 200, viewerList.text)
  assert.ok(jobsOf(viewerList).some((item) => item.id === job.id))
  const viewerGet = await fx.getJob(fx.projectA.id, job.id, { cookie: viewer.cookie })
  assert.equal(jobOf(viewerGet, 200).id, job.id)
  const viewerVideo = await fx.downloadVideo(fx.projectA.id, job.id, { cookie: viewer.cookie })
  assert.equal(viewerVideo.status, 200, viewerVideo.text)
  const viewerCancel = await fx.cancel(fx.projectA.id, job.id, { cookie: viewer.cookie })
  assertError(viewerCancel, 403, 'ROLE_FORBIDDEN', '当前角色无权执行该操作')
  const viewerReconcile = await fx.reconcile(fx.projectA.id, job.id, { cookie: viewer.cookie })
  assertError(viewerReconcile, 403, 'ROLE_FORBIDDEN', '当前角色无权执行该操作')
  assert.deepEqual(jobsOf(await fx.listJobs(fx.projectB.id)), [])
  assertError(await fx.getJob(fx.projectB.id, job.id), 404, 'DEPTH_JOB_NOT_FOUND', '深度任务不存在或无权访问')
  assertError(
    await fx.reconcile(fx.projectB.id, job.id),
    404,
    'DEPTH_JOB_NOT_FOUND',
    '深度任务不存在或无权访问',
  )
  assertError(await fx.cancel(fx.projectB.id, job.id), 404, 'DEPTH_JOB_NOT_FOUND', '深度任务不存在或无权访问')
  assertError(
    await fx.downloadVideo(fx.projectB.id, job.id),
    404,
    'DEPTH_JOB_NOT_FOUND',
    '深度任务不存在或无权访问',
  )
  const requestsBefore = fx.harness.simulator.requests.length
  const stale = await fx.submit(fx.projectB.id, fx.canvasJob(canvas, { frameCount: 3 }))
  assertError(stale, 412, 'CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
})
