export type BookScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
}

export type PageOrientation = 'portrait' | 'landscape' | 'square'

export type BookSourceRecord = {
  assetId: string
  versionLinkId: string
  versionId: string
  referenceId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
}

export type BookRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  title: string
  originalName: string
  author: string
  version: number
  pageCount: number
  coverPage: number
  dailyEnabled: boolean
  dailyTime: string
  dailyAnchor: string
  keywords: readonly string[]
  stage: string
  busy: boolean
  error: string
  source: BookSourceRecord
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type BookPageRecord = {
  page: number
  text: string
  rotation: number
  orientation: PageOrientation
  width: number
  height: number
}

export type BookDetailRecord = {
  book: BookRecord
  pages: BookPageRecord[]
}

export type BookPageImageRecord = {
  id: string
  bookId: string
  page: number
  variant: 'cover' | 'page'
  width: number
  height: number
  contentType: string
  sha256: string
  byteSize: number
  data: Buffer
  createdAt: string
}

export type PdfPageInfo = {
  page: number
  text: string
  rotation: number
  orientation: PageOrientation
  width: number
  height: number
}

export type PdfInspection = {
  pageCount: number
  metadataTitle: string
  author: string
  pages: PdfPageInfo[]
}

export type RenderedPage = {
  bytes: Buffer
  width: number
  height: number
  rotation: number
  orientation: PageOrientation
  sourceWidth: number
  sourceHeight: number
}

export type ConfigureBookPatch = {
  title?: string
  dailyEnabled?: boolean
  dailyTime?: string
  keywords?: readonly string[]
  coverPage?: number
}

export type CreateBookInput = {
  scope: BookScope
  id: string
  title: string
  originalName: string
  author: string
  pageCount: number
  dailyAnchor: Date
  keywords: readonly string[]
  source: BookSourceRecord
  createdByUserId: string
  now: Date
  pages: readonly PdfPageInfo[]
}

export type CreatePageImageInput = {
  bookId: string
  page: number
  variant: 'cover' | 'page'
  width: number
  height: number
  sha256: string
  byteSize: number
  data: Buffer
  now?: Date
}
