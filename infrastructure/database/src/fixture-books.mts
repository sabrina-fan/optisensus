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

function seedBookCreationRun(seed: BookSeed, bookId: string): Row {
  const request = { mode: 'smart' }
  const plan = {
    mode: 'smart',
    styleId: 'STY-01',
    styleName: '纸感编辑长文',
    layout: 0,
    layoutName: '纸感编辑排版',
    reason: 'fixture',
    seed: '0000000000000000',
    request,
  }
  return {
    id: `book-creation-${seed.label}-1`,
    removedAt: null,
    removedByUserId: null,
    bookId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    draftId: '0123456789abcdef',
    kind: 'single',
    mode: 'smart',
    status: 'completed',
    batchId: null,
    batchIndex: null,
    request,
    plan,
    model: null,
    billing: null,
    confirmation: null,
    render: null,
    styleId: 'STY-01',
    layoutOption: 0,
    sourceExportId: null,
    draftExportId: null,
    errorCode: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    version: 1,
  }
}

function fixtureBatchPlan(seed: BookSeed): { request: Row; plan: Row } {
  const batchId = `fixture-batch-${seed.label}`
  const request = { mode: 'smart', batchId, batchIndex: 1 }
  const plan = {
    mode: 'smart',
    styleId: 'STY-01',
    styleName: '纸感编辑长文',
    layout: 0,
    layoutName: '纸感编辑排版',
    reason: 'fixture',
    seed: '0000000000000000',
    request,
    batchId,
    batchIndex: 1,
  }
  return { request, plan }
}

function fixtureBatchSummary(): Row {
  return {
    total: 1,
    completed: 1,
    failed: 0,
    awaitingConfirmation: 0,
    pending: 0,
    running: 0,
    enrolled: 0,
    enrollFailed: 0,
    retried: 0,
    concurrency: { maxParallel: 1, peakActive: 1, peakQueued: 0, peakReservedBytes: 0, diskBudgetBytes: 0 },
    cas: { entries: 0, bytes: 0, hits: 0, misses: 0, evictions: 0, fallbacks: 0, skippedInUse: 0 },
    elapsedMs: 0,
    updatedAt: UPDATED_AT,
  }
}

function seedBookCreationBatch(seed: BookSeed, bookId: string): Row {
  const { request, plan } = fixtureBatchPlan(seed)
  return {
    id: `book-creation-batch-${seed.label}-1`,
    bookId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    status: 'completed',
    enroll: false,
    requestDigest: '0'.repeat(64),
    items: [
      {
        index: 1,
        draftId: '0123456789abcdef',
        mode: 'smart',
        status: 'completed',
        runId: `book-creation-${seed.label}-1`,
        styleId: 'STY-01',
        layoutOption: 0,
        exportId: null,
        plan,
        request,
        errorCode: null,
        errorMessage: null,
        stage: null,
        attempts: 1,
        enroll: { status: 'skipped', projectId: null, handoffId: null, note: null, reused: false },
        startedAt: null,
        finishedAt: null,
      },
    ],
    summary: fixtureBatchSummary(),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    version: 1,
  }
}

export function bookFixtureRows(seed: BookSeed): {
  books: Row[]
  bookPages: Row[]
  bookPageImages: Row[]
  bookStudioStates: Row[]
  bookCreationRuns: Row[]
  bookCreationBatches: Row[]
} {
  const id = fixtureBookId(seed.label)
  return {
    books: [seedBook(seed, id)],
    bookPages: [seedBookPage(seed, id)],
    bookPageImages: [seedBookPageImage(seed, id)],
    bookStudioStates: [seedBookStudioState(seed, id)],
    bookCreationRuns: [seedBookCreationRun(seed, id)],
    bookCreationBatches: [seedBookCreationBatch(seed, id)],
  }
}
