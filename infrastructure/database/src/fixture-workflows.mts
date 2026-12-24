type Row = Record<string, unknown>

type WorkflowSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const PROJECT_ID = (label: string): string => `project-${label}-ic`
const WORKFLOW_ID = (label: string): string => `workflow-${label}-ic`
const RUN_ID = (label: string): string => `workflow-run-${label}-ic`
const DEFINITION = {
  kind: 'canvas-nodes',
  inputs: [{ name: 'source', type: 'media-source' }],
  steps: [
    {
      id: 'node-source',
      title: '生成首帧节点',
      type: 'execute',
      action: 'node-source',
      dependsOn: [],
      requires: ['source'],
    },
  ],
}

function workflowRow(seed: WorkflowSeed): Row {
  return {
    id: WORKFLOW_ID(seed.label),
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: PROJECT_ID(seed.label),
    kind: 'canvas-nodes',
    name: '合成画布节点工作流',
    latestVersion: 1,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function workflowVersionRow(seed: WorkflowSeed): Row {
  return {
    id: `workflow-version-${seed.label}-ic-1`,
    workflowId: WORKFLOW_ID(seed.label),
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: PROJECT_ID(seed.label),
    version: 1,
    definitionJson: DEFINITION,
    definitionHash: '7'.repeat(64),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function workflowRunRow(seed: WorkflowSeed): Row {
  return {
    id: RUN_ID(seed.label),
    workflowId: WORKFLOW_ID(seed.label),
    workflowVersion: 1,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: PROJECT_ID(seed.label),
    kind: 'canvas-nodes',
    name: '合成画布节点工作流',
    definitionJson: DEFINITION,
    inputsJson: { source: { versionId: 'av-fixture' } },
    status: 'pending',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: null,
  }
}

function workflowStepRunRow(seed: WorkflowSeed): Row {
  return {
    id: `workflow-step-${seed.label}-ic-node-source`,
    runId: RUN_ID(seed.label),
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: PROJECT_ID(seed.label),
    stepId: 'node-source',
    title: '生成首帧节点',
    stepType: 'execute',
    dependsOnJson: [],
    requiresJson: ['source'],
    status: 'pending',
    attempt: 0,
    taskId: null,
    taskStatus: null,
    outputJson: null,
    errorJson: null,
    decisionJson: null,
    attemptsJson: [],
    startedAt: null,
    completedAt: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function workflowFixtureRows(seed: WorkflowSeed): {
  workflows: Row[]
  workflowVersions: Row[]
  workflowRuns: Row[]
  workflowStepRuns: Row[]
} {
  return {
    workflows: [workflowRow(seed)],
    workflowVersions: [workflowVersionRow(seed)],
    workflowRuns: [workflowRunRow(seed)],
    workflowStepRuns: [workflowStepRunRow(seed)],
  }
}
