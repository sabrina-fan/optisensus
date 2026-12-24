import { createHash } from 'node:crypto'

type Row = Record<string, unknown>

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

type DeliverySeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'

function seedArchive(seed: DeliverySeed): Row {
  const manifest = {
    schema: 'optisensus.delivery-manifest.v1',
    archiveId: `delivery-archive-${seed.label}-ic`,
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    archiveDate: '2026-01-01',
    generatedAt: CREATED_AT,
    totalByteSize: 24,
    items: [
      {
        itemKey: 'canvas-main',
        kind: 'canvas',
        fileName: 'canvas.png',
        contentType: 'image/png',
        byteSize: 24,
        sha256: '8'.repeat(64),
        versionId: `av-${seed.label}-ic-delivery-1`,
      },
    ],
  }
  return {
    id: `delivery-archive-${seed.label}-ic`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    archiveDate: '2026-01-01',
    archiveKey: null,
    requestHash: '6'.repeat(64),
    status: 'complete',
    createdByUserId: `user-${seed.label}`,
    manifest,
    manifestSha256: createHash('sha256').update(canonicalJson(manifest)).digest('hex'),
    generatedAt: CREATED_AT,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function seedItem(seed: DeliverySeed): Row {
  return {
    id: `delivery-item-${seed.label}-ic-1`,
    archiveId: `delivery-archive-${seed.label}-ic`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    position: 0,
    itemKey: 'canvas-main',
    kind: 'canvas',
    fileName: 'canvas.png',
    contentType: 'image/png',
    byteSize: BigInt(24),
    sha256: '8'.repeat(64),
    content: null,
    status: 'uploaded',
    platformVersionId: `av-${seed.label}-ic-delivery-1`,
    attempts: 1,
    lastErrorCode: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function seedGrant(seed: DeliverySeed): Row {
  return {
    id: `delivery-grant-${seed.label}-ic-1`,
    archiveId: `delivery-archive-${seed.label}-ic`,
    itemId: `delivery-item-${seed.label}-ic-1`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    platformVersionId: `av-${seed.label}-ic-delivery-1`,
    expiresAt: EXPIRES_AT,
    createdByUserId: `user-${seed.label}`,
    renewedFromGrantId: null,
    createdAt: CREATED_AT,
  }
}

export function deliveryFixtureRows(seed: DeliverySeed): {
  deliveryArchives: Row[]
  deliveryItems: Row[]
  deliveryDownloadGrants: Row[]
} {
  return {
    deliveryArchives: [seedArchive(seed)],
    deliveryItems: [seedItem(seed)],
    deliveryDownloadGrants: [seedGrant(seed)],
  }
}
