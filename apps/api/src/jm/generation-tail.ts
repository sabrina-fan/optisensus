import { randomUUID } from 'node:crypto'
import { appendTailFrameEvent, emptyTailFrameState } from './tail-frame.ts'
import type { JmFirstSegmentSource, JmTailFrameState } from './types.ts'

type BoundTail = {
  state: JmTailFrameState
  releases: { id: string; platformVersionId: string; holderId: string }[]
}

function tailSourceMatches(base: JmTailFrameState, source: JmFirstSegmentSource): boolean {
  const current = base.source
  return (
    current !== null &&
    current.sha256 === source.sha256 &&
    current.platformVersionId === source.platformVersionId &&
    current.width === source.width &&
    current.height === source.height
  )
}

function tailReleases(base: JmTailFrameState, source: JmFirstSegmentSource): BoundTail['releases'] {
  const releases: BoundTail['releases'] = []
  if (base.source && base.source.platformVersionId !== source.platformVersionId) {
    releases.push({
      id: `obx_${randomUUID()}`,
      platformVersionId: base.source.platformVersionId,
      holderId: base.source.holderId,
    })
  }
  if (base.cache) {
    releases.push({
      id: `obx_${randomUUID()}`,
      platformVersionId: base.cache.platformVersionId,
      holderId: base.cache.holderId,
    })
  }
  return releases
}

function boundTailHistory(
  base: JmTailFrameState,
  source: JmFirstSegmentSource,
  nowIso: string,
): { history: JmTailFrameState['history']; reason: string | null } {
  const replaced = base.source !== null
  let history = appendTailFrameEvent(base.history, {
    event: replaced ? 'source_replaced' : 'source_bound',
    sourceSha256: source.sha256,
    imageSha256: null,
    width: source.width,
    height: source.height,
    reason: replaced ? '已更换首段视频' : '已绑定首段视频',
    at: nowIso,
  })
  let reason: string | null = null
  if (base.cache) {
    reason = '首段视频已更换，旧尾帧缓存已失效'
    history = appendTailFrameEvent(history, {
      event: 'cache_invalidated',
      sourceSha256: source.sha256,
      imageSha256: base.cache.imageSha256,
      width: base.cache.width,
      height: base.cache.height,
      reason,
      at: nowIso,
    })
  }
  return { history, reason }
}

export function nextBoundTailState(
  previous: JmTailFrameState | null,
  source: JmFirstSegmentSource,
  nowIso: string,
): BoundTail {
  const base = previous ?? emptyTailFrameState()
  if (tailSourceMatches(base, source)) return { state: base, releases: [] }
  const releases = tailReleases(base, source)
  const { history, reason } = boundTailHistory(base, source, nowIso)
  return {
    state: {
      source,
      cache: base.cache ? null : base.cache,
      invalidatedAt: base.cache ? nowIso : base.invalidatedAt,
      invalidationReason: reason ?? base.invalidationReason,
      history,
    },
    releases,
  }
}
