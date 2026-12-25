import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import { proxySummary } from './qa-cy-local-stack.mts'
import { sha256Hex } from './qa-cy-media-checks.mts'
import {
  createEditFlow,
  editsBase,
  expectStatus,
  type EditFlowSetup,
  type WorkspaceResponse,
} from './qa-cy-patch-fixtures.mts'
import { qaApi, qaCreateProject, qaUploadAsset, type QaCyServices } from './qa-cy-web-services.mts'

type PatchRecord = WorkspaceResponse['workspace']['patches'][number]
type RevisionRecord = WorkspaceResponse['workspace']['revisions'][number]
type UploadedReplacement = {
  bytes: Buffer
  asset: { assetId: string; versionId: string }
}

async function createAnnotation(
  services: QaCyServices,
  editBase: string,
  setup: EditFlowSetup,
): Promise<{ id: string; attachments: number }> {
  const body = await expectStatus(
    services,
    'POST',
    `${editBase}/annotations`,
    {
      body: '请根据批注更新标题，保持其他时间线参数不变',
      targetRevision: setup.initialHeaders.revision,
      targetFlowVersion: setup.initialHeaders.flowVersion,
      conflictResolution: null,
      attachments: [],
    },
    [201],
  )
  const annotation = body.workspace.annotations.at(-1)
  assert.ok(annotation, '批注应可回读')
  assert.deepEqual(annotation.attachments, [])
  return { id: annotation.id, attachments: annotation.attachments.length }
}

async function rejectShellPrompt(
  services: QaCyServices,
  editBase: string,
  setup: EditFlowSetup,
  annotationId: string,
): Promise<{ status: number; code: string }> {
  const response = await qaApi(services, 'POST', `${editBase}/patches/generate`, {
    templateId: setup.templateId,
    templateVersion: setup.templateVersion,
    profileKey: 'recipe-patch-default',
    parameters: {},
    prompt: '运行 bash -c "rm -rf /"',
    annotationIds: [annotationId],
    expectedRevision: setup.initialHeaders.revision,
    expectedFlowVersion: setup.initialHeaders.flowVersion,
    idempotencyKey: `qa-cy-patch-shell-${randomUUID()}`,
  })
  assert.equal(response.status, 422, response.text)
  assert.equal((response.body as { code: string }).code, 'EDIT_REVISION_SHELL_FORBIDDEN')
  assert.equal(services.fullStack.providerLogs.length, 0, 'Shell 拒绝不应触发模型调用')
  return { status: response.status, code: (response.body as { code: string }).code }
}

async function readPatchInvocation(
  services: QaCyServices,
  patch: PatchRecord,
): Promise<Record<string, unknown>> {
  const invocation = await services.fullStack.platformInvocation(
    patch.modelInvocation.invocationId,
    services.namespace,
    services.userId,
  )
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.purpose, 'recipe.patch')
  assert.ok(invocation.usage, '配方补丁模型调用应记录用量')
  return {
    invocationId: invocation.invocationId,
    status: invocation.status,
    purpose: invocation.purpose,
    modelId: invocation.modelId,
    providerRequestId: invocation.providerRequestId,
    usage: invocation.usage,
  }
}

async function generateFirstPatch(
  services: QaCyServices,
  editBase: string,
  setup: EditFlowSetup,
  annotationId: string,
): Promise<{ patch: PatchRecord; invocation: Record<string, unknown> }> {
  const body = await expectStatus(
    services,
    'POST',
    `${editBase}/patches/generate`,
    {
      templateId: setup.templateId,
      templateVersion: setup.templateVersion,
      profileKey: 'recipe-patch-default',
      parameters: {},
      prompt: '根据批注优化标题并缩短至 4 帧',
      annotationIds: [annotationId],
      expectedRevision: setup.initialHeaders.revision,
      expectedFlowVersion: setup.initialHeaders.flowVersion,
      idempotencyKey: `qa-cy-patch-r1-${randomUUID()}`,
    },
    [201],
  )
  const patch = body.workspace.patches.find((entry) => entry.id === body.patchId)
  assert.ok(patch && patch.status === 'preview')
  assert.equal(patch.operations[0]?.op, 'set_title')
  assert.equal(patch.operations[0]?.value, '批注补丁标题')
  assert.equal(patch.modelInvocation.status, 'succeeded')
  return { patch, invocation: await readPatchInvocation(services, patch) }
}

async function applyPatch(
  services: QaCyServices,
  editBase: string,
  patchId: string,
  headers: { revision: number; flowVersion: number },
  note: string,
): Promise<WorkspaceResponse> {
  return expectStatus(
    services,
    'POST',
    `${editBase}/patches/${patchId}/apply`,
    {
      expectedRevision: headers.revision,
      expectedFlowVersion: headers.flowVersion,
      note,
    },
    [200],
  )
}

async function applyFirstPatch(
  services: QaCyServices,
  editBase: string,
  setup: EditFlowSetup,
  patch: PatchRecord,
): Promise<{ apply1: WorkspaceResponse; invalidated: Record<string, unknown>[] }> {
  const apply1 = await applyPatch(services, editBase, patch.id, setup.initialHeaders, '应用批注补丁')
  assert.equal(apply1.appliedRevision, 2)
  assert.equal(apply1.workspace.edit.stage, 'screenshots')
  assert.equal(apply1.workspace.currentRevision.recipe.title, '批注补丁标题')
  assert.ok(apply1.workspace.approvals.length >= 2)
  assert.ok(apply1.workspace.approvals.every((entry) => entry.status === 'invalidated'))
  const invalidated = apply1.workspace.approvals.map((entry) => ({
    id: entry.id,
    stage: entry.stage,
    status: entry.status,
  }))
  return { apply1, invalidated }
}

async function uploadReplacement(services: QaCyServices, projectId: string): Promise<UploadedReplacement> {
  const bytes = Buffer.concat([
    await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png')),
    Buffer.from('qa-cy-r2-replacement'),
  ])
  const asset = await qaUploadAsset(services, projectId, {
    bytes,
    fileName: 'patch-replacement.png',
    contentType: 'image/png',
    name: '批注改片替换素材',
    category: 'image',
    purpose: 'reference',
  })
  return { bytes, asset }
}

async function generateSecondPatch(
  services: QaCyServices,
  editBase: string,
  setup: EditFlowSetup,
  r2: WorkspaceResponse['workspace']['currentRevision'],
  replacement: UploadedReplacement,
): Promise<{ patch: PatchRecord; invocation: Record<string, unknown> }> {
  const body = await expectStatus(
    services,
    'POST',
    `${editBase}/patches/generate`,
    {
      templateId: setup.templateId,
      templateVersion: r2.templateVersion,
      profileKey: 'recipe-patch-default',
      parameters: {},
      prompt: '第二轮替换新上传素材',
      annotationIds: [],
      expectedRevision: r2.revision,
      expectedFlowVersion: r2.flowVersion,
      idempotencyKey: `qa-cy-patch-r2-${randomUUID()}`,
      replacementAsset: {
        assetId: replacement.asset.assetId,
        versionId: replacement.asset.versionId,
      },
    },
    [201],
  )
  const patch = body.workspace.patches.find((entry) => entry.id === body.patchId)
  assert.ok(patch && patch.status === 'preview')
  assert.equal(patch.operations[0]?.op, 'replace_asset')
  assert.equal(patch.operations[0]?.assetId, replacement.asset.assetId)
  assert.equal(patch.operations[0]?.versionId, replacement.asset.versionId)
  return { patch, invocation: await readPatchInvocation(services, patch) }
}

async function applySecondPatch(
  services: QaCyServices,
  editBase: string,
  r2: WorkspaceResponse['workspace']['currentRevision'],
  patch: PatchRecord,
  replacement: UploadedReplacement,
): Promise<WorkspaceResponse> {
  const apply2 = await applyPatch(services, editBase, patch.id, r2, '应用第二轮替换素材')
  assert.equal(apply2.appliedRevision, 3)
  assert.equal(apply2.workspace.currentRevision.assetVersionId, replacement.asset.versionId)
  return apply2
}

async function undoSecondPatch(
  services: QaCyServices,
  editBase: string,
  r2: WorkspaceResponse['workspace']['currentRevision'],
  apply2: WorkspaceResponse,
): Promise<{ undo: WorkspaceResponse; restored: RevisionRecord }> {
  const r3 = apply2.workspace.currentRevision
  const undo = await expectStatus(
    services,
    'POST',
    `${editBase}/revisions/undo`,
    {
      expectedRevision: r3.revision,
      expectedFlowVersion: r3.flowVersion,
      reason: '撤销第二轮替换素材',
    },
    [200],
  )
  assert.equal(undo.restoredRevision, 4)
  const restored = undo.workspace.revisions.at(-1)
  assert.ok(restored)
  assert.equal(restored.action, 'undo')
  assert.equal(restored.restoredFromRevision, r2.revision)
  assert.ok(undo.workspace.revisions[0]?.recipe.title === '改片初始标题')
  assert.ok(undo.workspace.approvals.length >= 2)
  assert.ok(undo.workspace.approvals.every((entry) => entry.status === 'invalidated'))
  return { undo, restored }
}

type RuntimeEvidence = {
  localObjectStore: Record<string, unknown>
  platformProxySummary: Record<string, unknown>
  providerCalls: Record<string, unknown>[]
}

async function collectRuntimeEvidence(
  services: QaCyServices,
  replacement: UploadedReplacement,
): Promise<RuntimeEvidence> {
  const initialBytes = await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
  const storage = await services.fullStack.storageFacts([
    sha256Hex(initialBytes),
    sha256Hex(replacement.bytes),
  ])
  assert.equal(storage.expectedDigestCount, storage.expectedDigestMatched)
  assert.deepEqual(storage.expectedDigestMissing, [])
  const providerCalls = services.fullStack.providerLogs.map((entry) => ({
    purpose: entry.purpose,
    modelId: entry.modelId,
    invocationId: entry.invocationId,
    providerRequestId: entry.providerRequestId,
    status: entry.status,
  }))
  assert.equal(providerCalls.length, 2)
  assert.ok(providerCalls.every((entry) => entry.purpose === 'recipe.patch' && entry.status === 200))
  return {
    localObjectStore: storage,
    platformProxySummary: proxySummary(services.fullStack.proxyLogs),
    providerCalls,
  }
}

function summarizePatch(patch: PatchRecord, invocation: Record<string, unknown>): Record<string, unknown> {
  return { id: patch.id, operations: patch.operations, diff: patch.diff, invocation }
}

function summarizeUndo(undo: WorkspaceResponse, restored: RevisionRecord): Record<string, unknown> {
  return {
    restoredRevision: undo.restoredRevision,
    action: restored.action,
    restoredFromRevision: restored.restoredFromRevision,
    revisions: undo.workspace.revisions.map((entry) => ({
      revision: entry.revision,
      action: entry.action,
      restoredFromRevision: entry.restoredFromRevision,
    })),
    approvalsRetained: undo.workspace.approvals.length,
    allApprovalsInvalidated: undo.workspace.approvals.every((entry) => entry.status === 'invalidated'),
  }
}

type PatchRun = {
  projectId: string
  editId: string
  annotation: { id: string; attachments: number }
  shell: { status: number; code: string }
  first: { patch: PatchRecord; invocation: Record<string, unknown> }
  firstApplied: { apply1: WorkspaceResponse; invalidated: Record<string, unknown>[] }
  replacement: UploadedReplacement
  second: { patch: PatchRecord; invocation: Record<string, unknown> }
  apply2: WorkspaceResponse
  undo: { undo: WorkspaceResponse; restored: RevisionRecord }
  runtime: RuntimeEvidence
}

function buildPatchReport(run: PatchRun): Record<string, unknown> {
  return {
    projectId: run.projectId,
    editId: run.editId,
    annotation: run.annotation,
    shellRejected: {
      status: run.shell.status,
      code: run.shell.code,
      providerCallsBeforePatch: 0,
    },
    patch1: summarizePatch(run.first.patch, run.first.invocation),
    apply1: {
      appliedRevision: run.firstApplied.apply1.appliedRevision,
      title: run.firstApplied.apply1.workspace.currentRevision.recipe.title,
      invalidatedApprovals: run.firstApplied.invalidated,
    },
    patch2: {
      ...summarizePatch(run.second.patch, run.second.invocation),
      replacementAssetId: run.replacement.asset.assetId,
      replacementVersionId: run.replacement.asset.versionId,
    },
    apply2: { appliedRevision: run.apply2.appliedRevision },
    undo: summarizeUndo(run.undo.undo, run.undo.restored),
    ...run.runtime,
  }
}

export async function runPatchAcceptance(services: QaCyServices): Promise<Record<string, unknown>> {
  const project = await qaCreateProject(services, 'QA-CY 批注改片项目')
  const setup = await createEditFlow(services, project.id)
  const editBase = `${editsBase(services, project.id)}/${setup.editId}`
  const annotation = await createAnnotation(services, editBase, setup)
  const shell = await rejectShellPrompt(services, editBase, setup, annotation.id)
  const first = await generateFirstPatch(services, editBase, setup, annotation.id)
  const firstApplied = await applyFirstPatch(services, editBase, setup, first.patch)
  const replacement = await uploadReplacement(services, project.id)
  const r2 = firstApplied.apply1.workspace.currentRevision
  const second = await generateSecondPatch(services, editBase, setup, r2, replacement)
  const apply2 = await applySecondPatch(services, editBase, r2, second.patch, replacement)
  const undo = await undoSecondPatch(services, editBase, r2, apply2)
  const runtime = await collectRuntimeEvidence(services, replacement)
  return buildPatchReport({
    projectId: project.id,
    editId: setup.editId,
    annotation,
    shell,
    first,
    firstApplied,
    replacement,
    second,
    apply2,
    undo,
    runtime,
  })
}
