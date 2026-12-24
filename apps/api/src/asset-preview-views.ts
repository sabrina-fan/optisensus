import { accessFail } from './access-policy.js'
import type { PreviewCacheEntry, PreviewProxy } from './asset-preview-cache.js'
import type { EnsureOutcome } from './asset-preview-generate.js'
import { previewCoverageDetail, previewSecondsText, type PreviewMapSuccess } from './asset-preview-map.js'
import type { PreviewRun } from './asset-preview-runtime.js'
import type { ProbeResultV3 } from './mp-003-contract.js'

const EXPORT_MESSAGE = '正式导出只读取原版本，代理仅用于浏览器预览。'

function sourceProbeView(probe: ProbeResultV3): Record<string, unknown> {
  return {
    assetVersionId: probe.assetVersionId,
    sourceObjectVersion: probe.sourceObjectVersion,
    width: probe.width,
    height: probe.height,
    codedWidth: probe.codedWidth,
    codedHeight: probe.codedHeight,
    rotation: probe.rotation,
    firstPts: probe.firstPts,
    durationPts: probe.durationPts,
    timeBaseNumerator: probe.timeBaseNumerator,
    timeBaseDenominator: probe.timeBaseDenominator,
    frameRateNumerator: probe.frameRateNumerator,
    frameRateDenominator: probe.frameRateDenominator,
    endConfirmed: probe.endConfirmed,
    ...(probe.endReason === undefined ? {} : { endReason: probe.endReason }),
    hasAudio: probe.hasAudio,
    videoCodec: probe.videoCodec,
    ...(probe.audioCodec === undefined ? {} : { audioCodec: probe.audioCodec }),
    formatName: probe.formatName,
    durationSeconds: previewSecondsText(
      probe.durationPts,
      probe.timeBaseNumerator,
      probe.timeBaseDenominator,
    ),
  }
}

function proxyView(proxy: PreviewProxy): Record<string, unknown> {
  return {
    versionId: proxy.versionId,
    sha256: proxy.sha256,
    byteSize: proxy.byteSize,
    contentType: proxy.contentType,
    width: proxy.width,
    height: proxy.height,
    durationPts: proxy.durationPts,
    timeBaseNumerator: proxy.timeBaseNumerator,
    timeBaseDenominator: proxy.timeBaseDenominator,
    durationSeconds: previewSecondsText(
      proxy.durationPts,
      proxy.timeBaseNumerator,
      proxy.timeBaseDenominator,
    ),
  }
}

function exportView(run: PreviewRun, proxyVersionId?: string): Record<string, unknown> {
  return {
    usesOriginal: true,
    sourceVersionId: run.link.platformVersionId,
    ...(proxyVersionId === undefined ? {} : { proxyVersionId }),
    message: EXPORT_MESSAGE,
  }
}

async function playbackGrantOf(run: PreviewRun, entry: PreviewCacheEntry): Promise<Record<string, unknown>> {
  if (entry.proxyVersionId === undefined) {
    accessFail('PREVIEW_STATE_INVALID', '预览缓存状态异常，请重试', 409, 'preview_proxy_missing')
  }
  const grant = await run.platform.issueReadGrant(run.caller, entry.proxyVersionId, 'preview')
  const valid =
    grant.url.length > 0 &&
    grant.method === 'GET' &&
    grant.expiresAt.length > 0 &&
    grant.versionId === entry.proxyVersionId
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'preview_playback_grant_invalid')
  }
  return {
    url: grant.url,
    method: grant.method,
    expiresAt: grant.expiresAt,
    purpose: grant.purpose,
  }
}

function pendingView(run: PreviewRun, entry: PreviewCacheEntry): Record<string, unknown> {
  return {
    status: 'pending',
    preview: {
      state: 'pending',
      assetId: run.link.assetId,
      sourceVersionId: run.link.platformVersionId,
      recipe: entry.recipe,
      source: sourceProbeView(entry.sourceProbe),
      lease: null,
      cache: { state: 'pending', hit: false, scopeHash: entry.scopeHash },
      export: exportView(run),
    },
  }
}

function readyView(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  hit: boolean,
  playback: Record<string, unknown>,
): Record<string, unknown> {
  const proxy = entry.proxy
  if (proxy === undefined) {
    accessFail('PREVIEW_STATE_INVALID', '预览缓存状态异常，请重试', 409, 'preview_proxy_missing')
  }
  const coverage = previewCoverageDetail(entry.sourceProbe, proxy)
  return {
    status: 'ok',
    preview: {
      state: 'ready',
      assetId: run.link.assetId,
      sourceVersionId: run.link.platformVersionId,
      recipe: entry.recipe,
      source: sourceProbeView(entry.sourceProbe),
      proxy: proxyView(proxy),
      playback,
      lease: entry.lease ?? null,
      cache: {
        state: 'ready',
        hit,
        scopeHash: entry.scopeHash,
        expiresAt: entry.expiresAt,
      },
      coverage: {
        sourceSeconds: coverage.sourceSeconds,
        proxySeconds: coverage.proxySeconds,
        gaps: coverage.gaps,
        warnings: coverage.warnings,
      },
      export: exportView(run, entry.proxyVersionId),
    },
  }
}

export async function ensurePreviewView(
  run: PreviewRun,
  outcome: EnsureOutcome,
): Promise<Record<string, unknown>> {
  if (outcome.pending) return pendingView(run, outcome.entry)
  const playback = await playbackGrantOf(run, outcome.entry)
  return readyView(run, outcome.entry, outcome.hit, playback)
}

export function mapSuccessView(
  run: PreviewRun,
  entry: PreviewCacheEntry,
  result: PreviewMapSuccess,
): Record<string, unknown> {
  if (entry.proxy === undefined) {
    accessFail('PREVIEW_STATE_INVALID', '预览缓存状态异常，请重试', 409, 'preview_proxy_missing')
  }
  return {
    status: 'ok',
    mapping: {
      requestedSeconds: result.mapping.requestedSeconds,
      pointSeconds: result.mapping.pointSeconds,
      durationSeconds: result.mapping.durationSeconds,
      timeBase: result.mapping.timeBase,
      selection: result.mapping.selection,
      geometry: result.mapping.geometry,
      gaps: result.gaps,
      warnings: result.warnings,
      source: sourceProbeView(entry.sourceProbe),
      proxy: proxyView(entry.proxy),
      export: exportView(run, entry.proxyVersionId),
    },
  }
}
