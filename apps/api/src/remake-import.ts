import { randomUUID } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { AssetContext } from './asset-kernel.js'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import { normalizedContentType } from './asset-views.js'
import type { ProbeResultV3 } from './mp-003-contract.js'
import { probeMediaSource, type MediaPrimitiveFailure } from './media-primitives.js'
import { currentTraceId } from './observability-context.js'
import { parseRemakeImportBody, type RemakeImportInput } from './remake-domain.js'
import type { RemakeRoute, RemakeRuntime } from './remake-runtime.js'
import type { RemakeScope, RemakeStore } from './remake-store.js'
import { referenceView, scopeOf } from './remake-views.js'

type ImportSource = {
  readonly asset: AssetRecord
  readonly link: VersionLinkRecord
  readonly contentType: string
}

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

function probeUnavailable(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
  fields: Readonly<Record<string, unknown>> = {},
): never {
  runtime.fail(
    action,
    context,
    { ...sourceFields(source), ...fields },
    {
      code: 'REMAKE_PROBE_UNAVAILABLE',
      message: '参考片探测服务不可用，请稍后重试',
      status: 503,
      reason: 'platform_probe_unavailable',
    },
  )
}

function importProbeFailure(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
  failure: MediaPrimitiveFailure,
): never {
  if (failure.code === 'MEDIA_GRANT_INVALID') {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_PLATFORM_GRANT_INVALID',
      message: '中台读取授权异常，未生成依据',
      status: 502,
      reason: 'platform_grant_invalid',
    })
  }
  const rejected =
    failure.code === 'MEDIA_PROBE_REJECTED' &&
    failure.status !== null &&
    failure.status >= 400 &&
    failure.status < 500 &&
    failure.status !== 429
  if (rejected) {
    runtime.fail(
      action,
      context,
      { ...sourceFields(source), platformStatus: failure.status },
      {
        code: 'REMAKE_SOURCE_PROBE_REJECTED',
        message: '参考片探测被中台拒绝，未生成依据',
        status: 422,
        reason: 'platform_probe_rejected',
      },
    )
  }
  if (failure.code === 'MEDIA_PROBE_INDETERMINATE') {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_SOURCE_INDETERMINATE',
      message: '参考片结束位置未确认，未生成依据',
      status: 422,
      reason: failure.reason,
    })
  }
  if (failure.code === 'MEDIA_PROBE_MISMATCH') {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_SOURCE_PROBE_MISMATCH',
      message: '参考片探测结果异常，未生成依据',
      status: 422,
      reason: failure.reason,
    })
  }
  if (failure.code === 'MEDIA_PROBE_INVALID') {
    runtime.fail(action, context, sourceFields(source), {
      code: 'REMAKE_SOURCE_PROBE_INVALID',
      message: '参考片探测结果异常，未生成依据',
      status: 422,
      reason: failure.reason,
    })
  }
  probeUnavailable(runtime, action, context, source, { platformStatus: failure.status })
}

async function probeImportSource(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  source: ImportSource,
): Promise<ProbeResultV3> {
  const caller = runtime.kernel.caller(context)
  const traceId = currentTraceId() ?? randomUUID()
  const result = await probeMediaSource({
    platform: context.platform,
    media: runtime.mediaClient(caller),
    caller,
    context: runtime.platformContext(context, traceId),
    source: {
      assetVersionId: source.link.platformVersionId,
      ownerNamespace: caller.ownerNamespace,
      sha256: source.link.sha256,
      byteSize: source.link.byteSize,
      objectVersion: source.link.platformVersionId,
    },
    purpose: 'transfer',
    requireHttpsGrant: true,
    requireEndConfirmed: true,
  })
  if (result.kind === 'error') importProbeFailure(runtime, action, context, source, result)
  return result.probe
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
  const probe = await probeImportSource(runtime, action, context, source)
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
