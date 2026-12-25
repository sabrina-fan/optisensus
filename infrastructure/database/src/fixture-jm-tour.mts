type Row = Record<string, unknown>

type FixtureSeed = {
  label: string
  workspaceId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'

export function seedTourRouteVersion(seed: FixtureSeed, ownerNamespace: string): Row {
  return {
    id: `jm-tour-route-version-${seed.label}-1`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    routeVersion: 1,
    taskVersion: 1,
    source: 'initial',
    snapshot: { kind: 'tour_route', format_version: 1, route_version: 1 },
    snapshotDigest: '7'.repeat(64),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

export function seedTourOperation(seed: FixtureSeed, ownerNamespace: string): Row {
  return {
    id: `jm-tour-operation-${seed.label}-1`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    sequence: 1,
    kind: 'initial',
    beforeTaskVersion: 0,
    afterTaskVersion: 1,
    beforeRouteVersion: null,
    afterRouteVersion: 1,
    beforeSnapshot: null,
    afterSnapshot: { kind: 'tour_route', format_version: 1, route_version: 1 },
    updatedSegments: [0],
    unchangedSegments: [],
    summary: { source: 'initial' },
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}
