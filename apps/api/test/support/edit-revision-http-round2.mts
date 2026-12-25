import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import { uploadAnimationImage } from './animation-http-flow.mts'
import { revReq, type RevTarget } from './edit-revision-http-flow.mts'

type Round2Input = {
  editId: string
  templateId: string
  r2TemplateVersion: number
  initialAssetVersionId: string
  r1FinalRenderId: string
}

type Round2ApplyBody = {
  appliedRevision: number
  workspace: {
    revisions: { revision: number }[]
    currentRevision: { flowVersion: number; assetVersionId: string }
  }
}

async function generateRound2Patch(
  ctx: PermissionContext,
  target: RevTarget,
  input: Round2Input,
): Promise<{ patchId: string; replacementVersionId: string }> {
  const replacementAsset = await uploadAnimationImage(ctx, target)
  const gen2Res = await revReq(ctx, target, input.editId, '/patches/generate', {
    method: 'POST',
    body: {
      templateId: input.templateId,
      templateVersion: input.r2TemplateVersion,
      profileKey: 'recipe-patch-default',
      parameters: {},
      prompt: '第二轮替换新上传素材',
      annotationIds: [],
      expectedRevision: 2,
      expectedFlowVersion: 4,
      idempotencyKey: 'idem-patch-r2-replace',
      replacementAsset: { assetId: replacementAsset.asset.id, versionId: replacementAsset.version.versionId },
    },
  })
  assert.equal(gen2Res.status, 201, gen2Res.text)
  return {
    patchId: (gen2Res.body as { patchId: string }).patchId,
    replacementVersionId: replacementAsset.version.versionId,
  }
}

async function applyPatchTwice(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  patchId: string,
): Promise<Round2ApplyBody> {
  const applyBody = { expectedRevision: 2, expectedFlowVersion: 4, note: '应用第二轮替换素材' }
  const applyResponses = await Promise.all([
    revReq(ctx, target, editId, `/patches/${patchId}/apply`, { method: 'POST', body: applyBody }),
    revReq(ctx, target, editId, `/patches/${patchId}/apply`, { method: 'POST', body: applyBody }),
  ])
  const detail = applyResponses.map((res) => `${res.status}:${res.text}`).join('\n')
  const applied = applyResponses.filter((res) => res.status === 200)
  const rejected = applyResponses.filter((res) => res.status !== 200)
  assert.equal(applied.length, 1, detail)
  assert.equal(rejected.length, 1, detail)
  assert.equal(rejected[0]!.status, 409, rejected[0]!.text)
  const rejectedCode = (rejected[0]!.body as { code: string }).code
  assert.ok(
    rejectedCode === 'EDIT_REVISION_STALE' || rejectedCode === 'EDIT_REVISION_PATCH_STATE_INVALID',
    `并发应用应返回过期或状态冲突，实际 ${rejectedCode}`,
  )
  const body = applied[0]!.body as Round2ApplyBody
  assert.equal(body.appliedRevision, 3)
  assert.equal(body.workspace.revisions.length, 3)
  return body
}

async function assertUndoResult(
  ctx: PermissionContext,
  target: RevTarget,
  input: { editId: string; r3FlowVersion: number; initialAssetVersionId: string; r1FinalRenderId: string },
): Promise<{ revision: number; flowVersion: number }> {
  const undoRes = await revReq(ctx, target, input.editId, '/revisions/undo', {
    method: 'POST',
    body: { expectedRevision: 3, expectedFlowVersion: input.r3FlowVersion, reason: '回退第二轮素材替换' },
  })
  assert.equal(undoRes.status, 200, undoRes.text)
  const finalWs = undoRes.body as {
    restoredRevision: number
    workspace: {
      currentRevision: { revision: number; flowVersion: number }
      revisions: {
        action: string
        restoredFromRevision: number | null
        assetVersionId: string
        renders: { renderId: string }[]
      }[]
      approvals: unknown[]
    }
  }
  assert.equal(finalWs.restoredRevision, 4)
  assert.equal(finalWs.workspace.revisions.length, 4)
  assert.equal(finalWs.workspace.revisions[3]!.action, 'undo')
  assert.equal(finalWs.workspace.revisions[3]!.restoredFromRevision, 2)
  assert.equal(finalWs.workspace.revisions[3]!.assetVersionId, input.initialAssetVersionId)
  assert.ok(finalWs.workspace.revisions[0]!.renders.some((r) => r.renderId === input.r1FinalRenderId))
  assert.ok(finalWs.workspace.approvals.length >= 2)
  return {
    revision: finalWs.workspace.currentRevision.revision,
    flowVersion: finalWs.workspace.currentRevision.flowVersion,
  }
}

export async function runRound2ReplaceAndUndoChecks(
  ctx: PermissionContext,
  target: RevTarget,
  input: Round2Input,
): Promise<void> {
  const { patchId, replacementVersionId } = await generateRound2Patch(ctx, target, input)
  const r3Body = await applyPatchTwice(ctx, target, input.editId, patchId)
  assert.equal(r3Body.workspace.currentRevision.assetVersionId, replacementVersionId)
  const undone = await assertUndoResult(ctx, target, {
    editId: input.editId,
    r3FlowVersion: r3Body.workspace.currentRevision.flowVersion,
    initialAssetVersionId: input.initialAssetVersionId,
    r1FinalRenderId: input.r1FinalRenderId,
  })
  assert.equal(undone.revision, 4)
}
