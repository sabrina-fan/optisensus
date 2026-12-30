export type CreationSoundCatalogStatus = {
  configured: boolean
  onlineEnabled: boolean
  mode: 'disabled' | 'live' | 'fixture'
  fixture: boolean
  state: 'disabled' | 'unavailable' | 'syncing' | 'ready' | 'offline'
  itemCount: number
  updatedAt: string | null
  nextRefreshAt: string | null
  rejectedCount: number
  message: string
  canRefresh: boolean
}

function count(v: unknown) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}
function optionalDate(v: unknown) {
  return v === null || (typeof v === 'string' && Number.isFinite(Date.parse(v)))
}
function flags(s: Record<string, unknown>) {
  return [s.configured, s.onlineEnabled, s.fixture, s.canRefresh].every((v) => typeof v === 'boolean')
}
export function isSoundCatalog(s: Record<string, unknown>): s is CreationSoundCatalogStatus {
  return (
    flags(s) &&
    ['live', 'fixture', 'disabled'].some((m) => m === s.mode) &&
    ['disabled', 'unavailable', 'syncing', 'ready', 'offline'].some((state) => state === s.state) &&
    count(s.itemCount) &&
    count(s.rejectedCount) &&
    optionalDate(s.updatedAt) &&
    optionalDate(s.nextRefreshAt) &&
    typeof s.message === 'string'
  )
}
