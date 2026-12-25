type Row = Record<string, unknown>

type RecycleSeed = {
  label: string
  workspaceId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

export function seedTaskDeletion(seed: RecycleSeed, ownerNamespace: string): Row {
  return {
    id: `jm-task-deletion-${seed.label}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    state: 'restored',
    summary: {
      name: '合成口播任务',
      scriptLength: 6,
      budget: 300,
      libraryId: `jm-library-${seed.label}`,
      media: { person: true, voice: true },
    },
    trace: [
      { action: 'deleted', at: '2026-01-02T00:00:00.000Z', version: 2, actorUserId: `user-${seed.label}` },
      { action: 'restored', at: '2026-01-03T00:00:00.000Z', version: 3, actorUserId: `user-${seed.label}` },
    ],
    deletedAt: '2026-01-02T00:00:00.000Z',
    deletedByUserId: `user-${seed.label}`,
    restoredAt: '2026-01-03T00:00:00.000Z',
    restoredByUserId: `user-${seed.label}`,
    purgeStartedAt: null,
    purgedAt: null,
    purgedByUserId: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}
