type Row = Record<string, unknown>

type ProjectHistorySeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const GRANT_EXPIRES_AT = '2026-01-01T01:00:00.000Z'

function scopeColumns(seed: ProjectHistorySeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
  }
}

function historyId(seed: ProjectHistorySeed): string {
  return `project-history-${seed.label}-cy-version-0`
}

function versionRow(seed: ProjectHistorySeed): Row {
  const sourceEditId = `project-edit-approval-${seed.label}-cy-flow-0`
  return {
    id: historyId(seed),
    ...scopeColumns(seed),
    versionNo: 1,
    title: '合成历史成片',
    styleName: '索引看板风格',
    category: '排版成片',
    fileName: 'history-v1.mp4',
    sourceEditId,
    sourceFlowVersion: 3,
    sourceApprovalId: null,
    renderId: `project-animation-${seed.label}-cy-render-0`,
    outputVersionId: `av-animation-${seed.label}-cy-preview`,
    outputSha256: '6'.repeat(64),
    outputBytes: BigInt(64),
    width: 320,
    height: 180,
    fps: 10,
    frames: 5,
    durationSeconds: 0.5,
    deletedAt: null,
    deletedByUserId: null,
    expiresAt: null,
    restoredAt: null,
    restoredByUserId: null,
    purgedAt: null,
    purgedByUserId: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function referenceRow(seed: ProjectHistorySeed): Row {
  const history = historyId(seed)
  return {
    id: `project-history-${seed.label}-cy-reference-0`,
    ...scopeColumns(seed),
    historyId: history,
    holderId: `history:${history}`,
    state: 'active',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    releasedByUserId: null,
    releasedAt: null,
  }
}

function grantRow(seed: ProjectHistorySeed): Row {
  return {
    id: `project-history-${seed.label}-cy-grant-0`,
    ...scopeColumns(seed),
    historyId: historyId(seed),
    purpose: 'preview',
    expiresAt: GRANT_EXPIRES_AT,
    revokedAt: null,
    revokedByUserId: null,
    revokeReason: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

export function projectHistoryFixtureRows(seed: ProjectHistorySeed): {
  projectHistoryVersions: Row[]
  projectHistoryReferences: Row[]
  projectHistoryAccessGrants: Row[]
} {
  return {
    projectHistoryVersions: [versionRow(seed)],
    projectHistoryReferences: [referenceRow(seed)],
    projectHistoryAccessGrants: [grantRow(seed)],
  }
}

export function projectHistoryBatchRows(business: {
  projectHistoryVersions: Row[]
  projectHistoryReferences: Row[]
  projectHistoryAccessGrants: Row[]
}): Record<string, Row[]> {
  return {
    'business.project_history_versions': business.projectHistoryVersions,
    'business.project_history_references': business.projectHistoryReferences,
    'business.project_history_access_grants': business.projectHistoryAccessGrants,
  }
}
