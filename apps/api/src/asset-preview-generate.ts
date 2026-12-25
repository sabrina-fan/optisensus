import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.js'
import {
  previewHolderId,
  previewIdempotencyKey,
  previewLeaseFor,
  type PreviewCacheEntry,
  type PreviewProxy,
} from './asset-preview-cache.js'
import {
  issuePreviewWriteGrant,
  normalizeProxyContentType,
  pollTranscode,
  probePreviewSource,
  proxyOutputOf,
  sourceReadGrant,
  submitTranscode,
  transcodeRequestFor,
  type PreviewWriteGrant,
  type SubmissionOutcome,
} from './asset-preview-platform.js'
import { previewPolicyFingerprint, previewEntryMatchesPolicy } from './asset-preview-cache-policy.js'
import { previewRecipeFor, type PreviewRecipe } from './asset-preview-recipe.js'
import type { PreviewRun } from './asset-preview-runtime.js'
import { completePlatformWrite } from './asset-preview-write-platform.js'
import { withPreviewLock } from './asset-preview-runtime.js'
import type { ExecutionV3, ProbeResultV3, TranscodeJobRequestV3 } from './mp-003-contract.js'
import type { MediaCaller } from './mp-003-client.js'

const DEFAULT_SUBMISSIONS = 2

function mediaCallerOf(run: PreviewRun): MediaCaller {
  return {
    ownerNamespace: run.caller.ownerNamespace,
    actorId: run.caller.actorId,
    traceId: run.mediaContext.traceId,
  }
}

export type EnsureOutcome = {
  readonly entry: PreviewCacheEntry
  readonly hit: boolean
  readonly pending: boolean
}

type Polled = Awaited<ReturnType<typeof pollTranscode>>

function iso(now: number): string {
  return new Date(now).toISOString()
}

function expiry(now: number, ttlSeconds: number): string {
  return iso(now + ttlSeconds * 1000)
}

function grantFields(grant: PreviewWriteGrant): NonNullable<PreviewCacheEntry['writeGrant']> {
  return {
    url: grant.url,
    expiresAt: grant.expiresAt,
    maxBytes: grant.maxBytes,
    contentType: 'video/mp4',
  }
}

function nextKey(
  run: PreviewRun,
  recipeId: string,
  attempt: number,
  policyFingerprint: string,
  generation: string,
): string {
  return previewIdempotencyKey({
    scopeHash: run.scopeHash,
    sourceSha256: run.link.sha256,
    recipeId,
    attempt,
    policyFingerprint,
    generation,
  })
}

function policyFingerprintOf(run: PreviewRun, probe: ProbeResultV3, recipe: PreviewRecipe): string {
  return previewPolicyFingerprint({
    scope: run.policyScope,
    source: run.source,
    recipe,
    probe,
  })
}

function entryMatches(run: PreviewRun, entry: PreviewCacheEntry): boolean {
  return previewEntryMatchesPolicy({
    scope: run.policyScope,
    source: run.source,
    maxBytes: run.config.maxBytes,
    entry,
  })
}

async function releaseStalePreview(run: PreviewRun, entry: PreviewCacheEntry): Promise<void> {
  if (entry.proxyVersionId === undefined || entry.proxyVersionId === run.link.platformVersionId) return
  await run.platform.releaseHold(run.caller, entry.proxyVersionId, entry.holdHolderId).catch(() => undefined)
}

function initialEntry(
  run: PreviewRun,
  probe: ProbeResultV3,
  recipe: PreviewRecipe,
  grant: PreviewWriteGrant,
  now: number,
): PreviewCacheEntry {
  const policyFingerprint = policyFingerprintOf(run, probe, recipe)
  const idempotencyGeneration = randomUUID()
  return {
    schemaVersion: 1,
    scopeHash: run.scopeHash,
    sourceSha256: run.link.sha256,
    sourceVersionId: run.link.platformVersionId,
    policyFingerprint,
    idempotencyGeneration,
    recipeId: recipe.id,
    recipe,
    sourceProbe: probe,
    state: 'pending',
    attempt: 1,
    idempotencyKey: nextKey(run, recipe.id, 1, policyFingerprint, idempotencyGeneration),
    writeId: grant.writeId,
    writeGrant: grantFields(grant),
    holdHolderId: previewHolderId(run.scopeHash, run.link.sha256),
    createdAt: iso(now),
    updatedAt: iso(now),
    expiresAt: expiry(now, run.config.cacheTtlSeconds),
  }
}

async function prepareNextAttempt(run: PreviewRun, entry: PreviewCacheEntry): Promise<PreviewCacheEntry> {
  const attempt = entry.attempt + 1
  const grant = await issuePreviewWriteGrant(run.platform, run.caller, entry.recipe)
  const now = Date.now()
  const policyFingerprint = policyFingerprintOf(run, entry.sourceProbe, entry.recipe)
  const idempotencyGeneration = entry.idempotencyGeneration ?? randomUUID()
  const next: PreviewCacheEntry = {
    schemaVersion: 1,
    scopeHash: entry.scopeHash,
    sourceSha256: entry.sourceSha256,
    ...(entry.sourceVersionId === undefined ? {} : { sourceVersionId: entry.sourceVersionId }),
    policyFingerprint,
    idempotencyGeneration,
    recipeId: entry.recipeId,
    recipe: entry.recipe,
    sourceProbe: entry.sourceProbe,
    state: 'pending',
    attempt,
    idempotencyKey: nextKey(run, entry.recipeId, attempt, policyFingerprint, idempotencyGeneration),
    writeId: grant.writeId,
    writeGrant: grantFields(grant),
    holdHolderId: entry.holdHolderId,
    createdAt: entry.createdAt,
    updatedAt: iso(now),
    expiresAt: expiry(now, run.config.cacheTtlSeconds),
  }
  await run.store.write(next)
  return next
}

async function requestOf(run: PreviewRun, entry: PreviewCacheEntry): Promise<TranscodeJobRequestV3> {
  if (entry.writeId === undefined || entry.writeGrant === undefined) {
    accessFail('PREVIEW_STATE_INVALID', '预览缓存状态异常，请重试', 409, 'preview_entry_incomplete')
  }
  const readGrant = await sourceReadGrant(run.platform, run.caller, run.link)
  return transcodeRequestFor({
    context: run.mediaContext,
    link: run.link,
    readGrant,
    writeGrant: entry.writeGrant,
    recipe: entry.recipe,
    idempotencyKey: entry.idempotencyKey,
  })
}

function proxyOf(
  versionId: string,
  output: ReturnType<typeof proxyOutputOf>,
  contentType: string,
): PreviewProxy {
  return {
    versionId,
    sha256: output.sha256,
    byteSize: output.byteSize,
    contentType,
    durationPts: output.durationPts,
    timeBaseNumerator: output.timeBaseNumerator,
    timeBaseDenominator: output.timeBaseDenominator,
    width: output.width,
    height: output.height,
  }
}

function buildReady(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  versionId: string,
  proxy: PreviewProxy,
  now: number,
): PreviewCacheEntry {
  return {
    schemaVersion: 1,
    scopeHash: entry.scopeHash,
    sourceSha256: entry.sourceSha256,
    ...(entry.sourceVersionId === undefined ? {} : { sourceVersionId: entry.sourceVersionId }),
    ...(entry.policyFingerprint === undefined ? {} : { policyFingerprint: entry.policyFingerprint }),
    ...(entry.idempotencyGeneration === undefined
      ? {}
      : { idempotencyGeneration: entry.idempotencyGeneration }),
    recipeId: entry.recipeId,
    recipe: entry.recipe,
    sourceProbe: entry.sourceProbe,
    state: 'ready',
    attempt: entry.attempt,
    idempotencyKey: entry.idempotencyKey,
    ...(entry.executionId === undefined ? {} : { executionId: entry.executionId }),
    proxyVersionId: versionId,
    proxy,
    holdHolderId: entry.holdHolderId,
    createdAt: entry.createdAt,
    updatedAt: iso(now),
    expiresAt: expiry(now, run.config.cacheTtlSeconds),
    lease: previewLeaseFor(now, run.config.leaseTtlSeconds),
  }
}

async function finalizeReady(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  request: TranscodeJobRequestV3,
  execution: ExecutionV3,
): Promise<PreviewCacheEntry> {
  const output = proxyOutputOf(execution, request, entry.recipe)
  if (entry.writeId === undefined) {
    accessFail('PREVIEW_STATE_INVALID', '预览缓存状态异常，请重试', 409, 'preview_write_missing')
  }
  const completed = await completePlatformWrite(run.platform, run.caller, entry.writeId, {
    sha256: output.sha256,
    fileName: `preview-${entry.recipeId.replaceAll(/[^A-Za-z0-9._-]/gu, '_')}.mp4`,
  })
  const version = completed.version
  const contentType = normalizeProxyContentType(version.contentType)
  const validVersion =
    version.versionId.length > 0 &&
    version.sha256 === output.sha256 &&
    version.byteSize === output.byteSize &&
    contentType === 'video/mp4'
  if (!validVersion) {
    accessFail('PREVIEW_OUTPUT_INVALID', '代理版本校验失败，请重试', 502, 'proxy_version_mismatch')
  }
  await run.platform.acquireHold(run.caller, version.versionId, entry.holdHolderId)
  const ready = buildReady(
    run,
    entry,
    version.versionId,
    proxyOf(version.versionId, output, contentType),
    Date.now(),
  )
  await run.store.write(ready)
  return ready
}

function pollFailure(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  polled: Polled,
): EnsureOutcome | Promise<EnsureOutcome> {
  if (polled.kind === 'timeout') return { entry, hit: false, pending: true }
  if (polled.kind !== 'error') return { entry, hit: false, pending: true }
  if (polled.retryable) return { entry, hit: false, pending: true }
  if (polled.code === 'EXECUTION_NOT_FOUND') {
    return prepareNextAttempt(run, entry).then((next) => submitAttempt(run, next, 1))
  }
  return accessFail('PREVIEW_TRANSCODE_FAILED', '预览代理生成失败，请稍后重试', 502, polled.code)
}

async function handleExecution(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  request: TranscodeJobRequestV3,
  execution: ExecutionV3,
  retriesLeft: number,
): Promise<EnsureOutcome> {
  if (execution.status === 'succeeded') {
    const ready = await finalizeReady(run, entry, request, execution)
    return { entry: ready, hit: false, pending: false }
  }
  const next = await prepareNextAttempt(run, entry)
  const retryable = execution.status !== 'failed' || execution.error?.retryable !== false
  if (!retryable || retriesLeft <= 0) {
    accessFail(
      'PREVIEW_TRANSCODE_FAILED',
      '预览代理生成失败，请稍后重试',
      502,
      execution.error?.code ?? execution.status,
    )
  }
  return submitAttempt(run, next, retriesLeft - 1)
}

async function rejectedSubmission(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  submission: Extract<SubmissionOutcome, { kind: 'rejected' }>,
  retriesLeft: number,
): Promise<EnsureOutcome> {
  if (submission.retryable) {
    accessFail('PREVIEW_BUSY', '预览服务繁忙，请稍后重试', 503, submission.code)
  }
  if (submission.conflict && retriesLeft > 0) {
    const next = await prepareNextAttempt(run, entry)
    return submitAttempt(run, next, retriesLeft - 1)
  }
  return accessFail('PREVIEW_TRANSCODE_REJECTED', '平台拒绝预览代理请求', 502, submission.code)
}

async function pollAfterSubmit(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  request: TranscodeJobRequestV3,
  retriesLeft: number,
): Promise<EnsureOutcome> {
  const executionId = entry.executionId
  if (executionId === undefined) return { entry, hit: false, pending: true }
  const polled = await pollTranscode(run.media, {
    executionId,
    caller: mediaCallerOf(run),
    tenantId: run.kernel.mediaTenantId(),
    waitMs: run.config.waitMs,
  })
  if (polled.kind === 'terminal') {
    return handleExecution(run, entry, request, polled.execution, retriesLeft)
  }
  return pollFailure(run, entry, polled)
}

async function submitAttempt(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  retriesLeft: number,
): Promise<EnsureOutcome> {
  const grant = entry.writeGrant
  if (entry.writeId === undefined || grant === undefined || Date.parse(grant.expiresAt) <= Date.now()) {
    const refreshed = await prepareNextAttempt(run, entry)
    return submitAttempt(run, refreshed, retriesLeft)
  }
  const request = await requestOf(run, entry)
  const submission = await submitTranscode(run.media, request)
  if (submission.kind === 'ambiguous') return { entry, hit: false, pending: true }
  if (submission.kind === 'rejected') return rejectedSubmission(run, entry, submission, retriesLeft)
  const updated: PreviewCacheEntry = {
    ...entry,
    executionId: submission.executionId,
    updatedAt: iso(Date.now()),
  }
  await run.store.write(updated)
  return pollAfterSubmit(run, updated, request, retriesLeft)
}

async function resumePending(run: PreviewRun, entry: PreviewCacheEntry): Promise<EnsureOutcome> {
  if (entry.executionId === undefined) return submitAttempt(run, entry, DEFAULT_SUBMISSIONS - 1)
  const request = await requestOf(run, entry)
  const polled = await pollTranscode(run.media, {
    executionId: entry.executionId,
    caller: mediaCallerOf(run),
    tenantId: run.kernel.mediaTenantId(),
    waitMs: run.config.waitMs,
  })
  if (polled.kind === 'terminal') {
    return handleExecution(run, entry, request, polled.execution, DEFAULT_SUBMISSIONS - 1)
  }
  return pollFailure(run, entry, polled)
}

async function renewReadyLease(run: PreviewRun, entry: PreviewCacheEntry): Promise<PreviewCacheEntry> {
  const now = Date.now()
  const leased: PreviewCacheEntry = {
    ...entry,
    updatedAt: iso(now),
    expiresAt: expiry(now, run.config.cacheTtlSeconds),
    lease: previewLeaseFor(now, run.config.leaseTtlSeconds),
  }
  await run.store.write(leased)
  return leased
}

async function createFresh(run: PreviewRun): Promise<EnsureOutcome> {
  const probed = await probePreviewSource(run.platform, run.media, run.caller, run.link, run.mediaContext)
  const recipe = previewRecipeFor(probed.probe, probed.geometry, run.config.maxBytes)
  const grant = await issuePreviewWriteGrant(run.platform, run.caller, recipe)
  const entry = initialEntry(run, probed.probe, recipe, grant, Date.now())
  await run.store.write(entry)
  return submitAttempt(run, entry, DEFAULT_SUBMISSIONS - 1)
}

export async function ensurePreview(run: PreviewRun): Promise<EnsureOutcome> {
  return withPreviewLock(run, async () => {
    const existing = await run.store.read(run.scopeHash, run.link.sha256)
    if (existing !== undefined && entryMatches(run, existing)) {
      if (existing.state === 'ready' && existing.proxy !== undefined) {
        return { entry: await renewReadyLease(run, existing), hit: true, pending: false }
      }
      return resumePending(run, existing)
    }
    if (existing !== undefined) await releaseStalePreview(run, existing)
    return createFresh(run)
  })
}
