type Row = Record<string, unknown>

type PersonalAssetSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function fixtureScope(seed: PersonalAssetSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    userId: `user-${seed.label}`,
  }
}

function personalAssetRow(seed: PersonalAssetSeed, scope: Row): Row {
  return {
    id: `cae-${seed.label}-1`,
    ...scope,
    kind: 'text',
    title: '合成个人素材',
    content: '合成文本素材',
    assetVersionId: null,
    tags: ['合成', '个人'],
    category: 'reference',
    source: 'synthetic',
    metadata: { sample: true },
    status: 'active',
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    deletedAt: null,
  }
}

function personalAssetVersionRow(seed: PersonalAssetSeed, scope: Row): Row {
  return {
    id: `pav-${seed.label}-1`,
    ...scope,
    assetVersionId: `av-lib-${seed.label}-ic-1`,
    platformUploadId: `upl-lib-${seed.label}-ic-1`,
    sha256: '3'.repeat(64),
    byteSize: BigInt(24),
    contentType: 'image/png',
    fileName: 'personal.png',
    width: 16,
    height: 16,
    durationMs: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function personalAssetReferenceRow(seed: PersonalAssetSeed, scope: Row): Row {
  return {
    id: `car-${seed.label}-1`,
    ...scope,
    entryId: `cae-${seed.label}-1`,
    assetVersionId: null,
    target: 'canvas:node-1',
    holderId: `personal-ref-${seed.label}-1`,
    state: 'active',
    generation: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function personalAssetSyncStateRow(seed: PersonalAssetSeed, scope: Row): Row {
  return {
    id: `pas-${seed.label}-1`,
    ...scope,
    revision: 1,
    digest: '5'.repeat(64),
    entryCount: 1,
    receiptId: `prc-${seed.label}-1`,
    savedAt: CREATED_AT,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function personalAssetFixtureRows(seed: PersonalAssetSeed): {
  personalAssets: Row[]
  personalAssetVersions: Row[]
  personalAssetReferences: Row[]
  personalAssetSyncStates: Row[]
} {
  const scope = fixtureScope(seed)
  return {
    personalAssets: [personalAssetRow(seed, scope)],
    personalAssetVersions: [personalAssetVersionRow(seed, scope)],
    personalAssetReferences: [personalAssetReferenceRow(seed, scope)],
    personalAssetSyncStates: [personalAssetSyncStateRow(seed, scope)],
  }
}
