import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import { qaApi, qaUploadAsset, type QaCyServices } from './qa-cy-web-services.mts'

export type WorkspaceResponse = {
  status?: string
  replayed?: boolean
  patchId?: string
  appliedRevision?: number
  restoredRevision?: number
  annotationId?: string
  workspace: {
    edit: { editId: string; stage: string; version: number }
    currentRevision: {
      revision: number
      flowVersion: number
      templateVersion: number
      assetVersionId: string
      recipe: { title: string; timeline: { frames: number } }
    }
    revisions: {
      revision: number
      flowVersion: number
      action: string
      restoredFromRevision: number | null
      templateVersion: number
      assetVersionId: string
      recipe: { title: string; timeline: { frames: number } }
    }[]
    annotations: { id: string; body: string; attachments: unknown[] }[]
    patches: {
      id: string
      status: string
      baseRevision: number
      operations: { op: string; value?: string; assetId?: string; versionId?: string }[]
      diff: { field: string; before: string; after: string }[]
      modelInvocation: { invocationId: string; status: string; usage: Record<string, unknown> | null }
    }[]
    approvals: { id: string; stage: string; status: string }[]
  }
}

export type EditFlowSetup = {
  editId: string
  templateId: string
  templateVersion: number
  initialHeaders: { revision: number; flowVersion: number }
  workspace: WorkspaceResponse['workspace']
}

export async function expectStatus(
  services: QaCyServices,
  method: string,
  path: string,
  body: unknown,
  allowed: readonly number[],
): Promise<WorkspaceResponse & Record<string, unknown>> {
  const response = await qaApi(services, method, path, body)
  assert.ok(
    allowed.includes(response.status),
    `${method} ${path} 期望状态 ${allowed.join('/')}，实际 ${response.status}: ${response.text}`,
  )
  return response.body as WorkspaceResponse & Record<string, unknown>
}

function projectWorkbenchBase(services: QaCyServices, projectId: string): string {
  return `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${projectId}`
}

export function editsBase(services: QaCyServices, projectId: string): string {
  return `${projectWorkbenchBase(services, projectId)}/edits`
}

async function createInitialAsset(
  services: QaCyServices,
  projectId: string,
): Promise<{ assetId: string; versionId: string }> {
  const imageBytes = await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
  return qaUploadAsset(services, projectId, {
    bytes: imageBytes,
    fileName: 'patch-initial.png',
    contentType: 'image/png',
    name: '批注改片初始素材',
    category: 'image',
    purpose: 'reference',
  })
}

async function createPatchTemplate(services: QaCyServices): Promise<{ templateId: string; version: number }> {
  const templatesBase = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/templates`
  const body = await expectStatus(
    services,
    'POST',
    templatesBase,
    {
      kind: 'editing-style',
      name: 'QA-CY 批注改片模板',
      snapshot: {
        format: 'optisensus.animation-template@1',
        recipe: { id: 'card-motion', version: 1 },
        effect: 'motion-bar',
        title: '改片初始标题',
        font: { family: 'Noto Sans CJK SC' },
        audio: { mode: 'silent' },
      },
    },
    [200, 201],
  )
  const template = body.template as { templateId: string; version: number }
  assert.ok(template?.templateId && typeof template.version === 'number')
  return template
}

async function createAnimationSnapshot(
  services: QaCyServices,
  projectId: string,
  template: { templateId: string; version: number },
  asset: { assetId: string; versionId: string },
): Promise<string> {
  const body = await expectStatus(
    services,
    'POST',
    `${projectWorkbenchBase(services, projectId)}/animations/snapshots`,
    {
      template: { templateId: template.templateId, version: template.version },
      asset: { assetId: asset.assetId, versionId: asset.versionId },
      output: { width: 160, height: 90, fps: 2, frames: 20 },
    },
    [200, 201],
  )
  const snapshot = body.snapshot as { snapshotId: string }
  assert.ok(snapshot?.snapshotId)
  return snapshot.snapshotId
}

async function createLayoutProposal(services: QaCyServices, projectId: string): Promise<string> {
  const proposalBase = `${projectWorkbenchBase(services, projectId)}/reference-proposals`
  const body = await expectStatus(
    services,
    'POST',
    `${proposalBase}/layout-proposals`,
    { layoutKey: 'index-board', requestKey: `qa-cy-patch-layout-${randomUUID()}` },
    [200, 201],
  )
  const proposalId = String((body.proposal as { proposalId: string }).proposalId)
  await expectStatus(services, 'POST', `${proposalBase}/proposals/${proposalId}/activate`, {}, [200])
  return proposalId
}

async function createEditRecord(
  services: QaCyServices,
  projectId: string,
  snapshotId: string,
  proposalId: string,
): Promise<string> {
  const body = await expectStatus(
    services,
    'POST',
    editsBase(services, projectId),
    { animationSnapshotId: snapshotId, proposalId },
    [200, 201],
  )
  return String((body.edit as { editId: string }).editId)
}

async function createInitialApprovals(
  services: QaCyServices,
  projectId: string,
  editId: string,
): Promise<void> {
  const approvalsPath = `${editsBase(services, projectId)}/${editId}/approvals`
  const shots = await expectStatus(
    services,
    'POST',
    approvalsPath,
    { stage: 'screenshots', version: 1, slot: 'B' },
    [200, 201],
  )
  const sample = await expectStatus(
    services,
    'POST',
    approvalsPath,
    { stage: 'sample', version: Number((shots.edit as { version: number }).version) },
    [200, 201],
  )
  assert.equal((sample.edit as { stage: string }).stage, 'final')
}

export async function createEditFlow(services: QaCyServices, projectId: string): Promise<EditFlowSetup> {
  const asset = await createInitialAsset(services, projectId)
  const template = await createPatchTemplate(services)
  const snapshotId = await createAnimationSnapshot(services, projectId, template, asset)
  const proposalId = await createLayoutProposal(services, projectId)
  const editId = await createEditRecord(services, projectId, snapshotId, proposalId)
  await createInitialApprovals(services, projectId, editId)
  const initial = await expectStatus(
    services,
    'GET',
    `${editsBase(services, projectId)}/${editId}/revisions`,
    undefined,
    [200],
  )
  assert.equal(initial.workspace.currentRevision.revision, 1)
  assert.equal(initial.workspace.currentRevision.flowVersion, 3)
  assert.equal(initial.workspace.approvals.length, 2)
  assert.ok(initial.workspace.approvals.every((entry) => entry.status !== 'invalidated'))
  return {
    editId,
    templateId: template.templateId,
    templateVersion: template.version,
    initialHeaders: {
      revision: initial.workspace.currentRevision.revision,
      flowVersion: initial.workspace.currentRevision.flowVersion,
    },
    workspace: initial.workspace,
  }
}
