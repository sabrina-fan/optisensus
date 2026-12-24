import { createHash } from 'node:crypto'

type Row = Record<string, unknown>

type LibrarySeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const LEASE_EXPIRES_AT = '2030-01-01T00:00:00.000Z'
const TAKE_KEY = 'a'.repeat(24)

function fixtureItemId(label: string): string {
  const suffix = createHash('sha256').update(`library-item-${label}`).digest('hex').slice(0, 12)
  return `lit_00000000-0000-4000-8000-${suffix}`
}

function seedLibraryItem(seed: LibrarySeed): Row {
  return {
    id: fixtureItemId(seed.label),
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    relativePath: '合成素材/翻页.mp4',
    fileName: '翻页.mp4',
    kind: 'video',
    category: 'flip',
    purpose: 'footage',
    bookId: null,
    sha256: '6'.repeat(64),
    byteSize: BigInt(128),
    contentType: 'video/mp4',
    takeKey: TAKE_KEY,
    durationMs: 3000,
    width: 1080,
    height: 1920,
    corrupt: false,
    assetId: `asset-${seed.label}-cy`,
    versionLinkId: `asset-version-${seed.label}-cy-1`,
    versionId: `av-${seed.label}-cy-1`,
    referenceId: `asset-ref-${seed.label}-cy`,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedLibraryJob(seed: LibrarySeed): Row {
  return {
    id: `job-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    bookId: '0123456789abcdef',
    batchId: 'batch-fixture',
    status: 'committed',
    ownerInstanceId: 'instance-fixture',
    shots: [
      {
        scene: 0,
        itemId: fixtureItemId(seed.label),
        takeKey: TAKE_KEY,
        category: 'flip',
        tag: 'flip',
        label: '翻书 翻页',
        startSeconds: 0.05,
        durationFrames: 30,
        intro: true,
      },
    ],
    leaseExpiresAt: LEASE_EXPIRES_AT,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    committedAt: UPDATED_AT,
    cancelledAt: null,
  }
}

export function libraryFixtureRows(seed: LibrarySeed): {
  libraryItems: Row[]
  libraryJobs: Row[]
} {
  return {
    libraryItems: [seedLibraryItem(seed)],
    libraryJobs: [seedLibraryJob(seed)],
  }
}
