type PreviewRecipe = {
  id: string
  width: number
  height: number
  fps: number
  fit: string
}

export type PreviewSourceInfo = {
  assetVersionId: string
  width: number
  height: number
  codedWidth: number
  codedHeight: number
  rotation: number
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameRateNumerator: number
  frameRateDenominator: number
  endConfirmed: boolean
  endReason?: string
  durationSeconds: string
}

export type PreviewProxyInfo = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  width: number
  height: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  durationSeconds: string
}

export type PreviewGap = {
  kind: 'missing_frames'
  startSeconds: string
  endSeconds: string
  prompt: string
}

type PreviewWarning = {
  code: string
  message: string
}

type PreviewLease = {
  id: string
  expiresAt: string
}

export type PreviewCoverage = {
  sourceSeconds: string
  proxySeconds: string
  gaps: PreviewGap[]
  warnings: PreviewWarning[]
}

type PreviewPlayback = {
  url: string
  method: string
  expiresAt: string
  purpose?: string
}

type PreviewExport = {
  usesOriginal: boolean
  sourceVersionId: string
  proxyVersionId?: string
  message: string
}

export type PreviewView = {
  state: 'pending' | 'ready'
  assetId: string
  sourceVersionId: string
  recipe: PreviewRecipe
  source: PreviewSourceInfo
  proxy?: PreviewProxyInfo
  playback?: PreviewPlayback
  lease: PreviewLease | null
  cache: {
    state: string
    hit: boolean
    scopeHash: string
    expiresAt?: string
  }
  coverage?: PreviewCoverage
  export: PreviewExport
}

export type PreviewEnsureResponse = {
  status: 'ok' | 'pending'
  preview: PreviewView
}

export type PreviewMapping = {
  requestedSeconds: string
  pointSeconds: string
  durationSeconds: string
  timeBase: { num: number; den: number }
  selection: {
    strategy: string
    point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  }
  gaps: PreviewGap[]
  warnings: PreviewWarning[]
  export: PreviewExport
}

export type PreviewMapResponse = {
  status: 'ok'
  mapping: PreviewMapping
}

export type PreviewCleanup = {
  outcome: 'removed' | 'skipped' | 'absent'
  reason?: string
  leaseExpiresAt?: string
  expiresAt?: string
  proxyVersionId?: string
}

export type PreviewAssetSummary = {
  id: string
  name: string
  currentVersion: {
    versionId: string
    fileName: string
    contentType: string
    byteSize: number
    sha256: string
  } | null
}

export type ReadyPreview = PreviewView & {
  proxy: PreviewProxyInfo
  playback: PreviewPlayback
  coverage: PreviewCoverage
}

export function isReadyPreview(preview: PreviewView | null): preview is ReadyPreview {
  return (
    preview !== null &&
    preview.state === 'ready' &&
    preview.proxy !== undefined &&
    preview.playback !== undefined &&
    preview.coverage !== undefined
  )
}

export function coverageMessages(coverage: PreviewCoverage): string[] {
  const messages = coverage.gaps.map((gap) => gap.prompt)
  for (const warning of coverage.warnings) messages.push(warning.message)
  return messages
}

export function sourceSpecText(source: PreviewSourceInfo): string {
  const end = source.endConfirmed
    ? '末帧已确认'
    : `末帧未确认${source.endReason ? `（${source.endReason}）` : ''}`
  return `${source.width}×${source.height} · 旋转 ${source.rotation}° · 时基 ${source.timeBaseNumerator}/${source.timeBaseDenominator} · 帧率 ${source.frameRateNumerator}/${source.frameRateDenominator} · ${source.durationSeconds} 秒 · ${end}`
}

export function proxySpecText(proxy: PreviewProxyInfo): string {
  return `${proxy.width}×${proxy.height} · ${proxy.durationSeconds} 秒 · 时基 ${proxy.timeBaseNumerator}/${proxy.timeBaseDenominator} · ${proxy.contentType}`
}

export function mappingText(mapping: PreviewMapping): string {
  const point = mapping.selection.point
  return `原片 PTS ${point.pts}（时基 ${point.timeBaseNumerator}/${point.timeBaseDenominator}，${mapping.pointSeconds} 秒），源时长 ${mapping.durationSeconds} 秒`
}

export function mapErrorText(error: {
  code: string
  message: string
  prompt?: string
  gap?: PreviewGap
}): string {
  const base = error.prompt ?? error.message
  if (error.gap === undefined) return `${error.code}：${base}`
  return `${error.code}：${base}（缺帧 ${error.gap.startSeconds}-${error.gap.endSeconds} 秒）`
}

export function cleanupText(cleanup: PreviewCleanup): string {
  if (cleanup.outcome === 'removed') return '已清理代理缓存并释放在用持有'
  if (cleanup.outcome === 'skipped') {
    if (cleanup.reason === 'in_use') return `使用中，保留至租约到期（${cleanup.leaseExpiresAt ?? ''}）`
    return `缓存仍新鲜，保留至 ${cleanup.expiresAt ?? ''}`
  }
  return '没有可清理的代理缓存'
}
