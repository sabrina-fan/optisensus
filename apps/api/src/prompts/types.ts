export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type PromptScope = {
  canManage?: boolean
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
}

export type PromptCategorySourceKind = 'custom' | 'external' | 'system'
export type PromptEntrySourceKind = 'local' | 'external'

export type PromptCategory = {
  id: string
  code: string
  name: string
  description: string
  sourceKind: PromptCategorySourceKind
  sourceUrl: string | null
  revision: string
  enabled: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export type PromptCategoryChanges = {
  name?: string
  description?: string
  sourceKind?: PromptCategorySourceKind
  sourceUrl?: string | null
  enabled?: boolean
}

export type PromptEntry = {
  id: string
  title: string
  promptText: string
  categoryCode: string
  tags: string[]
  coverUrl: string | null
  sourceKind: PromptEntrySourceKind
  externalKey: string | null
  locallyEdited: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export type PromptEntryChanges = {
  title?: string
  promptText?: string
  tags?: string[]
  categoryCode?: string
  coverUrl?: string | null
}

export type PromptDeletion = {
  id: string
  title: string
  categoryCode: string
  version: number
  status: 'deleted'
  updatedAt: string
  deletedAt: string
}

export type PromptListQuery = {
  keyword?: string
  category?: string
  tags: string[]
  excludeCategories: string[]
  page: number
  pageSize: number
}

export type PromptListResult = {
  items: PromptEntry[]
  tags: string[]
  categories: string[]
  total: number
  page: number
  pageSize: number
}

export type PromptGenerationSnapshot = {
  id: string
  promptId: string
  promptTitle: string
  promptText: string
  promptVersion: number
  categoryCode: string
  tags: string[]
  promptSha256: string
  parameters: JsonValue
  parametersSha256: string
  createdAt: string
}

export type PromptSyncEntry = {
  externalKey: string
  title: string
  promptText: string
  tags: string[]
  coverUrl: string | null
}

export type PromptSyncSummary = {
  created: number
  updated: number
  removed: number
}
