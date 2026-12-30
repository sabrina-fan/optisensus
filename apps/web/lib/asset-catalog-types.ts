export type CatalogEntry = {
  id: string
  title: string
  kind: 'text' | 'image' | 'audio' | 'video' | 'model'
  tags: string[]
  category: string | null
  content: string | null
  version: string | null
  source: 'ic'
}
export type CatalogResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }
export type CatalogList = {
  entries: CatalogEntry[]
  preflight: { entries: number; versions: number; holds: number; unresolved: number }
}
