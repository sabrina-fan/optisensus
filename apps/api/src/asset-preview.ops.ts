import { accessFail, type AccessResult } from './access-policy.js'
import { assetVersionTarget } from './asset-grant.ops.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { cleanupEligibility, type CleanupEligibility, type PreviewCacheEntry } from './asset-preview-cache.js'
import { previewEntryMatchesPolicy } from './asset-preview-cache-policy.js'
import { ensurePreview } from './asset-preview-generate.js'
import { mapPreviewToSource } from './asset-preview-map.js'
import { parsePreviewEmptyBody, parsePreviewLeaseBody, parsePreviewMapBody } from './asset-preview-policy.js'
import { previewRunOf, withPreviewLock, type PreviewRun } from './asset-preview-runtime.js'
import { ensurePreviewView, mapSuccessView } from './asset-preview-views.js'
import type { AssetRoute } from './asset-views.js'

const ensureAction = 'ensure_asset_preview'
const mapAction = 'map_asset_preview_time'
const leaseAction = 'release_asset_preview_lease'
const cleanupAction = 'cleanup_asset_preview'

function auditPreview(
  kernel: AssetKernel,
  context: AssetContext,
  action: string,
  outcome: string,
  fields: Record<string, unknown>,
): void {
  kernel.guard.log('assets.audit', {
    outcome,
    action,
    ...kernel.logFields(context, context.project.id),
    ...fields,
  })
}

export async function ensurePreviewProxy(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  versionId: string,
  body: unknown,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, ensureAction)
  kernel.parseBody(parsePreviewEmptyBody(body), context, ensureAction)
  kernel.requireWrite(context, ensureAction)
  const { link } = await assetVersionTarget(kernel, context, assetId, versionId, ensureAction)
  const run = previewRunOf(kernel, context, link)
  const outcome = await ensurePreview(run)
  const view = await ensurePreviewView(run, outcome)
  auditPreview(kernel, context, ensureAction, 'ok', {
    assetId,
    versionId: link.platformVersionId,
    state: outcome.pending ? 'pending' : 'ready',
    hit: outcome.hit,
    scopeHash: run.scopeHash,
  })
  return { status: outcome.pending ? 202 : 200, body: view }
}

function mapFailureBody(
  mapped: Extract<ReturnType<typeof mapPreviewToSource>, { readonly ok: false }>,
): Record<string, unknown> {
  return {
    code: mapped.code,
    message: mapped.prompt,
    prompt: mapped.prompt,
    reason: mapped.reason,
    ...(mapped.gap === undefined ? {} : { gap: mapped.gap }),
  }
}

export async function mapPreviewTimeOp(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  versionId: string,
  body: unknown,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, mapAction)
  const input = kernel.parseBody(parsePreviewMapBody(body), context, mapAction)
  const { link } = await assetVersionTarget(kernel, context, assetId, versionId, mapAction)
  const run = previewRunOf(kernel, context, link)
  const entry = await run.store.read(run.scopeHash, run.link.sha256)
  const current =
    entry !== undefined &&
    previewEntryMatchesPolicy({
      scope: run.policyScope,
      source: run.source,
      maxBytes: run.config.maxBytes,
      entry,
    })
  if (!entry || !current || entry.state !== 'ready' || entry.proxy === undefined) {
    accessFail('PREVIEW_NOT_READY', '预览代理尚未生成，请先请求预览代理。', 409, 'preview_not_ready')
  }
  const mapped = mapPreviewToSource(entry.sourceProbe, entry.proxy, input.seconds)
  if (!mapped.ok) {
    auditPreview(kernel, context, mapAction, 'rejected', {
      assetId,
      versionId: link.platformVersionId,
      code: mapped.code,
    })
    return { status: mapped.status, body: mapFailureBody(mapped) }
  }
  auditPreview(kernel, context, mapAction, 'ok', {
    assetId,
    versionId: link.platformVersionId,
    pointSeconds: mapped.mapping.pointSeconds,
  })
  return { status: 200, body: mapSuccessView(run, entry, mapped) }
}

type LeaseOutcome = {
  readonly kind: 'absent' | 'no_lease' | 'released'
  readonly entry?: PreviewCacheEntry
}

function releaseLeaseOf(entry: PreviewCacheEntry): PreviewCacheEntry {
  const updated: PreviewCacheEntry = { ...entry, updatedAt: new Date().toISOString() }
  delete updated.lease
  return updated
}

async function releasePreviewLeaseIn(run: PreviewRun, leaseId: string | undefined): Promise<LeaseOutcome> {
  return withPreviewLock(run, async () => {
    const entry = await run.store.read(run.scopeHash, run.link.sha256)
    if (!entry) return { kind: 'absent' }
    const lease = entry.lease
    if (lease === undefined) return { kind: 'no_lease', entry }
    if (leaseId !== undefined && lease.id !== leaseId) {
      accessFail('PREVIEW_LEASE_MISMATCH', '预览租约不匹配', 409, 'preview_lease_mismatch')
    }
    const updated = releaseLeaseOf(entry)
    await run.store.write(updated)
    return { kind: 'released', entry: updated }
  })
}

export async function releasePreviewLease(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  versionId: string,
  body: unknown,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, leaseAction)
  const input = kernel.parseBody(parsePreviewLeaseBody(body), context, leaseAction)
  const { link } = await assetVersionTarget(kernel, context, assetId, versionId, leaseAction)
  const run = previewRunOf(kernel, context, link)
  const outcome = await releasePreviewLeaseIn(run, input.leaseId)
  const released = outcome.kind === 'released'
  auditPreview(kernel, context, leaseAction, 'ok', {
    assetId,
    versionId: link.platformVersionId,
    released,
    reason: outcome.kind,
  })
  return {
    status: 200,
    body: {
      status: 'ok',
      released,
      reason: outcome.kind,
      lease: outcome.entry?.lease ?? null,
      cache: {
        state: outcome.entry?.state ?? 'absent',
        scopeHash: run.scopeHash,
        ...(outcome.entry === undefined ? {} : { expiresAt: outcome.entry.expiresAt }),
      },
    },
  }
}

type CleanupResult = Record<string, unknown> & { readonly outcome: string }

function skippedCleanup(eligibility: Extract<CleanupEligibility, { cleanup: false }>): CleanupResult {
  return {
    outcome: 'skipped',
    reason: eligibility.reason,
    ...(eligibility.leaseExpiresAt === undefined ? {} : { leaseExpiresAt: eligibility.leaseExpiresAt }),
    ...(eligibility.expiresAt === undefined ? {} : { expiresAt: eligibility.expiresAt }),
  }
}

async function cleanupIn(run: PreviewRun): Promise<CleanupResult> {
  return withPreviewLock(run, async () => {
    const entry = await run.store.read(run.scopeHash, run.link.sha256)
    if (!entry) return { outcome: 'absent' }
    const eligibility = cleanupEligibility(entry, Date.now())
    if (!eligibility.cleanup) return skippedCleanup(eligibility)
    if (entry.proxyVersionId !== undefined) {
      if (entry.proxyVersionId === run.link.platformVersionId) {
        accessFail(
          'PREVIEW_CLEANUP_REFUSED',
          '代理版本与原版本冲突，已拒绝清理。',
          409,
          'proxy_equals_source',
        )
      }
      await run.platform.releaseHold(run.caller, entry.proxyVersionId, entry.holdHolderId)
    }
    await run.store.remove(run.scopeHash, run.link.sha256)
    return {
      outcome: 'removed',
      ...(entry.proxyVersionId === undefined ? {} : { proxyVersionId: entry.proxyVersionId }),
    }
  })
}

export async function cleanupPreviewProxy(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  versionId: string,
  body: unknown,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, cleanupAction)
  kernel.parseBody(parsePreviewEmptyBody(body), context, cleanupAction)
  kernel.requireWrite(context, cleanupAction)
  const { link } = await assetVersionTarget(kernel, context, assetId, versionId, cleanupAction)
  const run = previewRunOf(kernel, context, link)
  const cleanup = await cleanupIn(run)
  auditPreview(kernel, context, cleanupAction, 'ok', {
    assetId,
    versionId: link.platformVersionId,
    cleanup: cleanup.outcome,
    reason: cleanup.reason,
  })
  return { status: 200, body: { status: 'ok', cleanup, scopeHash: run.scopeHash } }
}
