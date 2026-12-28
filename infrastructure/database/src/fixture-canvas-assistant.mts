type Row = Record<string, unknown>

type AssistantSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function fixtureDocument(): Row {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: false,
    nodes: [],
    edges: [],
    media: [],
  }
}

function grantRow(
  seed: AssistantSeed,
  ids: { ownerNamespace: string; canvasId: string; grantId: string },
): Row {
  return {
    id: ids.grantId,
    workspaceId: seed.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    canvasId: ids.canvasId,
    tokenHash: 'a'.repeat(64),
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: [],
    status: 'active',
    revision: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    revokedAt: null,
  }
}

function changeRow(
  seed: AssistantSeed,
  ids: { ownerNamespace: string; canvasId: string; grantId: string; changeId: string },
): Row {
  return {
    id: ids.changeId,
    workspaceId: seed.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    canvasId: ids.canvasId,
    grantId: ids.grantId,
    baseVersion: 1,
    status: 'pending',
    summary: '合成画布变更',
    operations: [{ tool: 'get_canvas_summary', targetIds: [] }],
    beforeDocument: fixtureDocument(),
    afterDocument: fixtureDocument(),
    releasedResources: { references: [] },
    appliedVersion: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    confirmedAt: null,
    undoneAt: null,
  }
}

function auditRow(
  seed: AssistantSeed,
  ids: { ownerNamespace: string; canvasId: string; grantId: string },
): Row {
  return {
    id: `aud-fixture-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    canvasId: ids.canvasId,
    grantId: ids.grantId,
    changeId: null,
    action: 'grant.create',
    outcome: 'ok',
    toolName: null,
    reason: null,
    details: { allowedTools: ['get_canvas_summary'] },
    traceId: `trace-${seed.label}-fixture`,
    createdAt: CREATED_AT,
  }
}

export function canvasAssistantFixtureRows(seed: AssistantSeed): {
  canvasAssistantGrants: Row[]
  canvasAssistantChanges: Row[]
  canvasAssistantAudit: Row[]
} {
  const ids = {
    ownerNamespace: seed.ownerNamespace('ic'),
    canvasId: `canvas-${seed.label}-ic`,
    grantId: `cag-fixture-${seed.label}`,
    changeId: `chg-fixture-${seed.label}`,
  }
  return {
    canvasAssistantGrants: [grantRow(seed, ids)],
    canvasAssistantChanges: [changeRow(seed, ids)],
    canvasAssistantAudit: [auditRow(seed, ids)],
  }
}

export function canvasAssistantBatchRows(
  rows: ReturnType<typeof canvasAssistantFixtureRows>,
): Record<string, Row[]> {
  return {
    'business.canvas_assistant_grants': rows.canvasAssistantGrants,
    'business.canvas_assistant_changes': rows.canvasAssistantChanges,
    'business.canvas_assistant_audit': rows.canvasAssistantAudit,
  }
}
