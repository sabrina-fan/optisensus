import { expect } from '@playwright/test'
import { hypitBuild, popost, remake, remakePlan } from '../lib/business-api/ic.ts'
import { test, denied, now, projectPath } from './business-ic-studio-http.mts'

const ids = ['w 1', 'p 2'] as const
const context = { workspaceId: 'w 1', projectId: 'p 2', canvasId: 'canvas', version: 7, checked: undefined }
const digest = 'a'.repeat(64)

test('按修订号取消构建，接收待取消回执，旧修订冲突不自动重发', async ({ api }) => {
  const run = {
    draftId: 'draft1',
    canvasVersion: 7,
    snapshotSha256: digest,
    canSubmit: false,
    blockedCode: null,
    expiresAt: '2099-01-01T00:00:00Z',
    target: 'video',
    width: 1280,
    height: 720,
    frameRate: 30,
    frameCount: 90,
    durationSeconds: 3,
    state: 'running' as const,
    revision: 4,
    attempt: 1,
    createdAt: now,
    code: null,
    output: null,
  }
  const receipt = {
    ...run,
    runId: 'draft1',
    canvasId: 'canvas',
    updatedAt: now,
    state: 'cancel_requested',
    revision: 5,
  }
  api.respond(
    Response.json({ status: 'ok', run: receipt }, { status: 202 }),
    Response.json({ code: 'HYPIT_STALE' }, { status: 409 }),
  )
  const cancel = () =>
    hypitBuild.cancel(hypitBuild.hypitBase(context), context, run, new AbortController().signal)
  expect(await cancel()).toMatchObject({
    draftId: 'draft1',
    revision: 5,
    state: 'cancel_requested',
    output: null,
  })
  await expect(cancel()).rejects.toThrow(/状态已变化/u)
  expect(api.calls.map(({ method, url, body }) => [method, url, body])).toEqual(
    Array(2).fill(['POST', projectPath + '/hypit/builds/draft1/cancel', { revision: 4 }]),
  )
})

test('重试渲染沿用原渲染号并返回新的尝试次数，拒绝后不追加任务', async ({ api }) => {
  const previous = {
    renderId: 'r/1',
    popostId: 'scene#2',
    version: 2,
    requestKey: 'original',
    kind: 'render' as const,
    engine: 'self' as const,
    status: 'failed' as const,
    attempt: 1,
    snapshotDigest: digest,
    planDigest: digest,
    outputVersionId: null,
    outputSha256: null,
    outputBytes: null,
    fileName: null,
    contentType: null,
    manifest: {},
    errorCode: 'FAILED',
    errorMessage: '失败',
    createdAt: now,
    updatedAt: now,
  }
  const render = { ...previous, attempt: 2, status: 'pending', errorCode: null, errorMessage: null }
  api.respond(Response.json({ status: 'ok', render }), Response.json(denied, { status: 403 }))
  const retry = () => popost.retryPopostRender(popost.popostBasePath(...ids), 'scene#2', previous)
  expect(await retry()).toEqual(render)
  await expect(retry()).rejects.toMatchObject({ status: 403, code: 'ACCESS_DENIED' })
  const url = projectPath + '/popost/projects/scene%232/renders/r%2F1/retry'
  expect(api.requests).toEqual(Array(2).fill(['POST', url, {}]))
})

const conflict = { code: 'REMAKE_CONFLICT', message: '任务状态已更新' }
const rejection = { ok: false, error: { status: 409, ...conflict } }
test('核对未决取帧保留任务与请求键，冲突后不重新取帧', async ({ api }) => {
  const frame = {
    id: 'f#1',
    referenceId: 'ref/1',
    requestKey: 'capture',
    taskId: 'task1',
    intentKey: 'intent1',
    taskStatus: 'pending',
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    requestedSeconds: '1.5',
    pointSeconds: null,
    durationSeconds: null,
    selection: null,
    executionId: null,
    usageId: null,
    verifiedAt: null,
    error: null,
    basis: null,
  }
  api.respond(
    Response.json({ status: 'ok', frame }, { status: 202 }),
    Response.json(conflict, { status: 409 }),
  )
  const reconcile = () => remake.reconcileFrame(...ids, 'ref/1', 'f#1')
  expect(await reconcile()).toMatchObject({ ok: true, status: 202, value: frame })
  expect(await reconcile()).toEqual(rejection)
  const url = projectPath + '/remake-references/ref%2F1/frames/f%231/reconcile'
  expect(api.requests).toEqual(Array(2).fill(['POST', url, '']))
})

const planPath = projectPath + '/remake-plans/plan%2F3'
for (const [title, action, status, submit] of [
  ['查询未决分析', 'reconcile', 'analyzing', remakePlan.reconcileRemakeAnalysis],
  ['取消分析', 'cancel', 'cancelled', remakePlan.cancelRemakeAnalysis],
] as const) {
  test(title + ' 返回原计划版本与分析状态，冲突不重发', async ({ api }) => {
    const plan = {
      planId: 'plan/3',
      referenceId: 'ref',
      latestVersion: 4,
      analysisGeneration: 2,
      analysisStatus: status,
      activeAnalysisId: status === 'cancelled' ? null : 'analysis2',
    }
    const version = { version: 4, name: '镜头', snapshotDigest: digest, createdAt: now }
    api.respond(
      Response.json({ status: 'ok', plan, version, versions: [version], runs: [] }),
      Response.json(conflict, { status: 409 }),
    )
    expect(await submit(...ids, 'plan/3')).toMatchObject({
      ok: true,
      status: 200,
      value: { plan, version, runs: [] },
    })
    expect(await submit(...ids, 'plan/3')).toEqual(rejection)
    expect(api.requests).toEqual(Array(2).fill(['POST', planPath + '/analysis/' + action, {}]))
  })
}

for (const [title, action, status, submit] of [
  ['取消复刻任务', 'cancel', 'cancelled', remakePlan.cancelRemakeRun],
  ['恢复未决复刻任务', 'recover', 'queued', remakePlan.recoverRemakeRun],
] as const) {
  test(title + ' 返回原任务状态，冲突不创建新任务', async ({ api }) => {
    const run = {
      runId: 'run#2',
      planId: 'plan/3',
      version: 4,
      requestKey: 'original',
      kind: 'preview',
      engine: 'self',
      status,
      attempt: 1,
    }
    api.respond(Response.json({ status: 'ok', run }), Response.json(conflict, { status: 409 }))
    expect(await submit(...ids, 'plan/3', 'run#2')).toEqual({ ok: true, status: 200, value: run })
    expect(await submit(...ids, 'plan/3', 'run#2')).toEqual(rejection)
    expect(api.requests).toEqual(Array(2).fill(['POST', planPath + '/runs/run%232/' + action, {}]))
  })
}
