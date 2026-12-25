import { createHash } from 'node:crypto'

type Row = Record<string, unknown>

type BookSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const DAILY_ANCHOR = '2026-01-01T00:00:00.000Z'
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])

function fixtureBookId(label: string): string {
  return createHash('sha256').update(`book-${label}`).digest('hex').slice(0, 16)
}

function fixtureImageSha256(label: string): string {
  return createHash('sha256').update(`book-image-${label}`).digest('hex')
}

function seedBook(seed: BookSeed, bookId: string): Row {
  return {
    id: bookId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    title: '合成图书',
    originalName: 'synthetic.pdf',
    author: '合成作者',
    version: 1,
    pageCount: 1,
    coverPage: 1,
    dailyEnabled: false,
    dailyTime: '08:00',
    dailyAnchor: DAILY_ANCHOR,
    keywords: ['合成图书 书'],
    stage: 'ideas',
    busy: false,
    error: '',
    sourceAssetId: `asset-${seed.label}-cy`,
    sourceVersionLinkId: `asset-version-${seed.label}-cy-1`,
    sourceVersionId: `av-${seed.label}-cy-1`,
    sourceReferenceId: `ref-${seed.label}-cy`,
    sourceSha256: createHash('sha256').update(`book-source-${seed.label}`).digest('hex'),
    sourceByteSize: BigInt(24),
    sourceContentType: 'application/pdf',
    sourceFileName: 'synthetic.pdf',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedBookPage(seed: BookSeed, bookId: string): Row {
  return {
    id: `book-page-${seed.label}-1`,
    bookId,
    page: 1,
    text: '合成书页内容',
    rotation: 0,
    orientation: 'portrait',
    width: 600,
    height: 800,
    createdAt: CREATED_AT,
  }
}

function seedBookPageImage(seed: BookSeed, bookId: string): Row {
  return {
    id: `book-page-image-${seed.label}-1`,
    bookId,
    page: 1,
    variant: 'cover',
    width: 48,
    height: 64,
    contentType: 'image/jpeg',
    sha256: fixtureImageSha256(seed.label),
    byteSize: JPEG_BYTES.length,
    data: JPEG_BYTES,
    createdAt: CREATED_AT,
  }
}

function seedBookStudioState(seed: BookSeed, bookId: string): Row {
  return {
    id: `book-studio-${seed.label}`,
    bookId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    version: 1,
    state: { schemaVersion: 1, ideas: [], drafts: [], activeDraft: null, updatedAt: UPDATED_AT },
    updatedAt: UPDATED_AT,
  }
}

export function bookFixtureRows(seed: BookSeed): {
  books: Row[]
  bookPages: Row[]
  bookPageImages: Row[]
  bookStudioStates: Row[]
} {
  const id = fixtureBookId(seed.label)
  return {
    books: [seedBook(seed, id)],
    bookPages: [seedBookPage(seed, id)],
    bookPageImages: [seedBookPageImage(seed, id)],
    bookStudioStates: [seedBookStudioState(seed, id)],
  }
}
