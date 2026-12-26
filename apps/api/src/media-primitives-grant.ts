import type { PlatformContext, ReadGrantV3 } from './mp-003-contract.ts'
import {
  isRecord,
  matchesSha,
  nonEmpty,
  validContext,
  validDateText,
  type Row,
} from './mp-003-validation-common.ts'
import {
  MEDIA_PRIMITIVE_SUPPORTED_CONTRACTS,
  mediaPrimitiveFailure,
  type IssueMediaReadGrantInput,
  type MediaGrantPurpose,
  type MediaGrantResult,
  type MediaNormalizedSource,
  type MediaPrimitiveCaller,
  type MediaPrimitiveFailure,
  type MediaPrimitiveSource,
  type MediaReadGrantRecord,
} from './media-primitives-types.ts'

const HTTP_URL = /^https?:\/\/[^/?#\s]+\/[^\s]*$/u

type CheckOk = { readonly kind: 'ok'; readonly source: MediaNormalizedSource }

export type CallerSourceCheck = CheckOk | MediaPrimitiveFailure

type TargetOptions = {
  readonly requireHttpsGrant: boolean
  readonly now: number
}

export function mediaContractFailure(contractVersion: string): MediaPrimitiveFailure | undefined {
  if ((MEDIA_PRIMITIVE_SUPPORTED_CONTRACTS as readonly string[]).includes(contractVersion)) return undefined
  return mediaPrimitiveFailure('MEDIA_CONTRACT_UNSUPPORTED', 'unsupported_contract_version')
}

function callerFailure(caller: MediaPrimitiveCaller): MediaPrimitiveFailure | undefined {
  if (!nonEmpty(caller.ownerNamespace) || !nonEmpty(caller.actorId)) {
    return mediaPrimitiveFailure('MEDIA_OWNERSHIP_MISMATCH', 'caller_identity_missing')
  }
  return undefined
}

function sourceOwnerFailure(
  caller: MediaPrimitiveCaller,
  source: MediaPrimitiveSource,
): MediaPrimitiveFailure | undefined {
  if (!nonEmpty(source.ownerNamespace) || source.ownerNamespace !== caller.ownerNamespace) {
    return mediaPrimitiveFailure('MEDIA_OWNERSHIP_MISMATCH', 'source_owner_mismatch')
  }
  return undefined
}

function contextOwnerFailure(
  caller: MediaPrimitiveCaller,
  context: PlatformContext,
): MediaPrimitiveFailure | undefined {
  if (!validContext(context)) return mediaPrimitiveFailure('MEDIA_CONTEXT_INVALID', 'context_invalid')
  if (context.namespace !== caller.ownerNamespace) {
    return mediaPrimitiveFailure('MEDIA_OWNERSHIP_MISMATCH', 'context_namespace_mismatch')
  }
  if (context.actorId !== caller.actorId) {
    return mediaPrimitiveFailure('MEDIA_OWNERSHIP_MISMATCH', 'context_actor_mismatch')
  }
  return undefined
}

function normalizeSource(source: MediaPrimitiveSource): CallerSourceCheck {
  const objectVersion = source.objectVersion ?? source.assetVersionId
  if (!nonEmpty(source.assetVersionId)) {
    return mediaPrimitiveFailure('MEDIA_SOURCE_INVALID', 'source_version_missing')
  }
  if (!nonEmpty(objectVersion)) {
    return mediaPrimitiveFailure('MEDIA_SOURCE_INVALID', 'source_object_version_invalid')
  }
  if (!matchesSha(source.sha256)) {
    return mediaPrimitiveFailure('MEDIA_SOURCE_INVALID', 'source_digest_invalid')
  }
  if (!Number.isSafeInteger(source.byteSize) || source.byteSize < 1) {
    return mediaPrimitiveFailure('MEDIA_SOURCE_INVALID', 'source_size_invalid')
  }
  return {
    kind: 'ok',
    source: {
      assetVersionId: source.assetVersionId,
      sha256: source.sha256,
      byteSize: source.byteSize,
      objectVersion,
    },
  }
}

function validateCallerSource(caller: MediaPrimitiveCaller, source: MediaPrimitiveSource): CallerSourceCheck {
  const callerResult = callerFailure(caller)
  if (callerResult !== undefined) return callerResult
  const ownerResult = sourceOwnerFailure(caller, source)
  if (ownerResult !== undefined) return ownerResult
  return normalizeSource(source)
}

export function validateCallerContextSource(
  caller: MediaPrimitiveCaller,
  context: PlatformContext,
  source: MediaPrimitiveSource,
): CallerSourceCheck {
  const callerResult = callerFailure(caller)
  if (callerResult !== undefined) return callerResult
  const contextResult = contextOwnerFailure(caller, context)
  if (contextResult !== undefined) return contextResult
  const ownerResult = sourceOwnerFailure(caller, source)
  if (ownerResult !== undefined) return ownerResult
  return normalizeSource(source)
}

function accessTargetFailure(
  url: string,
  expiresAt: string,
  options: TargetOptions,
): MediaPrimitiveFailure | undefined {
  if (!/^https?:\/\//u.test(url)) return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_url_invalid')
  if (options.requireHttpsGrant && !url.startsWith('https://')) {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_https_required')
  }
  if (!HTTP_URL.test(url)) return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_url_invalid')
  if (!validDateText(expiresAt)) return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_expiry_invalid')
  if (Date.parse(expiresAt) <= options.now) {
    return mediaPrimitiveFailure('MEDIA_GRANT_EXPIRED', 'grant_expired')
  }
  return undefined
}

function issuedGrantFailure(
  record: Row,
  source: MediaNormalizedSource,
  purpose: MediaGrantPurpose,
  options: TargetOptions,
): MediaPrimitiveFailure | undefined {
  if (record.versionId !== source.assetVersionId) {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_version_mismatch')
  }
  if (record.method !== 'GET') return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_method_invalid')
  if (record.purpose !== purpose) {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_purpose_mismatch')
  }
  return accessTargetFailure(
    typeof record.url === 'string' ? record.url : '',
    typeof record.expiresAt === 'string' ? record.expiresAt : '',
    options,
  )
}

function canonicalGrant(record: Row, source: MediaNormalizedSource): ReadGrantV3 {
  return {
    role: 'source',
    url: record.url as string,
    expiresAt: record.expiresAt as string,
    sha256: source.sha256,
    byteSize: source.byteSize,
    objectVersion: source.objectVersion,
  }
}

function grantUnavailableFailure(error: unknown): MediaPrimitiveFailure {
  const record = isRecord(error) ? error : undefined
  const status = record !== undefined && typeof record.status === 'number' ? record.status : null
  const platformCode = record !== undefined && typeof record.code === 'string' ? record.code : null
  const retryable =
    record !== undefined && typeof record.retryable === 'boolean'
      ? record.retryable
      : status === null || status >= 500
  return mediaPrimitiveFailure('MEDIA_GRANT_UNAVAILABLE', 'grant_unavailable', {
    status,
    platformCode,
    retryable,
  })
}

export function validateReadGrantForSource(
  grant: ReadGrantV3,
  source: MediaNormalizedSource,
  options: { readonly requireHttpsGrant?: boolean; readonly now?: () => number } = {},
): MediaPrimitiveFailure | undefined {
  if (grant.role !== 'source') return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_role_invalid')
  if (grant.sha256 !== source.sha256) {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_digest_mismatch')
  }
  if (grant.byteSize !== source.byteSize) {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_size_mismatch')
  }
  if (grant.objectVersion !== source.objectVersion) {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_object_version_mismatch')
  }
  return accessTargetFailure(grant.url, grant.expiresAt, {
    requireHttpsGrant: options.requireHttpsGrant === true,
    now: (options.now ?? Date.now)(),
  })
}

export async function issueMediaReadGrant(input: IssueMediaReadGrantInput): Promise<MediaGrantResult> {
  const checked = validateCallerSource(input.caller, input.source)
  if (checked.kind === 'error') return checked
  if (input.purpose !== 'preview' && input.purpose !== 'transfer') {
    return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_purpose_invalid')
  }
  let record: MediaReadGrantRecord
  try {
    record = await input.platform.issueReadGrant(input.caller, checked.source.assetVersionId, input.purpose)
  } catch (error) {
    return grantUnavailableFailure(error)
  }
  if (!isRecord(record)) return mediaPrimitiveFailure('MEDIA_GRANT_INVALID', 'grant_record_invalid')
  const failure = issuedGrantFailure(record, checked.source, input.purpose, {
    requireHttpsGrant: input.requireHttpsGrant === true,
    now: (input.now ?? Date.now)(),
  })
  if (failure !== undefined) return failure
  return { kind: 'ok', readGrant: canonicalGrant(record, checked.source) }
}
