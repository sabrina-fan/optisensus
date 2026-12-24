type Row = Record<string, unknown>

type DraftSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'

function draftBase(seed: DraftSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
  }
}

function fixtureDraft(seed: DraftSeed): Row {
  return {
    id: `draft-${seed.label}-cy-1`,
    ...draftBase(seed),
    title: '合成离线草稿',
    currentVersion: 1,
    publishedVersion: null,
    publishedAt: null,
    authorizationState: 'active',
    authorizationExpiresAt: EXPIRES_AT,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureDraftVersion(seed: DraftSeed): Row {
  return {
    id: `draft-version-${seed.label}-cy-1`,
    draftId: `draft-${seed.label}-cy-1`,
    ...draftBase(seed),
    version: 1,
    title: '合成离线草稿',
    text: '中台中断时保存的文字',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function fixtureDraftReference(seed: DraftSeed): Row {
  return {
    id: `draft-ref-${seed.label}-cy-1`,
    draftId: `draft-${seed.label}-cy-1`,
    draftVersionId: `draft-version-${seed.label}-cy-1`,
    ...draftBase(seed),
    position: 0,
    assetId: `asset-${seed.label}-cy`,
    referenceId: `asset-ref-${seed.label}-cy`,
    createdAt: CREATED_AT,
  }
}

function fixtureDraftRenderRequest(seed: DraftSeed): Row {
  return {
    id: `draft-request-${seed.label}-cy-1`,
    draftId: `draft-${seed.label}-cy-1`,
    draftVersionId: `draft-version-${seed.label}-cy-1`,
    ...draftBase(seed),
    requestKey: `render-${seed.label}-1`,
    status: 'queued',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

export function draftFixtureRows(seed: DraftSeed): {
  assetDrafts: Row[]
  assetDraftVersions: Row[]
  assetDraftReferences: Row[]
  assetDraftRenderRequests: Row[]
} {
  return {
    assetDrafts: [fixtureDraft(seed)],
    assetDraftVersions: [fixtureDraftVersion(seed)],
    assetDraftReferences: [fixtureDraftReference(seed)],
    assetDraftRenderRequests: [fixtureDraftRenderRequest(seed)],
  }
}
