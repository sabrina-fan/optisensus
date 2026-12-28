import { checkRevisionImageGrants } from './edit-revision-http-authorization.mts'
import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import { revReq, type RevTarget } from './edit-revision-http-flow.mts'

type AnnotationAttachmentView = {
  id: string
  marker: string
  sequence: number
  isHistorical: boolean
  width: number
  height: number
}

type AnnotationView = {
  id: string
  body: string
  targetRevision: number
  historicalOnly: boolean
  conflictResolution: string | null
  attachments: AnnotationAttachmentView[]
}

type AnnotationInput = {
  editId: string
  frameJobId: string
  assetId: string
  assetVersionId: string
  finalOutputVersionId: string
}

function annotationsOf(body: unknown): AnnotationView[] {
  return (body as { workspace: { annotations: AnnotationView[] } }).workspace.annotations
}

function buildAnnotationAttachments(input: AnnotationInput): unknown[] {
  return [
    {
      id: 'att-fj',
      kind: 'frame_job',
      frameJobId: input.frameJobId,
      seconds: '0.04166',
      width: 1,
      height: 1,
    },
    {
      id: 'att-cap',
      kind: 'player_capture',
      assetId: input.assetId,
      versionId: input.assetVersionId,
      sourceVersionId: input.finalOutputVersionId,
      seconds: '1.25',
      width: 640,
      height: 360,
    },
  ]
}

function assertAnnotationBinding(body: unknown): AnnotationView {
  const ann = annotationsOf(body)[0]!
  assert.equal(ann.historicalOnly, true)
  assert.equal(ann.attachments[0]!.marker, '[cy-frame seq=1 seconds=0.042 version=video-hist-v1]')
  assert.equal(ann.attachments[0]!.width, 1280)
  assert.equal(ann.attachments[0]!.height, 720)
  assert.equal(ann.attachments[1]!.isHistorical, false)
  assert.equal(ann.attachments[1]!.width, 640)
  assert.equal(ann.attachments[1]!.height, 360)
  return ann
}

async function assertMissingDimsRejected(
  ctx: PermissionContext,
  target: RevTarget,
  input: AnnotationInput,
): Promise<void> {
  const missingDims = await revReq(ctx, target, input.editId, '/annotations', {
    method: 'POST',
    body: {
      body: '缺少尺寸的截帧',
      targetRevision: 1,
      targetFlowVersion: 3,
      attachments: [
        {
          id: 'att-nodims',
          kind: 'player_capture',
          assetId: input.assetId,
          versionId: input.assetVersionId,
          seconds: '2.0',
        },
      ],
    },
  })
  assert.equal(missingDims.status, 400, missingDims.text)
  assert.equal((missingDims.body as { code: string }).code, 'EDIT_REVISION_INVALID_INPUT')
}

function assertRemovedCleanly(body: Record<string, unknown>): void {
  const after = annotationsOf(body)[0]!
  assert.equal(after.attachments.length, 1)
  assert.equal(after.attachments[0]!.id, 'att-cap')
  assert.equal(after.attachments[0]!.sequence, 1)
  assert.ok(!after.body.includes('video-hist-v1') && !after.body.includes('seq=2'))
  assert.ok(after.body.includes(after.attachments[0]!.marker))
}

async function assertAnnotationMarkerLimit(
  ctx: PermissionContext,
  target: RevTarget,
  input: AnnotationInput,
) {
  const attachments = buildAnnotationAttachments(input).slice(0, 1)
  const submit = (body: string) =>
    revReq(ctx, target, input.editId, '/annotations', {
      method: 'POST',
      body: { body, targetRevision: 1, targetFlowVersion: 3, attachments },
    })
  const suffix = ' [cy-frame seq=1 seconds=0.042 version=video-hist-v1]'
  const text = '甲'.repeat(14_000 - suffix.length)
  const tooLong = await submit(text + '乙')
  assert.equal(tooLong.status, 400)
  assert.equal((tooLong.body as { code: string }).code, 'EDIT_REVISION_INVALID_INPUT')
  const exact = await submit(text)
  assert.equal(exact.status, 201)
  const reopened = await revReq(ctx, target, input.editId, '/revisions')
  assert.equal(reopened.status, 200)
  const entries = annotationsOf(reopened.body).filter((item) => item.body.startsWith(text))
  assert.equal(entries.length, 1)
  assert.equal(entries[0]!.body, text + suffix)
}

export async function runAnnotationAndRemoveChecks(
  ctx: PermissionContext,
  target: RevTarget,
  input: AnnotationInput,
): Promise<string> {
  const attachments = buildAnnotationAttachments(input)
  const annRes = await revReq(ctx, target, input.editId, '/annotations', {
    method: 'POST',
    body: { body: '请确认首帧位置与颜色', targetRevision: 1, targetFlowVersion: 3, attachments },
  })
  assert.equal(annRes.status, 201, annRes.text)
  const ann = assertAnnotationBinding(annRes.body)
  await assertMissingDimsRejected(ctx, target, input)
  const removedRes = await revReq(
    ctx,
    target,
    input.editId,
    `/annotations/${ann.id}/attachments/att-fj/remove`,
    { method: 'POST', body: {} },
  )
  assert.equal(removedRes.status, 200, removedRes.text)
  assertRemovedCleanly(removedRes.body as Record<string, unknown>)
  await assertAnnotationMarkerLimit(ctx, target, input)
  await checkRevisionImageGrants(ctx, target, input)
  return ann.id
}

async function assertSwitchedConflictResolution(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  attachments: unknown[],
): Promise<void> {
  const resolved = await revReq(ctx, target, editId, '/annotations', {
    method: 'POST',
    body: {
      body: '冲突已确认绑定到当前版本',
      targetRevision: 1,
      targetFlowVersion: 3,
      conflictResolution: 'switch_to_current',
      attachments,
    },
  })
  assert.equal(resolved.status, 201, resolved.text)
  const switched = annotationsOf(resolved.body).find((entry) =>
    entry.body.includes('冲突已确认绑定到当前版本'),
  )!
  assert.equal(switched.historicalOnly, true)
  assert.equal(switched.conflictResolution, 'switch_to_current')
  const afterRemove = await revReq(
    ctx,
    target,
    editId,
    `/annotations/${switched.id}/attachments/att-c1/remove`,
    { method: 'POST', body: {} },
  )
  assert.equal(afterRemove.status, 200, afterRemove.text)
  const switchedAfter = annotationsOf(afterRemove.body).find((entry) => entry.id === switched.id)!
  assert.equal(switchedAfter.attachments.length, 0)
  assert.equal(switchedAfter.historicalOnly, false)
  assert.ok(!switchedAfter.body.includes('[cy-frame'))
}

async function assertKeptHistoricalResolution(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  attachments: unknown[],
): Promise<void> {
  const keptRes = await revReq(ctx, target, editId, '/annotations', {
    method: 'POST',
    body: {
      body: '保留为历史修订定位批注',
      targetRevision: 1,
      targetFlowVersion: 3,
      conflictResolution: 'keep_historical',
      attachments,
    },
  })
  assert.equal(keptRes.status, 201, keptRes.text)
  const kept = annotationsOf(keptRes.body).find((entry) => entry.body.includes('保留为历史修订定位批注'))!
  assert.equal(kept.historicalOnly, true)
  const keptRemove = await revReq(ctx, target, editId, `/annotations/${kept.id}/attachments/att-k1/remove`, {
    method: 'POST',
    body: {},
  })
  assert.equal(keptRemove.status, 200, keptRemove.text)
  const keptAfter = annotationsOf(keptRemove.body).find((entry) => entry.id === kept.id)!
  assert.equal(keptAfter.historicalOnly, true)
}

export async function assertAnnotationConflict(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  frameJobId: string,
): Promise<void> {
  const attachments = [{ id: 'att-c1', kind: 'frame_job', frameJobId, seconds: '0.04166' }]
  const conflict = await revReq(ctx, target, editId, '/annotations', {
    method: 'POST',
    body: { body: '冲突测试批注', targetRevision: 1, targetFlowVersion: 3, attachments },
  })
  assert.equal(conflict.status, 409, conflict.text)
  assert.equal((conflict.body as { code: string }).code, 'EDIT_REVISION_VERSION_CONFLICT')
  await assertSwitchedConflictResolution(ctx, target, editId, attachments)
  const keptAttachments = [{ id: 'att-k1', kind: 'frame_job', frameJobId, seconds: '0.04166' }]
  await assertKeptHistoricalResolution(ctx, target, editId, keptAttachments)
}
