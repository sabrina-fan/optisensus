import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { permissionChangedPassword } from './support/permissions-http-flow.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { animationContextOf, uploadAnimationImage } from './support/animation-http-flow.mts'
import { approveStage, createEditFixture, createLayoutFlow } from './support/edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { revReq, seedPatchProfiles } from './support/edit-revision-http-flow.mts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'

async function setup(env: ApiHttpTestEnvironment) {
  const ctx = animationContextOf(env)
  const { target, template, snapshot, proposalId } = await createEditFixture(ctx, 'cyrevqa')
  const sim = env.modelsSimulator!
  seedPatchProfiles(sim, target.group.namespace)
  const { editId } = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const post = (path: string, body: unknown) => revReq(ctx, target, editId, path, { method: 'POST', body })
  const base = {
    templateId: template.templateId,
    templateVersion: template.version,
    profileKey: 'recipe-patch-default',
    parameters: {},
    prompt: '调整标题',
    annotationIds: [],
    expectedRevision: 1,
    expectedFlowVersion: 1,
    idempotencyKey: 'cyrev-first',
  }
  const generate = '/patches/generate'
  sim.loseNextResponseAfterCommit()
  const first = await post(generate, base)
  assert.equal(first.status, 201, first.text)
  const original = sim.invocation(target.group.namespace, sim.operations[0]!.invocationId)
  assert.ok(original)
  const login = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: target.group.account.email, password: permissionChangedPassword },
  })
  assert.equal(login.status, 200)
  const { cookie } = ctx.client.sessionFrom(login)
  assert.notEqual(cookie, target.group.account.cookie)
  const retry = (body: unknown) => revReq(ctx, target, editId, generate, { method: 'POST', cookie, body })
  return { ctx, target, editId, sim, original, first, base, retry, generate, post, snapshot }
}
type Scenario = Awaited<ReturnType<typeof setup>>

async function checkReplacement(
  t: TestContext,
  { ctx, target, editId, sim, original, base, post, generate }: Scenario,
) {
  await t.test('拒绝模型将指定图替换成另一张已授权图', async () => {
    const selected = await uploadAnimationImage(ctx, target)
    const other = await uploadAnimationImage(ctx, target)
    assert.notEqual(selected.version.versionId, other.version.versionId)
    const structured = {
      summary: '换图',
      operations: [{ op: 'replace_asset', assetId: other.asset.id, versionId: other.version.versionId }],
    }
    sim.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'cyrev-test',
      replayed: false,
      invocation: {
        ...invocationView(original),
        invocationId: 'cyrev-other',
        output: { text: JSON.stringify(structured), structured },
      },
    })
    const res = await post(generate, {
      ...base,
      idempotencyKey: 'cyrev-other',
      replacementAsset: { assetId: selected.asset.id, versionId: selected.version.versionId },
    })
    assert.equal(res.status, 422)
    assert.equal((res.body as { code: string }).code, 'EDIT_REVISION_PATCH_INVALID')
    const read = await revReq(ctx, target, editId, '/revisions')
    assert.equal((read.body as { workspace: { patches: unknown[] } }).workspace.patches.length, 1)
  })
}

async function checkReplay(t: TestContext, { sim, original, first, base, retry, post, generate }: Scenario) {
  await t.test('丢回执后新会话同键只读原单，改参冲突', async () => {
    const replay = await retry(base)
    assert.equal(replay.status, 200)
    assert.equal((replay.body as { patchId: string }).patchId, (first.body as { patchId: string }).patchId)
    assert.equal((await retry({ ...base, prompt: '另一要求' })).status, 409)
    assert.equal(
      sim.requests.filter((r) => r.method === 'GET' && r.path.endsWith('/invocations/lookup')).length,
      1,
    )
    assert.equal(sim.operations.filter((op) => op.kind === 'submit').length, 1)
    const { modelInvocation } = (
      replay.body as {
        workspace: {
          patches: { modelInvocation: { usage: unknown; configVersion: number; invocationId: string } }[]
        }
      }
    ).workspace.patches[0]!
    assert.equal(modelInvocation.invocationId, original.id)
    assert.equal(modelInvocation.configVersion, original.configVersion)
    assert.ok(modelInvocation.usage)
    assert.deepEqual(modelInvocation.usage, original.usage)
  })
  await t.test('两会话同时生成同键只产生一个预览', async () => {
    const body = { ...base, idempotencyKey: 'cyrev-race' }
    const results = await Promise.all([post(generate, body), retry(body)])
    assert.deepEqual(
      results.map((r) => r.status).sort((a, b) => a - b),
      [200, 201],
    )
    assert.equal(new Set(results.map((r) => (r.body as { patchId: string }).patchId)).size, 1)
    assert.equal(sim.operations.filter((op) => op.kind === 'submit').length, 2)
  })
}

async function checkAuthorization(t: TestContext, { sim, target, original, base, retry }: Scenario) {
  await t.test('发布新配置并撤权后原单仍可回读，新单拒绝', async () => {
    const ns = target.group.namespace
    const version = sim.publish(ns, base.profileKey, { modelId: 'vendor-recipe-patch-v2' })
    assert.notEqual(version, original.configVersion)
    sim.setAuthorization(ns, base.profileKey, 'revoked', null)
    try {
      const replay = await retry(base)
      assert.equal(replay.status, 200)
      const patches = (
        replay.body as {
          workspace: {
            patches: { modelInvocation: { invocationId: string; configVersion: number; usageId: string } }[]
          }
        }
      ).workspace.patches
      const prior = patches.find((p) => p.modelInvocation.invocationId === original.id)
      assert.equal(prior?.modelInvocation.configVersion, original.configVersion)
      const blocked = await retry({ ...base, idempotencyKey: 'cyrev-revoked' })
      assert.equal(blocked.status, 403)
      assert.equal((blocked.body as { code: string }).code, 'MODEL_AUTHORIZATION_REVOKED')
      assert.equal(sim.operations.filter((op) => op.kind === 'submit').length, 2)
      assert.equal(prior.modelInvocation.usageId, original.usageId)
    } finally {
      sim.setAuthorization(ns, base.profileKey, 'active', null)
    }
  })
}

async function checkLateResults(
  t: TestContext,
  { ctx, target, editId, sim, original, base, retry }: Scenario,
) {
  for (const status of ['cancelled', 'succeeded', 'unknown']) {
    await t.test('迟到回执不发布预览 ' + status, async () => {
      const key = 'cyrev-late-' + status
      sim.overrideNext(202, {
        contractVersion: SIM005_VERSION,
        traceId: 'cyrev-late',
        replayed: false,
        invocation: {
          ...invocationView(original),
          invocationId: key,
          status,
          cancelRequested: status !== 'unknown',
        },
      })
      const result = await retry({ ...base, idempotencyKey: key })
      assert.equal(result.status, status === 'unknown' ? 504 : 502)
      assert.equal(
        (result.body as { code: string }).code,
        status === 'unknown' ? 'EDIT_REVISION_MODEL_PENDING' : 'EDIT_REVISION_MODEL_FAILED',
      )
      const read = await revReq(ctx, target, editId, '/revisions')
      assert.equal((read.body as { workspace: { patches: unknown[] } }).workspace.patches.length, 2)
    })
  }
}

async function checkUndo(t: TestContext, { ctx, target, editId, post, first, snapshot }: Scenario) {
  const { patchId } = first.body as { patchId: string }
  const applied = await post('/patches/' + patchId + '/apply', {
    expectedRevision: 1,
    expectedFlowVersion: 1,
  })
  assert.equal(applied.status, 200, applied.text)
  const approved = await approveStage(ctx, target, editId, {
    stage: 'screenshots',
    version: 2,
    slot: 'B',
  })
  assert.equal(approved.status, 200, approved.text)
  const undo = (expectedFlowVersion: number) =>
    post('/revisions/undo', { expectedRevision: 2, expectedFlowVersion, reason: '恢复初版' })
  await t.test('审批推进后旧流程版本不能撤销', async () => {
    const stale = await undo(2)
    assert.equal(stale.status, 409)
    assert.equal((stale.body as { code: string }).code, 'EDIT_REVISION_STALE')
  })
  await t.test('按当前审批版本撤销，恢复初版并使旧审批失效', async () => {
    const restored = await undo(3)
    assert.equal(restored.status, 200, restored.text)
    const { workspace } = restored.body as {
      workspace: {
        currentRevision: { revision: number; animationSnapshotId: string }
        approvals: { status: string }[]
      }
    }
    assert.equal(workspace.currentRevision.revision, 3)
    assert.equal(workspace.currentRevision.animationSnapshotId, snapshot.snapshotId)
    assert.deepEqual(
      workspace.approvals.map((a) => a.status),
      ['invalidated'],
    )
  })
}
test('CY-007 续改恢复与素材约束', { timeout: 150000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'cyrevqa',
    label: 'CY-007 QA',
    media: true,
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const scenario = await setup(env)
    await checkReplacement(t, scenario)
    await checkReplay(t, scenario)
    await checkAuthorization(t, scenario)
    await checkLateResults(t, scenario)
    await checkUndo(t, scenario)
  } finally {
    await env.stop()
  }
})
