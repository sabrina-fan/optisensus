import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'
import { assertJmError, jmSend } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { processedOf, sourceOf } from './jm-008-reference-http-assert.mts'
import {
  asAccount,
  attachReference,
  completeReferenceUpload,
  copyAppearance,
  createReferenceUpload,
  createTourWithOutfits,
  extractWardrobe,
  readReferences,
  referenceBodyOf,
  referenceReadGrant,
  referenceTaskPath,
  referencesOf,
  sendReferenceUpload,
  syntheticPng,
  type ReferenceBase,
} from './jm-008-reference-http-flow.mts'

type MakeBase = (slug: string) => Promise<ReferenceBase>

type AccessState = {
  task: JmTaskView
  sourceVersionId: string
  processedVersionId: string
  uploadSha: string
}

async function setupAccessScenario(base: ReferenceBase): Promise<AccessState> {
  const task = await createTourWithOutfits(base)
  const png = syntheticPng(400, 400, [10, 180, 120])
  const uploaded = await sendReferenceUpload(base, task.id, 'product', {
    expectedVersion: 2,
    fileName: '产品.png',
    contentType: 'image/png',
    bytes: png,
    crop: { x: 0, y: 0, width: 200, height: 200 },
  })
  const uploadBody = referenceBodyOf(uploaded.response, 200)
  const reference = uploadBody.reference as Record<string, unknown>
  const sourceVersionId = sourceOf(reference).platform_version_id as string
  const processedVersionId = processedOf(reference).platform_version_id as string
  return {
    task,
    sourceVersionId,
    processedVersionId,
    uploadSha: uploaded.sha256,
  }
}

async function assertCrossScopeRejections(
  base: ReferenceBase,
  state: AccessState,
  makeBase: MakeBase,
): Promise<void> {
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM-008 access 其他项目')
  assertJmError(
    await jmSend(
      base.ctx,
      base.group,
      'GET',
      referenceTaskPath(base.group, otherProject.id, state.task.id, '/references'),
    ),
    base.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const foreign = await makeBase('access-foreign')
  const crossWorkspace = { ...foreign.group, account: base.group.account }
  assertJmError(
    await jmSend(
      base.ctx,
      crossWorkspace,
      'GET',
      referenceTaskPath(crossWorkspace, foreign.project.id, state.task.id, '/references'),
    ),
    crossWorkspace,
    403,
    'WORKBENCH_FORBIDDEN',
  )
  assertJmError(await readReferences(foreign, state.task.id), foreign.group, 404, 'JM_TASK_NOT_FOUND')
  const icGroup = await createSyntheticGroup(base.ctx, 'jm-008-access-ic', 'ic')
  const icProject = await createNamedProject(base.ctx, icGroup, 'JM-008 IC 项目')
  assertJmError(
    await jmSend(
      base.ctx,
      icGroup,
      'GET',
      referenceTaskPath(icGroup, icProject.id, state.task.id, '/references'),
    ),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
}

async function createViewerAccount(base: ReferenceBase): Promise<ActiveAccount> {
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-008-viewer-${Date.now()}@example.test`,
    'JM008 只读成员',
  )
  const viewerInvite = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, viewerInvite)
  return viewer
}

async function assertViewerReadOnly(
  base: ReferenceBase,
  state: AccessState,
  viewer: ActiveAccount,
): Promise<void> {
  const viewerBase = asAccount(base, viewer)
  const viewerRefs = referencesOf(await readReferences(viewerBase, state.task.id))
  assert.equal((viewerRefs.references.product as Record<string, unknown>).revision, 1)
  const viewerGrant = referenceBodyOf(await referenceReadGrant(viewerBase, state.task.id, 'product'))
    .grant as { versionId: string }
  assert.equal(viewerGrant.versionId, state.processedVersionId)
  assertJmError(
    await createReferenceUpload(viewerBase, state.task.id, 'product', {
      fileName: 'x.png',
      contentType: 'image/png',
      byteSize: 16,
    }),
    viewerBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await attachReference(viewerBase, state.task.id, 'product', {
      expectedVersion: 3,
      platformVersionId: state.sourceVersionId,
    }),
    viewerBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await extractWardrobe(viewerBase, state.task.id, { expectedVersion: 3 }),
    viewerBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await copyAppearance(viewerBase, state.task.id, { expectedVersion: 3 }),
    viewerBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
}

async function assertEditorCannotUseForeignReference(base: ReferenceBase, state: AccessState): Promise<void> {
  const editor = await createActiveAccount(
    base.ctx,
    `jm-008-editor-${Date.now()}@example.test`,
    'JM008 编辑成员',
  )
  const editorInvite = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    editor.email,
    'member',
  )
  await acceptInvitation(base.ctx, editor.cookie, editorInvite)
  const editorBase = asAccount(base, editor)
  const editorTask = await createTourWithOutfits(editorBase)
  assert.equal(editorTask.version, 2)
  const forbiddenAttach = await attachReference(editorBase, editorTask.id, 'product', {
    expectedVersion: 2,
    platformVersionId: state.sourceVersionId,
  })
  assertJmError(forbiddenAttach, editorBase.group, 403, 'JM_AUTHORIZATION_DENIED')
  assert.match(errorMessage(forbiddenAttach), /无权使用该参考素材版本/u)
  assertJmError(
    await attachReference(editorBase, editorTask.id, 'product', {
      expectedVersion: 2,
      platformVersionId: state.processedVersionId,
    }),
    editorBase.group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  assertJmError(
    await attachReference(editorBase, editorTask.id, 'product', {
      expectedVersion: 2,
      platformVersionId: 'pv_missing_000',
    }),
    editorBase.group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  assert.equal(referencesOf(await readReferences(editorBase, editorTask.id)).task_version, 2)
}

type AttachState = {
  task2: JmTaskView
  attachedProcessedVersion: string
}

async function attachProductToSecondTask(base: ReferenceBase, state: AccessState): Promise<AttachState> {
  const task2 = await createTourWithOutfits(base)
  const attached = await attachReference(base, task2.id, 'product', {
    expectedVersion: 2,
    platformVersionId: state.sourceVersionId,
    crop: { x: 0, y: 0, width: 200, height: 200 },
  })
  const attachedBody = referenceBodyOf(attached, 200)
  assert.equal(attachedBody.changed, true)
  assert.equal(attachedBody.replaced, false)
  assert.equal(attachedBody.task_version, 3)
  assert.deepEqual(attachedBody.stale_segment_indexes, [])
  assert.deepEqual(attachedBody.unchanged_segment_indexes, [0, 1, 2])
  const attachedRef = attachedBody.reference as Record<string, unknown>
  assert.equal(attachedRef.revision, 1)
  assert.equal(sourceOf(attachedRef).kind, 'attach')
  assert.equal(sourceOf(attachedRef).platform_version_id, state.sourceVersionId)
  assert.equal(sourceOf(attachedRef).sha256, state.uploadSha)
  const attachedProcessedVersion = processedOf(attachedRef).platform_version_id as string
  assert.notEqual(attachedProcessedVersion, state.sourceVersionId)
  return { task2, attachedProcessedVersion }
}

async function assertAttachIdempotent(base: ReferenceBase, attach: AttachState): Promise<void> {
  const attachedAgain = await attachReference(base, attach.task2.id, 'product', {
    expectedVersion: 3,
    platformVersionId: attach.attachedProcessedVersion,
  })
  const againBody = referenceBodyOf(attachedAgain, 200)
  assert.equal(againBody.changed, false)
  assert.equal(againBody.replaced, false)
  assert.equal(againBody.task_version, 3)
  assert.deepEqual(againBody.stale_segment_indexes, [])
  assert.deepEqual(againBody.blocked_segment_indexes, [])
  assert.deepEqual(againBody.unchanged_segment_indexes, [])
}

async function assertUploadErrors(base: ReferenceBase, task2: JmTaskView): Promise<void> {
  const staleUpload = await sendReferenceUpload(base, task2.id, 'product', {
    expectedVersion: 2,
    fileName: '旧版本.png',
    contentType: 'image/png',
    bytes: syntheticPng(300, 300, [50, 50, 50]),
  })
  assertJmError(staleUpload.response, base.group, 409, 'JM_TASK_CONFLICT')

  assertJmError(
    await completeReferenceUpload(base, task2.id, 'product', 'jmu_missing', {
      expectedVersion: 3,
      sha256: '0'.repeat(64),
    }),
    base.group,
    404,
    'JM_UPLOAD_NOT_FOUND',
  )
  const createdUpload = await createReferenceUpload(base, task2.id, 'product', {
    fileName: '错角色.png',
    contentType: 'image/png',
    byteSize: 16,
  })
  assert.equal(createdUpload.status, 201, createdUpload.text)
  const uploadId = (createdUpload.body as { upload: { uploadId: string } }).upload.uploadId
  assertJmError(
    await completeReferenceUpload(base, task2.id, 'wardrobe', uploadId, {
      expectedVersion: 3,
      sha256: '0'.repeat(64),
    }),
    base.group,
    404,
    'JM_UPLOAD_NOT_FOUND',
  )
}

async function assertAttachValidationErrors(base: ReferenceBase, task2: JmTaskView): Promise<void> {
  assertJmError(
    await attachReference(base, task2.id, 'product', {
      expectedVersion: 3,
      platformVersionId: 'x'.repeat(300),
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await attachReference(base, task2.id, 'product', {
      expectedVersion: 3,
      platformVersionId: 'bad id!',
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
}

export async function accessIsolationScenario(base: ReferenceBase, makeBase: MakeBase): Promise<void> {
  const state = await setupAccessScenario(base)
  await assertCrossScopeRejections(base, state, makeBase)
  const viewer = await createViewerAccount(base)
  await assertViewerReadOnly(base, state, viewer)
  await assertEditorCannotUseForeignReference(base, state)
  const attach = await attachProductToSecondTask(base, state)
  await assertAttachIdempotent(base, attach)
  await assertUploadErrors(base, attach.task2)
  await assertAttachValidationErrors(base, attach.task2)
}
