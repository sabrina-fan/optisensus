type GalleryWorkbench = 'cy'
export type GalleryLibrary =
  | 'local'
  | 'opus'
  | 'hat9'
  | 'showreel'
  | 'studio'
  | 'shotcraft'
  | 'prompts'
  | 'hyperframes'
  | 'code'
  | 'juzu'
  | 'hub'
  | 'catalog'
export type GalleryKind = 'style' | 'effect' | 'reference' | 'engine'
export type CoverSource = 'illustration' | 'source' | 'catalog' | 'hub-example'
export type PreviewSource = 'adapted' | 'hub-example' | 'source' | 'native' | 'official' | 'catalog'
export type AuthorizationStatus = 'authorized' | 'unauthorized' | 'expired'

export type GalleryAuthorization = {
  status: AuthorizationStatus
  scope: string
  licenseId: string | null
  expiresAt: string | null
}

export type GalleryCover = { source: CoverSource; label: string }
export type GalleryPreview = { source: PreviewSource; label: string }

export type StyleSnapshot = {
  entryId: string | null
  library: GalleryLibrary
  kind: GalleryKind
  name: string
  family: string
  note: string
}

export type StyleTemplateSnapshot = {
  style: StyleSnapshot
  cover: GalleryCover
  preview: GalleryPreview | null
  authorization: GalleryAuthorization
}

export type GalleryScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: GalleryWorkbench
}

export type GalleryProjectScope = GalleryScope & { projectId: string }

export type GalleryEntryRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: GalleryWorkbench
  entryKey: string
  library: GalleryLibrary
  kind: GalleryKind
  name: string
  family: string
  note: string
  coverSource: CoverSource
  previewSource: PreviewSource | null
  authorization: GalleryAuthorization
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type GalleryHistoryClipRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: GalleryWorkbench
  projectId: string
  title: string
  version: number
  status: 'ready' | 'deleted'
  authorization: GalleryAuthorization
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type StyleTemplateFrozen = {
  templateId: string
  version: number
  name: string
  kind: 'editing-style'
  workbench: 'cy'
  style: StyleSnapshot
  cover: GalleryCover
  preview: GalleryPreview | null
  authorization: GalleryAuthorization
  snapshot: StyleTemplateSnapshot
  snapshotHash: string
}

export type StyleTemplateView = StyleTemplateFrozen & {
  status: 'active' | 'retired'
  latestVersion: number
}

export type GalleryBindingKind = 'gallery-reference' | 'gallery-style' | 'history-footage' | 'none'

export type GalleryBindingInput =
  | { kind: 'gallery-reference'; entryId: string }
  | { kind: 'gallery-style'; entryId: string }
  | { kind: 'history-footage'; clipId: string }
  | { kind: 'none' }

export type GalleryBindingSnapshot =
  | {
      kind: 'gallery-reference' | 'gallery-style'
      entryId: string
      name: string
      library: GalleryLibrary
      family: string
      cover: GalleryCover
      preview: GalleryPreview | null
      authorization: GalleryAuthorization
    }
  | {
      kind: 'history-footage'
      clipId: string
      title: string
      version: number
      authorization: GalleryAuthorization
    }
  | { kind: 'none' }

export type GalleryTaskRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: GalleryWorkbench
  projectId: string
  title: string
  templateId: string
  templateVersion: number
  templateSnapshotHash: string
  templateFrozen: StyleTemplateFrozen
  createdByUserId: string
  createdAt: string
}

export type GalleryTaskItemRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: GalleryWorkbench
  projectId: string
  position: number
  itemKey: string
  label: string
  bindingKind: GalleryBindingKind
  sourceId: string | null
  binding: GalleryBindingSnapshot
  createdAt: string
}

export type GalleryEntryView = {
  entryId: string
  library: GalleryLibrary
  kind: GalleryKind
  name: string
  family: string
  note: string
  cover: GalleryCover
  preview: GalleryPreview | null
  coverSource: CoverSource
  previewSource: PreviewSource | null
  authorization: GalleryAuthorization
  authorizationActive: boolean
  referenceAllowed: boolean
  styleBindable: boolean
  createdAt: string
  updatedAt: string
}

export type GalleryHistoryClipView = {
  clipId: string
  projectId: string
  title: string
  version: number
  status: 'ready' | 'deleted'
  authorization: GalleryAuthorization
  authorizationActive: boolean
  referenceAllowed: boolean
  createdAt: string
  updatedAt: string
}

type GalleryTaskItemView = {
  position: number
  itemKey: string
  label: string
  binding: GalleryBindingSnapshot
}

export type GalleryTaskView = {
  taskId: string
  projectId: string
  title: string
  template: StyleTemplateFrozen
  items: GalleryTaskItemView[]
  createdAt: string
}
