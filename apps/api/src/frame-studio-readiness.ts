import { AccessError } from './access-policy.js'
import { assetLibraryHolderId, referenceHolderId } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import type { ReferenceRecord, VersionLinkRecord } from './asset-records.js'
import {
  displayOf,
  failedReadiness,
  evaluateSourceReadiness,
  type FrameDisplay,
  type SourceReadinessReason,
  type SourceReadinessView,
} from './frame-readiness.js'
import type { FrameMappingContext, TaskFrameContext } from './frame-context.js'
import type { ReadinessBody } from './frame-studio-types.js'
import type { MediaTime, ProbeResultV3 } from './mp-003-contract.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import type { TaskMediaGateway } from './task-media.gateway.js'

export type StudioDeps = {
  readonly assetStore: AssetStore
  readonly platform: PlatformAssetsClient
  readonly gateway: TaskMediaGateway
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
  readonly userId: string
  readonly traceId: string
}

export type StudioSourceInfo = {
  readonly assetId: string | null
  readonly versionId: string
  readonly fileName: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
  readonly contentType: string
}

export type ReadinessResponse = {
  readonly readiness: SourceReadinessView
  readonly source?: StudioSourceInfo
  readonly probe?: ProbeResultV3
  readonly display?: FrameDisplay
  readonly mapping?: FrameMappingContext
}

export type UploadInfo = {
  readonly uploadId: string
  readonly status: string
  readonly fileName: string
  readonly contentType: string
  readonly byteSize: number
  readonly partSizeBytes: number
  readonly partCount: number
  readonly uploadedPartCount: number
  readonly expiresAt: string
  readonly versionId?: string
}

type PlatformVersion = Awaited<ReturnType<PlatformAssetsClient['getVersion']>>
type Holds = { readonly library: boolean; readonly reference: boolean }
type LinkCheckout =
  | { readonly ok: false; readonly readiness: SourceReadinessView }
  | {
      readonly ok: true
      readonly reference: ReferenceRecord
      readonly holds: Holds
      readonly version: PlatformVersion
    }

const PROBE_FAILURE_REASONS = new Set(['MAPPING_UNKNOWN', 'MAPPING_MISMATCH', 'POINT_OUT_OF_FRAME'])

function caller(deps: StudioDeps): { ownerNamespace: string; actorId: string } {
  return { ownerNamespace: deps.ownerNamespace, actorId: deps.userId }
}

function sourceInfoOf(link: VersionLinkRecord): StudioSourceInfo {
  return {
    assetId: link.assetId,
    versionId: link.platformVersionId,
    fileName: link.fileName,
    sha256: link.sha256,
    byteSize: link.byteSize,
    objectVersion: link.platformVersionId,
    contentType: link.contentType,
  }
}

async function holdsOf(
  deps: StudioDeps,
  assetId: string,
  link: VersionLinkRecord,
  reference: ReferenceRecord,
): Promise<Holds> {
  const pending = await deps.assetStore.pendingOutbox(deps.workspaceId, deps.ownerNamespace)
  const acquirePending = (holderId: string): boolean =>
    pending.some(
      (row) =>
        row.operation === 'acquire' &&
        row.platformVersionId === link.platformVersionId &&
        row.holderId === holderId,
    )
  return {
    library: !acquirePending(assetLibraryHolderId(assetId)),
    reference: reference.state === 'active' && !acquirePending(referenceHolderId(reference.id)),
  }
}

type ProbeAttempt = { readonly probe?: ProbeResultV3; readonly probeError?: string }

async function probeLink(deps: StudioDeps, link: VersionLinkRecord): Promise<ProbeAttempt> {
  try {
    const grant = await deps.platform.issueReadGrant(caller(deps), link.platformVersionId, 'transfer')
    const outcome = await deps.gateway.probeSource({
      ownerNamespace: deps.ownerNamespace,
      userId: deps.userId,
      traceId: deps.traceId,
      assetVersionId: link.platformVersionId,
      source: {
        role: 'source',
        url: grant.url,
        expiresAt: grant.expiresAt,
        sha256: link.sha256,
        byteSize: link.byteSize,
        objectVersion: link.platformVersionId,
      },
    })
    return outcome.kind === 'found' ? { probe: outcome.value } : { probeError: outcome.code }
  } catch (error) {
    if (error instanceof AccessError) return { probeError: error.code }
    throw error
  }
}

async function platformVersionOf(
  deps: StudioDeps,
  link: VersionLinkRecord,
): Promise<{ readonly ok: true; readonly value: PlatformVersion } | { readonly ok: false }> {
  try {
    return { ok: true, value: await deps.platform.getVersion(caller(deps), link.platformVersionId) }
  } catch (error) {
    if (error instanceof AccessError) return { ok: false }
    throw error
  }
}

type LinkEvaluationInput = {
  readonly assetId: string
  readonly link: VersionLinkRecord
  readonly mapping?: FrameMappingContext
  readonly requestPoint?: MediaTime
}

async function linkCheckout(deps: StudioDeps, input: LinkEvaluationInput): Promise<LinkCheckout> {
  const asset = await deps.assetStore.assetById(input.assetId, deps.workspaceId, deps.ownerNamespace)
  if (asset === null || asset.status !== 'active' || input.link.assetId !== asset.id) {
    return { ok: false, readiness: failedReadiness('OBJECT_MISSING') }
  }
  const reference = await deps.assetStore.referenceFor(
    deps.projectId,
    asset.id,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (reference === null || reference.state !== 'active') {
    return { ok: false, readiness: failedReadiness('REFERENCE_UNCONFIRMED') }
  }
  const holds = await holdsOf(deps, asset.id, input.link, reference)
  if (!holds.library || !holds.reference) {
    return { ok: false, readiness: failedReadiness('HOLDS_UNCONFIRMED') }
  }
  const version = await platformVersionOf(deps, input.link)
  if (!version.ok) return { ok: false, readiness: failedReadiness('OBJECT_MISSING') }
  return { ok: true, reference, holds, version: version.value }
}

function readinessBase(input: LinkEvaluationInput, checkout: LinkCheckout & { readonly ok: true }) {
  return {
    link: {
      platformVersionId: input.link.platformVersionId,
      sha256: input.link.sha256,
      byteSize: input.link.byteSize,
      contentType: input.link.contentType,
      fileName: input.link.fileName,
    },
    reference: { state: checkout.reference.state },
    holds: checkout.holds,
    platformVersion: checkout.version,
    ...(input.mapping === undefined ? {} : { mapping: input.mapping }),
    ...(input.requestPoint === undefined ? {} : { requestPoint: input.requestPoint }),
  }
}

function probeFieldsOf(attempt: ProbeAttempt) {
  return {
    ...(attempt.probe === undefined ? {} : { probe: attempt.probe }),
    ...(attempt.probeError === undefined ? {} : { probeError: attempt.probeError }),
  }
}

function evaluatedResponse(
  evaluated: SourceReadinessView,
  source: StudioSourceInfo,
  attempt: ProbeAttempt,
): ReadinessResponse {
  if (evaluated.state === 'locatable') {
    return {
      readiness: evaluated,
      source,
      probe: evaluated.probe,
      display: evaluated.display,
      mapping: evaluated.mapping,
    }
  }
  if (attempt.probe === undefined) return { readiness: evaluated, source }
  if (!PROBE_FAILURE_REASONS.has(evaluated.reason)) return { readiness: evaluated, source }
  return { readiness: evaluated, source, probe: attempt.probe, display: displayOf(attempt.probe) }
}

export async function evaluateKnownLink(
  deps: StudioDeps,
  input: LinkEvaluationInput,
): Promise<ReadinessResponse> {
  const source = sourceInfoOf(input.link)
  const checkout = await linkCheckout(deps, input)
  if (!checkout.ok) return { readiness: checkout.readiness, source }
  const base = readinessBase(input, checkout)
  const pre = evaluateSourceReadiness(base)
  if (pre.state !== 'confirming' || pre.reason !== 'PROBE_PENDING') {
    return { readiness: pre, source }
  }
  const attempt = await probeLink(deps, input.link)
  if (attempt.probe === undefined && attempt.probeError === undefined) {
    return { readiness: failedReadiness('PROBE_FAILED'), source }
  }
  const evaluated = evaluateSourceReadiness({ ...base, ...probeFieldsOf(attempt) })
  return evaluatedResponse(evaluated, source, attempt)
}

function uploadStateOf(upload: UploadInfo): ReadinessResponse {
  if (Date.parse(upload.expiresAt) <= Date.now()) {
    return { readiness: failedReadiness('UPLOAD_EXPIRED') }
  }
  const uploadInput = {
    status: upload.status,
    uploadedPartCount: upload.uploadedPartCount,
    partCount: upload.partCount,
    expiresAt: upload.expiresAt,
    ...(upload.versionId === undefined ? {} : { versionId: upload.versionId }),
  }
  return { readiness: evaluateSourceReadiness({ upload: uploadInput }) }
}

async function evaluateUpload(
  deps: StudioDeps,
  body: Extract<ReadinessBody, { kind: 'upload' }>,
): Promise<ReadinessResponse> {
  const intent = await deps.assetStore.uploadIntentFor(
    deps.projectId,
    body.uploadId,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (intent === null) return { readiness: failedReadiness('OBJECT_MISSING') }
  let upload
  try {
    upload = await deps.platform.getUpload(caller(deps), intent.id)
  } catch (error) {
    if (error instanceof AccessError) return { readiness: failedReadiness('OBJECT_MISSING') }
    throw error
  }
  const info: UploadInfo = {
    uploadId: upload.uploadId,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedPartCount: upload.uploadedParts.length,
    expiresAt: upload.expiresAt,
    ...(upload.versionId === undefined ? {} : { versionId: upload.versionId }),
  }
  if (upload.status !== 'ready') return uploadStateOf(info)
  if (upload.versionId === undefined) {
    return { readiness: evaluateSourceReadiness({ upload: info }) }
  }
  const link = await deps.assetStore.versionLinkByPlatformId(
    upload.versionId,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (link === null) return { readiness: evaluateSourceReadiness({ upload: info }) }
  return evaluateKnownLink(deps, {
    assetId: link.assetId,
    link,
    ...(body.mapping === undefined ? {} : { mapping: body.mapping }),
    ...(body.requestPoint === undefined ? {} : { requestPoint: body.requestPoint }),
  })
}

async function evaluateVersion(
  deps: StudioDeps,
  body: Extract<ReadinessBody, { kind: 'version' }>,
): Promise<ReadinessResponse> {
  const link = await deps.assetStore.versionLinkByPlatformId(
    body.versionId,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (link === null || link.assetId !== body.assetId) return { readiness: failedReadiness('OBJECT_MISSING') }
  return evaluateKnownLink(deps, {
    assetId: body.assetId,
    link,
    ...(body.mapping === undefined ? {} : { mapping: body.mapping }),
    ...(body.requestPoint === undefined ? {} : { requestPoint: body.requestPoint }),
  })
}

export function evaluateReadinessRequest(deps: StudioDeps, body: ReadinessBody): Promise<ReadinessResponse> {
  return body.kind === 'upload' ? evaluateUpload(deps, body) : evaluateVersion(deps, body)
}

export type CreateSourceCheck =
  | {
      readonly ok: true
      readonly probe: ProbeResultV3
      readonly display: FrameDisplay
      readonly assetId: string
    }
  | { readonly ok: false; readonly readiness: SourceReadinessView }

async function matchingLink(
  deps: StudioDeps,
  input: CreateSourceInput,
): Promise<VersionLinkRecord | undefined> {
  const link = await deps.assetStore.versionLinkByPlatformId(
    input.source.versionId,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (link === null) return undefined
  if (input.source.assetId !== undefined && input.source.assetId !== link.assetId) return undefined
  return link
}

type CreateSourceInput = {
  readonly frameContext: TaskFrameContext
  readonly source: {
    readonly assetId?: string
    readonly versionId: string
    readonly sha256: string
    readonly byteSize: number
    readonly objectVersion: string
    readonly width?: number
    readonly height?: number
  }
  readonly requestPoint: MediaTime
}

function sourceMismatchOf(
  source: CreateSourceInput['source'],
  link: VersionLinkRecord,
  display: FrameDisplay,
): SourceReadinessReason | undefined {
  if (source.sha256 !== link.sha256) return 'DIGEST_MISMATCH'
  if (source.byteSize !== link.byteSize) return 'SIZE_MISMATCH'
  if (source.objectVersion !== link.platformVersionId) return 'SOURCE_MISMATCH'
  const dimsMatch = source.width === display.displayWidth && source.height === display.displayHeight
  return dimsMatch ? undefined : 'SOURCE_MISMATCH'
}

export async function checkSourceForCreate(
  deps: StudioDeps,
  input: CreateSourceInput,
): Promise<CreateSourceCheck> {
  const link = await matchingLink(deps, input)
  if (link === undefined) return { ok: false, readiness: failedReadiness('OBJECT_MISSING') }
  const evaluated = await evaluateKnownLink(deps, {
    assetId: link.assetId,
    link,
    mapping: input.frameContext.mapping,
    requestPoint: input.requestPoint,
  })
  const ready =
    evaluated.readiness.state === 'locatable' &&
    evaluated.probe !== undefined &&
    evaluated.display !== undefined
  if (!ready) return { ok: false, readiness: evaluated.readiness }
  const mismatch = sourceMismatchOf(input.source, link, evaluated.display!)
  if (mismatch !== undefined) return { ok: false, readiness: failedReadiness(mismatch) }
  return { ok: true, probe: evaluated.probe!, display: evaluated.display!, assetId: link.assetId }
}
