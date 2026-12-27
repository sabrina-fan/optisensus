import { accessFail } from '../access-policy.js'
import type { PlatformAssetsClient } from '../platform-assets.client.js'
import { JmError } from './errors.js'
import { callerOf, requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { drainOutbox } from './outbox.js'
import { normalizedContentType } from './policy.js'
import { assertReadGrantResponse } from './read-grant.js'
import {
  withEditableReferences,
  assertTaskVersion,
  commitReferenceBinding,
  currentReferencePair,
  holderIdFor,
  nextReferenceIdentity,
  referenceChangeResult,
  removedHistoryEntry,
  unchangedReferenceResult,
} from './reference-binding-helpers.js'
import type {
  ReferenceAttachInput,
  ReferenceCompleteInput,
  ReferenceRemoveInput,
  ReferenceUploadCreateInput,
} from './reference-input.js'
import {
  processAndAcquireHold,
  requirePendingReferenceUpload,
  resolveAttachMedia,
  uploadReferenceSource,
  verifyCompletedUpload,
} from './reference-media-helpers.js'
import { assertReferenceRoleAllowed } from './reference-policy-change.js'
import {
  type JmReferenceRole as ReferenceRole,
  assertReferenceEditable,
  planReferenceChange,
  REFERENCE_LOCK_MESSAGE,
} from './reference-policy.js'
import { planReferenceReconfirm } from './reference-reconfirm.js'
import type { JmReferenceHistoryEntry, JmReferenceUploadView } from './reference-types.js'
import { referenceStateResponse } from './reference-views.js'
import { downloadVersionBytes } from './review-media.js'
import { readGrantView, type JmReadGrantView } from './views.js'

async function requireRoleTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: ReferenceRole,
) {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  assertReferenceRoleAllowed(role, task.kind === 'tour')
  return task
}

type CompleteReferenceUploadArgs = [
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: ReferenceRole,
  uploadId: string,
  input: ReferenceCompleteInput,
]

function uploadTicketView(
  upload: Awaited<ReturnType<PlatformAssetsClient['createUpload']>>,
): Record<string, unknown> {
  return {
    uploadId: upload.uploadId,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: upload.uploadedParts.map((part) => ({ ...part })),
    expiresAt: upload.expiresAt,
    graceUntil: upload.graceUntil,
    ...(upload.uploadGrant === undefined ? {} : { uploadGrant: { ...upload.uploadGrant } }),
  }
}

function assertUploadTicket(
  upload: Awaited<ReturnType<PlatformAssetsClient['createUpload']>>,
  input: ReferenceUploadCreateInput,
): void {
  const grant = upload.uploadGrant
  const valid =
    grant !== undefined &&
    grant.method === 'PUT' &&
    grant.url.length > 0 &&
    upload.fileName === input.fileName &&
    normalizedContentType(upload.contentType) === normalizedContentType(input.contentType) &&
    upload.byteSize === input.byteSize
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'jm_reference_upload_invalid')
  }
}

export async function readReferences(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<Record<string, unknown>> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  return referenceStateResponse(deps.store, task, context.scope)
}

export async function createReferenceUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: ReferenceRole,
  input: ReferenceUploadCreateInput,
): Promise<JmReferenceUploadView & Record<string, unknown>> {
  const task = await requireRoleTask(deps, context, taskId, role)
  assertReferenceEditable(task)
  const upload = await deps.platform.createUpload(
    callerOf(context),
    {
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      retentionClass: 'original',
    },
    'browser',
  )
  assertUploadTicket(upload, input)
  await withEditableReferences(deps, context, task, () =>
    deps.store.createReferenceUpload({
      id: upload.uploadId,
      taskId,
      scope: context.scope,
      role,
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      createdByUserId: context.userId,
      now: deps.now(),
    }),
  )
  return { role, ...uploadTicketView(upload) } as JmReferenceUploadView & Record<string, unknown>
}

export async function completeReferenceUpload(
  ...args: CompleteReferenceUploadArgs
): Promise<Record<string, unknown>> {
  const [deps, context, taskId, role, uploadId, input] = args
  const task = await requireRoleTask(deps, context, taskId, role)
  const upload = await requirePendingReferenceUpload(deps, context, taskId, role, uploadId)
  assertTaskVersion(task, input.expectedVersion)
  const { current, active } = await currentReferencePair(deps, task, context, role)
  const nowDate = deps.now()
  const nowIso = nowDate.toISOString()
  assertReferenceEditable(task)
  const caller = callerOf(context)
  const { remoteContentType, version } = await verifyCompletedUpload({
    deps,
    caller,
    upload,
    role,
    sha256: input.sha256,
  })
  const bytes = await downloadVersionBytes(deps.platform, caller, version.versionId, {
    sha256: version.sha256,
    byteSize: version.byteSize,
  })
  const { referenceId, nextRevision } = nextReferenceIdentity(current)
  const holderId = holderIdFor(referenceId, nextRevision)
  const processed = await processAndAcquireHold({
    autoPortrait: task.kind === 'tour' && role === 'person' && input.crop === null,
    deps,
    caller,
    role,
    contentType: remoteContentType,
    fileName: upload.fileName,
    bytes,
    crop: input.crop,
    trim: input.trim,
    holderId,
  })
  return commitReferenceBinding({
    deps,
    context,
    task,
    role,
    caller,
    current,
    active,
    referenceId,
    nextRevision,
    processed,
    holderId,
    source: uploadReferenceSource({ upload, version, contentType: remoteContentType }),
    expectedVersion: input.expectedVersion,
    upload: {
      uploadId: upload.id,
      uploadSourceVersionId: version.versionId,
      uploadSha256: version.sha256,
    },
    nowDate,
    nowIso,
  })
}

export async function attachReference(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: ReferenceRole,
  input: ReferenceAttachInput,
): Promise<Record<string, unknown>> {
  const task = await requireRoleTask(deps, context, taskId, role)
  assertTaskVersion(task, input.expectedVersion)
  const { current, active } = await currentReferencePair(deps, task, context, role)
  if (active !== null && active.processed.platformVersionId === input.platformVersionId) {
    return unchangedReferenceResult(deps, context, task, active)
  }
  const nowDate = deps.now()
  const nowIso = nowDate.toISOString()
  assertReferenceEditable(task)
  const media = await resolveAttachMedia({
    deps,
    context,
    role,
    platformVersionId: input.platformVersionId,
  })
  const { referenceId, nextRevision } = nextReferenceIdentity(current)
  const holderId = holderIdFor(referenceId, nextRevision)
  const processed = await processAndAcquireHold({
    autoPortrait: task.kind === 'tour' && role === 'person' && input.crop === null,
    deps,
    caller: media.caller,
    role,
    contentType: media.contentType,
    fileName: media.source.fileName,
    bytes: media.bytes,
    crop: input.crop,
    trim: input.trim,
    holderId,
  })
  return commitReferenceBinding({
    deps,
    context,
    task,
    role,
    caller: media.caller,
    current,
    active,
    referenceId,
    nextRevision,
    processed,
    holderId,
    source: media.source,
    expectedVersion: input.expectedVersion,
    upload: { uploadId: null, uploadSourceVersionId: null, uploadSha256: null },
    nowDate,
    nowIso,
  })
}

export async function removeReference(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: ReferenceRole,
  input: ReferenceRemoveInput,
): Promise<Record<string, unknown>> {
  const task = await requireRoleTask(deps, context, taskId, role)
  const { active } = await currentReferencePair(deps, task, context, role)
  if (active === null) {
    throw new JmError('JM_REFERENCE_NOT_FOUND', '参考素材不存在或无权访问')
  }
  assertTaskVersion(task, input.expectedVersion)
  const nowDate = deps.now()
  const nowIso = nowDate.toISOString()
  const plan = planReferenceChange({
    segments: task.segments,
    spent: task.spent,
    role,
    mode: 'remove',
    now: nowIso,
    tour: task.kind === 'tour',
  })
  if (plan.blocked) {
    throw new JmError('JM_TASK_LOCKED', plan.message ?? REFERENCE_LOCK_MESSAGE)
  }
  const history: JmReferenceHistoryEntry[] = [
    ...active.history,
    removedHistoryEntry(active, nowIso, plan.staleIndexes),
  ]
  const result = await withEditableReferences(deps, context, task, () =>
    deps.store.removeReference({
      taskId: task.id,
      scope: context.scope,
      expectedVersion: input.expectedVersion,
      role,
      history,
      segments: plan.segments,
      actorUserId: context.userId,
      now: nowDate,
    }),
  )
  await drainOutbox(deps, context)
  return referenceChangeResult(deps, context, result, false, plan)
}

export async function issueReferenceReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: ReferenceRole,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  const task = await requireRoleTask(deps, context, taskId, role)
  const references = await deps.store.taskReferences(task.id, context.scope)
  const current = references.find((entry) => entry.role === role && entry.status === 'active') ?? null
  if (current === null) {
    throw new JmError('JM_REFERENCE_NOT_FOUND', '参考素材不存在或无权访问')
  }
  const versionId = current.processed.platformVersionId
  const grant = await deps.platform.issueReadGrant(callerOf(context), versionId, purpose)
  assertReadGrantResponse({ grant, versionId, purpose, code: 'jm_reference_grant_mismatch' })
  return readGrantView(grant, purpose)
}

export async function reconfirmReferences(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: { expectedVersion: number },
): Promise<Record<string, unknown>> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  assertTaskVersion(task, input.expectedVersion)
  const references = await deps.store.taskReferences(task.id, context.scope)
  const source = task.tailFrameState?.source ?? null
  const extraction =
    source === null
      ? null
      : await deps.store.latestWardrobeExtractionForSource(task.id, context.scope, source.sha256)
  const nowDate = deps.now()
  const plan = planReferenceReconfirm({
    segments: task.segments,
    taskKind: task.kind,
    references,
    extraction,
    sourceSha256: source?.sha256 ?? null,
    now: nowDate.toISOString(),
  })
  if (!plan.changed) {
    return {
      changed: false,
      task_version: task.version,
      confirmed_segment_indexes: [],
      unchanged_segment_indexes: plan.unchangedIndexes,
      ...(await referenceStateResponse(deps.store, task, context.scope)),
    }
  }
  const write = () =>
    deps.store.applyWardrobeExtraction({
      taskId: task.id,
      scope: context.scope,
      expectedVersion: input.expectedVersion,
      segments: plan.segments,
      create: null,
      actorUserId: context.userId,
      now: nowDate,
    })
  const updated = plan.rebindsRole ? await withEditableReferences(deps, context, task, write) : await write()
  return {
    changed: true,
    task_version: updated.task.version,
    confirmed_segment_indexes: plan.changedIndexes,
    unchanged_segment_indexes: plan.unchangedIndexes,
    ...(await referenceStateResponse(deps.store, updated.task, context.scope)),
  }
}
