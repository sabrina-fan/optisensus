type Row = Record<string, unknown>

type JmRoundSeed = {
  label: string
  workspaceId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

export function seedTaskRound(seed: JmRoundSeed, ownerNamespace: string): Row {
  return {
    id: `jm-task-round-${seed.label}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    roundNumber: 1,
    roundKey: 'r1',
    name: '合成口播任务',
    status: 'complete',
    archivedAt: CREATED_AT,
    feeCurrency: 'CNY',
    budget: 300,
    spent: 0,
    authorized: false,
    output: {
      file_name: '合成成片.mp4',
      sha256: 'a'.repeat(64),
      byte_size: 2048,
    },
    snapshot: {
      name: '合成口播任务',
      script: '合成测试文案',
      budget: 300,
      spent: 0,
      authorized: false,
      segments: [{ text: '合成测试文案', file: '合成片段.mp4', status: 'complete' }],
    },
    requestKey: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function seedEditorDraft(seed: JmRoundSeed, ownerNamespace: string): Row {
  return {
    id: `jm-editor-draft-${seed.label}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    roundKey: 'r1',
    version: 1,
    baseline: 'fixture-baseline',
    snapshot: { script: '合成测试文案' },
    pending: true,
    editedAt: BigInt(1000),
    checkpoint: 'fixture-checkpoint',
    savedAt: CREATED_AT,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}
