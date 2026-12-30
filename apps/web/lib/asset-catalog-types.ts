export type CatalogEntry = {
  id: string
  title: string
  kind: 'text' | 'image' | 'audio' | 'video' | 'model'
  tags: string[]
  category: string | null
  content: string | null
  version: string | null
  source: 'ic' | 'cy' | 'jm'
  managed?: boolean
  contentType?: string | null
  public?: boolean
  favorite?: boolean
  publishedId?: string | null
  mine?: boolean
  canPublish?: boolean
  isReference?: boolean
  unavailable?: boolean
  sourceLabel?: string
  description?: string
  rights?: { reference: boolean; download: boolean; generation: boolean; republish: boolean }
}
export type CatalogResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }
export type CatalogList = {
  entries: CatalogEntry[]
  preflight?: { entries: number; versions: number; holds: number; unresolved: number }
}

export type CatalogScope = { workspaceId: string; workbench: CatalogEntry['source'] }
export type SaveInput = {
  requestId: string
  projectId: string
  assetId: string
  version: string
  title: string
  category: string
}

export type PublishInput = {
  requestId: string
  version: string
  title: string
  description: string
  declareRights: boolean
  download: boolean
}
