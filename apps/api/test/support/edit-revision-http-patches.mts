import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import { assertAnnotationConflict } from './edit-revision-http-annotations.mts'
import { revReq, type RevTarget } from './edit-revision-http-flow.mts'

async function assertShellRejections(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  baseBody: Record<string, unknown>,
  annotationId: string,
): Promise<void> {
  const cases = [
    {
      profileKey: 'recipe-patch-default',
      prompt: '运行 bash -c "rm -rf /"',
      annotationIds: [annotationId],
      idempotencyKey: 'idem-shell-prompt',
    },
    {
      profileKey: 'recipe-patch-shell',
      prompt: '请优化标题',
      annotationIds: [],
      idempotencyKey: 'idem-recipe-patch-shell',
    },
    {
      profileKey: 'recipe-patch-bad-op',
      prompt: '请优化标题',
      annotationIds: [],
      idempotencyKey: 'idem-recipe-patch-bad-op',
    },
  ]
  for (const item of cases) {
    const res = await revReq(ctx, target, editId, '/patches/generate', {
      method: 'POST',
      body: { ...baseBody, ...item },
    })
    assert.equal(res.status, 422, res.text)
    assert.equal((res.body as { code: string }).code, 'EDIT_REVISION_SHELL_FORBIDDEN')
  }
}

type RejectInput = {
  editId: string
  templateId: string
  templateVersion: number
  revision: number
  flowVersion: number
  expectedRevisions: number
}

async function generateRejectPreview(
  ctx: PermissionContext,
  target: RevTarget,
  input: RejectInput,
): Promise<string> {
  const genRes = await revReq(ctx, target, input.editId, '/patches/generate', {
    method: 'POST',
    body: {
      templateId: input.templateId,
      templateVersion: input.templateVersion,
      profileKey: 'recipe-patch-default',
      parameters: {},
      prompt: '生成待驳回预览',
      annotationIds: [],
      expectedRevision: input.revision,
      expectedFlowVersion: input.flowVersion,
      idempotencyKey: 'idem-patch-reject',
    },
  })
  assert.equal(genRes.status, 201, genRes.text)
  return (genRes.body as { patchId: string }).patchId
}

async function assertRejectedPatchState(
  ctx: PermissionContext,
  target: RevTarget,
  input: RejectInput,
  patchId: string,
): Promise<void> {
  const emptyReason = await revReq(ctx, target, input.editId, `/patches/${patchId}/reject`, {
    method: 'POST',
    body: { reason: '   ' },
  })
  assert.equal(emptyReason.status, 422, emptyReason.text)
  assert.equal((emptyReason.body as { code: string }).code, 'EDIT_REVISION_REASON_REQUIRED')
  const rejectedRes = await revReq(ctx, target, input.editId, `/patches/${patchId}/reject`, {
    method: 'POST',
    body: { reason: '预览不符合要求' },
  })
  assert.equal(rejectedRes.status, 200, rejectedRes.text)
  const workspace = (
    rejectedRes.body as {
      workspace: {
        patches: { id: string; status: string; decisionReason: string | null }[]
        revisions: unknown[]
      }
    }
  ).workspace
  const rejectedPatch = workspace.patches.find((entry) => entry.id === patchId)!
  assert.equal(rejectedPatch.status, 'rejected')
  assert.equal(rejectedPatch.decisionReason, '预览不符合要求')
  assert.equal(workspace.revisions.length, input.expectedRevisions)
  const applyRejected = await revReq(ctx, target, input.editId, `/patches/${patchId}/apply`, {
    method: 'POST',
    body: { expectedRevision: input.revision, expectedFlowVersion: input.flowVersion },
  })
  assert.equal(applyRejected.status, 409, applyRejected.text)
  assert.equal((applyRejected.body as { code: string }).code, 'EDIT_REVISION_PATCH_STATE_INVALID')
  const rejectAgain = await revReq(ctx, target, input.editId, `/patches/${patchId}/reject`, {
    method: 'POST',
    body: { reason: '二次驳回' },
  })
  assert.equal(rejectAgain.status, 409, rejectAgain.text)
  assert.equal((rejectAgain.body as { code: string }).code, 'EDIT_REVISION_PATCH_STATE_INVALID')
}

async function runRejectPatchChecks(
  ctx: PermissionContext,
  target: RevTarget,
  input: RejectInput,
): Promise<void> {
  const patchId = await generateRejectPreview(ctx, target, input)
  await assertRejectedPatchState(ctx, target, input, patchId)
}

async function assertReplayIdentity(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  valid: Record<string, unknown>,
): Promise<void> {
  const changes = [
    { templateId: 'tpl-other' },
    { annotationIds: [] },
    { profileKey: 'recipe-patch-other' },
    { parameters: { temperature: 0.25 } },
    { expectedRevision: 2 },
    { expectedFlowVersion: 4 },
    { replacementAsset: { assetId: 'asset-other', versionId: 'ver-other' } },
  ]
  for (const change of changes) {
    const mismatch = await revReq(ctx, target, editId, '/patches/generate', {
      method: 'POST',
      body: { ...valid, ...change },
    })
    assert.equal(mismatch.status, 409, '批注改片重放不得更换 ' + Object.keys(change)[0])
    assert.equal((mismatch.body as { code: string }).code, 'EDIT_REVISION_PATCH_CONFLICT')
  }
  const absent = await revReq(ctx, target, editId, '/patches/generate', {
    method: 'POST',
    body: { ...valid, idempotencyKey: 'missing-annotation', annotationIds: ['ean-absent'] },
  })
  assert.equal(absent.status, 404)
  assert.equal((absent.body as { code: string }).code, 'EDIT_REVISION_ANNOTATION_NOT_FOUND')
}

export async function runShellAndPatchIdempotencyChecks(
  ctx: PermissionContext,
  target: RevTarget,
  input: {
    editId: string
    templateId: string
    templateVersion: number
    annotationId: string
    modelSubmits: () => number
  },
): Promise<string> {
  const baseBody = {
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    parameters: {},
    expectedRevision: 1,
    expectedFlowVersion: 3,
  }
  await assertShellRejections(ctx, target, input.editId, baseBody, input.annotationId)
  await runRejectPatchChecks(ctx, target, {
    editId: input.editId,
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    revision: 1,
    flowVersion: 3,
    expectedRevisions: 1,
  })
  const validBody = {
    ...baseBody,
    profileKey: 'recipe-patch-default',
    prompt: '根据批注优化标题并缩短至 4 帧',
    annotationIds: [input.annotationId],
    idempotencyKey: 'idem-patch-r1',
  }
  const genRes = await revReq(ctx, target, input.editId, '/patches/generate', {
    method: 'POST',
    body: validBody,
  })
  assert.equal(genRes.status, 201, genRes.text)
  const genBody = genRes.body as {
    patchId: string
    workspace: { patches: { id: string; status: string }[]; edit: { stage: string } }
  }
  assert.equal(genBody.workspace.edit.stage, 'final')
  assert.equal(genBody.workspace.patches.find((p) => p.id === genBody.patchId)!.status, 'preview')
  const submitted = input.modelSubmits()
  const replayRes = await revReq(ctx, target, input.editId, '/patches/generate', {
    method: 'POST',
    body: validBody,
  })
  assert.equal(replayRes.status, 200, replayRes.text)
  assert.equal((replayRes.body as { replayed: boolean }).replayed, true)
  const conflictRes = await revReq(ctx, target, input.editId, '/patches/generate', {
    method: 'POST',
    body: { ...validBody, prompt: '不同的修改要求' },
  })
  assert.equal(conflictRes.status, 409, conflictRes.text)
  await assertReplayIdentity(ctx, target, input.editId, validBody)
  assert.equal(input.modelSubmits(), submitted)
  return genBody.patchId
}

export async function runApplyAndConflictChecks(
  ctx: PermissionContext,
  target: RevTarget,
  input: { editId: string; templateId: string; patch1Id: string; frameJobId: string },
): Promise<number> {
  const applyRes = await revReq(ctx, target, input.editId, `/patches/${input.patch1Id}/apply`, {
    method: 'POST',
    body: { expectedRevision: 1, expectedFlowVersion: 3, note: '审核通过应用二版' },
  })
  assert.equal(applyRes.status, 200, applyRes.text)
  const r2Body = applyRes.body as {
    appliedRevision: number
    workspace: {
      edit: { stage: string; version: number }
      currentRevision: { templateVersion: number; recipe: { title: string; timeline: { frames: number } } }
      approvals: { status: string }[]
    }
  }
  assert.equal(r2Body.appliedRevision, 2)
  assert.equal(r2Body.workspace.edit.stage, 'screenshots')
  assert.equal(r2Body.workspace.edit.version, 4)
  assert.equal(r2Body.workspace.currentRevision.recipe.title, '批注修订二版')
  assert.equal(r2Body.workspace.currentRevision.recipe.timeline.frames, 4)
  assert.ok(r2Body.workspace.approvals.every((a) => a.status === 'invalidated'))
  const staleRes = await revReq(ctx, target, input.editId, '/patches/generate', {
    method: 'POST',
    body: {
      templateId: input.templateId,
      templateVersion: 1,
      profileKey: 'recipe-patch-default',
      parameters: {},
      prompt: '过期 R1',
      annotationIds: [],
      expectedRevision: 1,
      expectedFlowVersion: 3,
      idempotencyKey: 'idem-stale-r1',
    },
  })
  assert.equal(staleRes.status, 409, staleRes.text)
  assert.equal((staleRes.body as { code: string }).code, 'EDIT_REVISION_STALE')
  await assertAnnotationConflict(ctx, target, input.editId, input.frameJobId)
  return r2Body.workspace.currentRevision.templateVersion
}
