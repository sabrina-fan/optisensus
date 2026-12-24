import { randomUUID } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { AssetContext } from './asset-kernel.js'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import { normalizedContentType } from './asset-views.js'
import type { ProbeRequestV3, ProbeResultV3 } from './mp-003-contract.js'
import { validDateText, validHttpsUrl } from './mp-003-validation-common.js'
import { currentTraceId } from './observability-context.js'
import { parseRemakeImportBody, validateRemakeProbe, type RemakeImportInput } from './remake-domain.js'
import type { RemakeRoute, RemakeRuntime } from './remake-runtime.js'
import type { RemakeScope, RemakeStore } from './remake-store.js'
import { referenceView, scopeOf } from './remake-views.js'

type ImportSource = {
  readonly asset: AssetRecord
  readonly link: VersionLinkRecord
  readonly contentType: string
}

type ReadGrant = Awaited<ReturnType<AssetContext['platform']['issueReadGrant']>>

function sourceFields(source: ImportSource): Record<string, unknown> {
  return { assetId: source.asset.id, versionId: source.link.platformVersionId }
}

async function requireReadyPlatformVersion(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
): Promise<void> {
  const platformVersion = await context.platform.getVersion(
    runtime.kernel.caller(context),
    source.link.platformVersionId,
  )
  if (platformVersion.status !== 'ready') {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_SOURCE_UNAVAILABLE',
      message: '参考片源版本不可用',
      status: 409,
      reason: 'source_version_unavailable',
    })
  }
  if (
    platformVersion.sha256 !== source.link.sha256 ||
    platformVersion.byteSize !== source.link.byteSize ||
    normalizedContentType(platformVersion.contentType) !== source.contentType
  ) {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_SOURCE_MISMATCH',
      message: '参考片源版本与登记信息不一致',
      status: 422,
      reason: 'source_version_mismatch',
    })
  }
}

async function resolveImportSource(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  input: RemakeImportInput,
): Promise<ImportSource> {
  const asset = await runtime.kernel.loadAsset(context, input.assetId, action)
  await runtime.kernel.requireAssetAccess(context, asset, action, true)
  const link = await context.assetStore.versionLinkByPlatformId(
    input.versionId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!link || link.assetId !== asset.id) {
    runtime.fail(
      action,
      context,
      { assetId: asset.id, versionId: input.versionId },
      {
        code: 'REMAKE_SOURCE_NOT_FOUND',
        message: '参考片源版本不存在或无权访问',
        status: 404,
        reason: 'source_version_not_found',
      },
    )
  }
  const contentType = normalizedContentType(link.contentType)
  const source: ImportSource = { asset, link, contentType }
  if (!contentType.startsWith('video/')) {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_SOURCE_NOT_VIDEO',
      message: '仅视频素材可作为参考片',
      status: 422,
      reason: 'source_not_video',
    })
  }
  await requireReadyPlatformVersion(runtime, action, context, source)
  return source
}

function validTransferGrant(grant: ReadGrant, link: VersionLinkRecord): boolean {
  return (
    grant.purpose === 'transfer' &&
    grant.versionId === link.platformVersionId &&
    grant.method === 'GET' &&
    validHttpsUrl(grant.url) &&
    validDateText(grant.expiresAt)
  )
}

async function issueImportGrant(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
): Promise<ReadGrant> {
  const caller = runtime.kernel.caller(context)
  const grant = await context.platform.issueReadGrant(caller, source.link.platformVersionId, 'transfer')
  if (!validTransferGrant(grant, source.link)) {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_PLATFORM_GRANT_INVALID',
      message: '中台读取授权异常，未生成依据',
      status: 502,
      reason: 'platform_grant_invalid',
    })
  }
  return grant
}

function buildProbeRequest(
  runtime: RemakeRuntime,
  context: AssetContext,
  source: ImportSource,
  grant: ReadGrant,
): ProbeRequestV3 {
  const traceId = currentTraceId() ?? randomUUID()
  return {
    contractVersion: '0.3.0',
    context: runtime.platformContext(context, traceId),
    assetVersionId: source.link.platformVersionId,
    source: {
      role: 'source',
      url: grant.url,
      expiresAt: grant.expiresAt,
      sha256: source.link.sha256,
      byteSize: source.link.byteSize,
      objectVersion: source.link.platformVersionId,
    },
  }
}

async function requestSourceProbe(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
  request: ProbeRequestV3,
): Promise<unknown> {
  const outcome = await runtime.mediaClient(runtime.kernel.caller(context)).probeMediaV3(request)
  if (outcome.kind !== 'found') {
    const rejected =
      outcome.status !== null && outcome.status >= 400 && outcome.status < 500 && outcome.status !== 429
    runtime.fail(
      action,
      context,
      { ...sourceFields(source), platformStatus: outcome.status },
      rejected
        ? {
            code: 'REMAKE_SOURCE_PROBE_REJECTED',
            message: '参考片探测被中台拒绝，未生成依据',
            status: 422,
            reason: 'platform_probe_rejected',
          }
        : {
            code: 'REMAKE_PROBE_UNAVAILABLE',
            message: '参考片探测服务不可用，请稍后重试',
            status: 503,
            reason: 'platform_probe_unavailable',
          },
    )
  }
  return outcome.value
}

function validateImportProbe(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
  value: unknown,
): ProbeResultV3 {
  const checked = validateRemakeProbe(value, {
    sourceVersionId: source.link.platformVersionId,
    sourceObjectVersion: source.link.platformVersionId,
  })
  if (!checked.ok) {
    runtime.fail(action, context, sourceFields(source), {
      code: checked.code,
      message:
        checked.code === 'REMAKE_SOURCE_INDETERMINATE'
          ? '参考片结束位置未确认，未生成依据'
          : '参考片探测结果异常，未生成依据',
      status: checked.status,
      reason: checked.reason,
    })
  }
  return checked.probe
}

async function probeImportSource(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
  grant: ReadGrant,
): Promise<ProbeResultV3> {
  const request = buildProbeRequest(runtime, context, source, grant)
  const value = await requestSourceProbe(runtime, action, context, source, request)
  return validateImportProbe(runtime, action, context, source, value)
}

async function persistImportedReference(
  store: RemakeStore,
  context: AssetContext,
  scope: RemakeScope,
  source: ImportSource,
  probe: ProbeResultV3,
) {
  const now = new Date().toISOString()
  return store.createReference({
    id: `rr_${randomUUID()}`,
    ...scope,
    assetId: source.asset.id,
    sourceVersionId: source.link.platformVersionId,
    sourceObjectVersion: source.link.platformVersionId,
    sha256: source.link.sha256,
    byteSize: source.link.byteSize,
    contentType: source.contentType,
    fileName: source.link.fileName,
    probe,
    createdByUserId: context.userId,
    createdAt: now,
  })
}

export async function importRemakeReference(
  runtime: RemakeRuntime,
  route: RemakeRoute,
  body: unknown,
): Promise<AccessResult> {
  const action = 'import_remake_reference'
  const context = await runtime.contextOf(route, action, true)
  const input = runtime.kernel.parseBody(parseRemakeImportBody(body), context, action)
  const store = await runtime.database.store()
  const scope = scopeOf(context)
  const existing = await store.findReferenceBySource(scope, input.assetId, input.versionId)
  if (existing) {
    runtime.audit(action, context, {
      referenceId: existing.id,
      assetId: existing.assetId,
      sourceVersionId: existing.sourceVersionId,
      replayed: true,
    })
    return { status: 200, body: { status: 'ok', replayed: true, reference: referenceView(existing) } }
  }
  const source = await resolveImportSource(runtime, action, context, input)
  const grant = await issueImportGrant(runtime, action, context, source)
  const probe = await probeImportSource(runtime, action, context, source, grant)
  const created = await persistImportedReference(store, context, scope, source, probe)
  runtime.audit(action, context, {
    referenceId: created.record.id,
    assetId: created.record.assetId,
    sourceVersionId: created.record.sourceVersionId,
    sourceObjectVersion: created.record.sourceObjectVersion,
    replayed: !created.created,
  })
  return {
    status: created.created ? 201 : 200,
    body: {
      status: 'ok',
      replayed: !created.created,
      reference: referenceView(created.record),
    },
  }
}
