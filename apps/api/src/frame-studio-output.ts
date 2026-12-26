import { assetLibraryHolderId, referenceHolderId } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { AssetStoreConflictError } from './asset-store-tx.js'
import type { FrameAttachmentEvidence } from './frame-attachments.js'
import { parseImageInfo } from './frame-image-info.js'
import { resolveOutputObject } from './frame-output-write.js'
import {
  OUTPUT_FAILURE_MESSAGES,
  verifyFrameOutput,
  verifyFrameOutputClock,
  type OutputFailureCode,
  type OutputVerificationInput,
  type OutputVerificationResult,
} from './frame-output-verification.js'
import type { TaskRequest } from './task-policy.js'
import type { ExecutionValue, TerminalOutputDecision } from './task-service-shared.js'
import type { TaskRecord } from './task-records.js'
import { PlatformAssetsClient, type PlatformVersion } from './platform-assets.client.js'
import { resolveApiUploadLimits } from './upload-limits.ts'
import { readBoundedResponse } from './platform-upload.ts'
import { isRecord } from './frame-studio-types.js'
import { parseFrameInterval } from './media-clock.js'

type OutputDeps = {
  readonly assetStore: AssetStore
  readonly platform: PlatformAssetsClient
}

function callerOf(task: TaskRecord): { ownerNamespace: string; actorId: string } {
  return { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId }
}

function failure(code: OutputFailureCode, detail?: Record<string, unknown>): TerminalOutputDecision {
  return {
    ok: false,
    code,
    message: OUTPUT_FAILURE_MESSAGES[code],
    ...(detail === undefined ? {} : { detail }),
  }
}

type LoadedOutput =
  | {
      readonly ok: true
      readonly output: Record<string, unknown>
      readonly version: PlatformVersion
      readonly bytes: Buffer
      readonly verification: OutputVerificationResult & { ok: true }
    }
  | { readonly ok: false; readonly decision: TerminalOutputDecision }

async function fetchGrantBytes(
  platform: PlatformAssetsClient,
  caller: { ownerNamespace: string; actorId: string },
  versionId: string,
): Promise<Buffer | undefined> {
  try {
    const grant = await platform.issueReadGrant(caller, versionId, 'transfer')
    const response = await fetch(grant.url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return undefined
    }
    const read = await readBoundedResponse(response, resolveApiUploadLimits().binaryBytes)
    return read.ok ? read.bytes : undefined
  } catch {
    return undefined
  }
}

type LoadInput = {
  readonly execution: ExecutionValue
  readonly request: TaskRequest
  readonly attachment: FrameAttachmentEvidence
  readonly now: Date
}

function precheckOutput(
  request: TaskRequest,
  rawOutput: Record<string, unknown>,
): OutputFailureCode | undefined {
  const objectVersion = rawOutput.objectVersion
  if (typeof objectVersion !== 'string' || objectVersion.length === 0) return 'OUTPUT_MISSING'
  const requestPoint = request.selection.strategy === 'timestamp' ? request.selection.point : undefined
  return verifyFrameOutputClock({
    mapping: request.frameContext!.mapping,
    ...(requestPoint === undefined ? {} : { requestPoint }),
    output: rawOutput,
  })
}

async function loadOutput(deps: OutputDeps, task: TaskRecord, load: LoadInput): Promise<LoadedOutput> {
  const { execution, request, attachment, now } = load
  if (!isRecord(execution.output)) return { ok: false, decision: failure('OUTPUT_MISSING') }
  const rawOutput = execution.output
  const precheckFailure = precheckOutput(request, rawOutput)
  if (precheckFailure !== undefined) return { ok: false, decision: failure(precheckFailure) }
  const objectVersion = rawOutput.objectVersion as string
  const requestPoint = request.selection.strategy === 'timestamp' ? request.selection.point : undefined
  const caller = callerOf(task)
  const fileName = `frame-${attachment.savedSeconds.replace('.', '_')}s-${task.sourceVersionId}.jpg`
  const resolved = await resolveOutputObject(deps, task, rawOutput, objectVersion, fileName)
  if (!resolved.ok) return resolved
  const { output, version } = resolved
  const bytes = await fetchGrantBytes(deps.platform, caller, version.versionId)
  if (bytes === undefined) return { ok: false, decision: failure('EVIDENCE_MISSING') }
  const decoded = parseImageInfo(bytes)
  const verificationInput: OutputVerificationInput = {
    taskExecutionId: task.executionId ?? '',
    executionId: execution.executionId,
    taskSourceVersionId: task.sourceVersionId,
    taskSourceObjectVersion: task.sourceObjectVersion,
    taskSourceSha256: task.sourceSha256,
    taskSourceByteSize: task.sourceByteSize,
    attemptExpiresAtMs: task.authorizationExpiresAt.getTime(),
    authorizationState: task.authorizationState,
    nowMs: now.getTime(),
    mapping: request.frameContext!.mapping,
    ...(requestPoint === undefined ? {} : { requestPoint }),
    output,
    outputObject: {
      versionId: version.versionId,
      status: version.status,
      sha256: version.sha256,
      byteSize: version.byteSize,
      contentType: version.contentType,
    },
    bytes,
    decoded,
    expectedScreenshot: { width: attachment.width, height: attachment.height },
    maxWriteBytes: request.write.maxBytes,
  }
  const verification = verifyFrameOutput(verificationInput)
  if (!verification.ok) return { ok: false, decision: failure(verification.code) }
  return { ok: true, output, version, bytes, verification }
}

type Registration = {
  readonly assetId: string
  readonly uploadId: string
  readonly linkId: string
  readonly referenceId: string
  readonly libraryHolderId: string
  readonly referenceHolderId: string
  readonly platformVersionId: string
  readonly fileName: string
}

function idsOf(task: TaskRecord): Registration {
  const assetId = `ast_${task.id}`
  const uploadId = `upl_${task.id}`
  const linkId = `alv_${task.id}`
  const referenceId = `ref_${task.id}`
  return {
    assetId,
    uploadId,
    linkId,
    referenceId,
    libraryHolderId: assetLibraryHolderId(assetId),
    referenceHolderId: referenceHolderId(referenceId),
    platformVersionId: '',
    fileName: '',
  }
}

async function holdsFor(
  deps: OutputDeps,
  task: TaskRecord,
  input: Registration & { version: PlatformVersion },
): Promise<boolean> {
  const caller = callerOf(task)
  try {
    await deps.platform.acquireHold(caller, input.version.versionId, input.libraryHolderId)
    await deps.platform.acquireHold(caller, input.version.versionId, input.referenceHolderId)
    return true
  } catch {
    return false
  }
}

async function persistRegistration(
  deps: OutputDeps,
  task: TaskRecord,
  input: Registration & { version: PlatformVersion; sha256: string; byteSize: number },
): Promise<TerminalOutputDecision | undefined> {
  const existing = await deps.assetStore.assetById(input.assetId, task.workspaceId, task.ownerNamespace)
  if (existing !== null) return undefined
  const intent = await deps.assetStore.uploadIntentFor(
    task.projectId,
    input.uploadId,
    task.workspaceId,
    task.ownerNamespace,
  )
  if (intent === null) {
    await deps.assetStore.createUploadIntent({
      id: input.uploadId,
      workspaceId: task.workspaceId,
      ownerNamespace: task.ownerNamespace,
      projectId: task.projectId,
      workbench: task.workbench,
      createdByUserId: task.createdByUserId,
      fileName: input.fileName,
      contentType: 'image/jpeg',
      byteSize: input.byteSize,
    })
  }
  if (!(await holdsFor(deps, task, { ...input, version: input.version }))) {
    return failure('EVIDENCE_MISSING', { reason: 'hold_acquisition_failed' })
  }
  try {
    await deps.assetStore.createAssetComplete({
      uploadId: input.uploadId,
      workspaceId: task.workspaceId,
      ownerNamespace: task.ownerNamespace,
      projectId: task.projectId,
      assetId: input.assetId,
      name: `取帧输出 ${task.id}`,
      category: 'image',
      purpose: 'output',
      linkId: input.linkId,
      platformVersionId: input.version.versionId,
      sha256: input.sha256,
      byteSize: input.byteSize,
      contentType: 'image/jpeg',
      fileName: input.fileName,
      referenceId: input.referenceId,
      holderId: input.referenceHolderId,
    })
  } catch (error) {
    if (error instanceof AssetStoreConflictError) {
      const reloaded = await deps.assetStore.assetById(input.assetId, task.workspaceId, task.ownerNamespace)
      if (reloaded !== null) return undefined
    }
    throw error
  }
  return undefined
}

async function registerOutput(
  deps: OutputDeps,
  task: TaskRecord,
  loaded: LoadedOutput & { ok: true },
  attachment: FrameAttachmentEvidence,
): Promise<{ decision?: TerminalOutputDecision; registration?: Registration; now: Date }> {
  const now = new Date()
  const base = idsOf(task)
  const fileName = `frame-${attachment.savedSeconds.replace('.', '_')}s-${task.sourceVersionId}.jpg`
  const registration: Registration = {
    ...base,
    platformVersionId: loaded.version.versionId,
    fileName,
  }
  try {
    const failureDecision = await persistRegistration(deps, task, {
      ...registration,
      version: loaded.version,
      sha256: loaded.verification.sha256,
      byteSize: loaded.verification.byteSize,
    })
    if (failureDecision !== undefined) return { decision: failureDecision, now }
    return { registration, now }
  } catch {
    return { decision: failure('EVIDENCE_MISSING', { reason: 'registration_failed' }), now }
  }
}

type VerificationContext = {
  readonly task: TaskRecord
  readonly execution: ExecutionValue
  readonly request: TaskRequest
  readonly attachment: FrameAttachmentEvidence
  readonly loaded: LoadedOutput & { ok: true }
  readonly registration: Registration
  readonly verifiedAt: string
}

type PointSelection = TaskRequest['selection']

function verificationOf(context: VerificationContext, selection: PointSelection): Record<string, unknown> {
  const { task, execution, request, attachment, loaded, verifiedAt } = context
  const verification = loaded.verification
  const point = selection.strategy === 'timestamp' ? selection.point : undefined
  const frameInterval = parseFrameInterval(loaded.output.frameInterval)
  return {
    verified: true,
    verifiedAt,
    executionId: execution.executionId,
    usageId: execution.usageId,
    sourceVersionId: task.sourceVersionId,
    sourceObjectVersion: task.sourceObjectVersion,
    mapping: { ...request.frameContext!.mapping },
    ...(point === undefined ? {} : { requestPoint: { ...point } }),
    actual: { ...verification.actual },
    ...(frameInterval === undefined ? {} : { frameInterval, frameIndex: frameInterval.index }),
    format: 'jpeg',
    contentType: 'image/jpeg',
    width: verification.info.width,
    height: verification.info.height,
    screenshotWidth: attachment.width,
    screenshotHeight: attachment.height,
    sha256: verification.sha256,
    byteSize: verification.byteSize,
    qualityPercent: request.output.quality ?? 88,
    savedSeconds: attachment.savedSeconds,
    marker: attachment.marker,
    label: attachment.label,
    attachments: (request.attachments ?? []).map((entry) => ({ ...entry })),
  }
}

function registrationEntry(registration: Registration, verifiedAt: string): Record<string, unknown> {
  return {
    registered: true,
    registeredAt: verifiedAt,
    assetId: registration.assetId,
    uploadId: registration.uploadId,
    linkId: registration.linkId,
    referenceId: registration.referenceId,
    versionNumber: 1,
    platformVersionId: registration.platformVersionId,
    fileName: registration.fileName,
    category: 'image',
    purpose: 'output',
    libraryHolderId: registration.libraryHolderId,
    referenceHolderId: registration.referenceHolderId,
  }
}

function verifiedOutputOf(context: VerificationContext): Record<string, unknown> {
  const { execution, request, loaded, registration, verifiedAt } = context
  return {
    ...loaded.output,
    verification: verificationOf(context, request.selection),
    registration: registrationEntry(registration, verifiedAt),
    usage: {
      usageId: execution.usageId,
      executionId: execution.executionId,
      settlement: 'pending',
    },
  }
}

function verifiedEventsOf(
  context: VerificationContext,
): readonly { readonly type: string; readonly payload: unknown }[] {
  const { task, execution, loaded, registration, verifiedAt } = context
  const verification = loaded.verification
  return [
    {
      type: 'frame.output_verified',
      payload: {
        executionId: execution.executionId,
        sourceVersionId: task.sourceVersionId,
        sourceObjectVersion: task.sourceObjectVersion,
        outputObjectVersion: registration.platformVersionId,
        actual: { ...verification.actual },
        width: verification.info.width,
        height: verification.info.height,
        sha256: verification.sha256,
        byteSize: verification.byteSize,
      },
    },
    {
      type: 'frame.output_registered',
      payload: {
        assetId: registration.assetId,
        platformVersionId: registration.platformVersionId,
        linkId: registration.linkId,
        referenceId: registration.referenceId,
        holds: [registration.libraryHolderId, registration.referenceHolderId],
        verifiedAt,
      },
    },
  ]
}

export async function verifyAndRegisterFrameOutput(
  deps: OutputDeps,
  task: TaskRecord,
  execution: ExecutionValue,
  request: TaskRequest,
  now: Date,
): Promise<TerminalOutputDecision> {
  const attachments = request.attachments
  if (attachments === undefined || attachments.length === 0) {
    return { ok: true, output: execution.output }
  }
  const attachment = attachments.at(-1)!
  const loaded = await loadOutput(deps, task, { execution, request, attachment, now })
  if (!loaded.ok) return loaded.decision
  const registered = await registerOutput(deps, task, loaded, attachment)
  if (registered.decision !== undefined) return registered.decision
  const context: VerificationContext = {
    task,
    execution,
    request,
    attachment,
    loaded,
    registration: registered.registration!,
    verifiedAt: registered.now.toISOString(),
  }
  return { ok: true, output: verifiedOutputOf(context), events: verifiedEventsOf(context) }
}
