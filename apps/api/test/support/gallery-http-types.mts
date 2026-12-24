export type GalleryAuthorizationView = {
  status: 'authorized' | 'unauthorized' | 'expired'
  scope: string
  licenseId: string | null
  expiresAt: string | null
}

export type GalleryCoverView = { source: string; label: string }
export type GalleryPreviewView = { source: string; label: string }

export type GalleryEntryView = {
  entryId: string
  library: string
  kind: string
  name: string
  family: string
  note: string
  cover: GalleryCoverView
  preview: GalleryPreviewView | null
  coverSource: string
  previewSource: string | null
  authorization: GalleryAuthorizationView
  authorizationActive: boolean
  referenceAllowed: boolean
  styleBindable: boolean
  createdAt: string
  updatedAt: string
}

export type GalleryClipView = {
  clipId: string
  projectId: string
  title: string
  version: number
  status: 'ready' | 'deleted'
  authorization: GalleryAuthorizationView
  authorizationActive: boolean
  referenceAllowed: boolean
  createdAt: string
  updatedAt: string
}

export type GalleryTemplateView = {
  templateId: string
  version: number
  name: string
  kind: 'editing-style'
  workbench: 'cy'
  style: {
    entryId: string | null
    library: string
    kind: string
    name: string
    family: string
    note: string
  }
  cover: GalleryCoverView
  preview: GalleryPreviewView | null
  authorization: GalleryAuthorizationView
  snapshot: unknown
  snapshotHash: string
  status: 'active' | 'retired'
  latestVersion: number
}

export type GalleryBindingView =
  | {
      kind: 'gallery-reference' | 'gallery-style'
      entryId: string
      name: string
      library: string
      family: string
      cover: GalleryCoverView
      preview: GalleryPreviewView | null
      authorization: GalleryAuthorizationView
    }
  | {
      kind: 'history-footage'
      clipId: string
      title: string
      version: number
      authorization: GalleryAuthorizationView
    }
  | { kind: 'none' }

export type GalleryTaskItemView = {
  position: number
  itemKey: string
  label: string
  binding: GalleryBindingView
}

export type GalleryTaskView = {
  taskId: string
  projectId: string
  title: string
  template: {
    templateId: string
    version: number
    name: string
    kind: 'editing-style'
    workbench: 'cy'
    style: GalleryTemplateView['style']
    cover: GalleryCoverView
    preview: GalleryPreviewView | null
    authorization: GalleryAuthorizationView
    snapshot: unknown
    snapshotHash: string
  }
  items: GalleryTaskItemView[]
  createdAt: string
}

export type GalleryTaskSummary = {
  taskId: string
  projectId: string
  title: string
  templateId: string
  templateVersion: number
  templateName: string
  createdAt: string
}
