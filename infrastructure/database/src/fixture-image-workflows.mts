type Row = Record<string, unknown>

type ImageWorkflowSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const COMPLETED_AT = '2026-01-01T00:01:00.000Z'
const PROJECT_ID = (label: string): string => `project-${label}-ic`
const CANVAS_ID = (label: string): string => `canvas-${label}-ic`
const TEMPLATE_ID = (label: string): string => `template-${label}-workflow`
const BINDING_ID = (label: string): string => `image-workflow-binding-${label}-ic`
const RUN_ID = (label: string): string => `image-workflow-run-${label}-ic`
const SNAPSHOT = {
  schema: 'optisensus.image-workflow/v1',
  variables: [{ key: 'subject', label: '主题', required: true }],
  promptTemplate: '水彩风格的{{subject}}',
}
const CONFIG = {
  profileKey: 'image-default',
  kind: 'image',
  parameters: { prompt: '{{subject}}' },
  references: [],
}

function scopeOf(seed: ImageWorkflowSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: PROJECT_ID(seed.label),
  }
}

function bindingRow(seed: ImageWorkflowSeed): Row {
  return {
    id: BINDING_ID(seed.label),
    ...scopeOf(seed),
    canvasId: CANVAS_ID(seed.label),
    nodeId: 'config-node',
    templateId: TEMPLATE_ID(seed.label),
    templateVersion: 1,
    templateName: '合成图片工作流模板',
    templateSnapshotJson: SNAPSHOT,
    templateSnapshotHash: '9'.repeat(64),
    configJson: CONFIG,
    canvasVersion: 2,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function runRow(seed: ImageWorkflowSeed): Row {
  return {
    id: RUN_ID(seed.label),
    ...scopeOf(seed),
    bindingId: BINDING_ID(seed.label),
    canvasId: CANVAS_ID(seed.label),
    nodeId: 'config-node',
    templateId: TEMPLATE_ID(seed.label),
    templateVersion: 1,
    templateName: '合成图片工作流模板',
    templateSnapshotJson: SNAPSHOT,
    templateSnapshotHash: '9'.repeat(64),
    configJson: CONFIG,
    canvasBaseVersion: 2,
    idempotencyKey: `image-workflow-run-${seed.label}`,
    requestHash: '8'.repeat(64),
    status: 'succeeded',
    total: 2,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: COMPLETED_AT,
    completedAt: COMPLETED_AT,
  }
}

function itemRow(seed: ImageWorkflowSeed, position: number): Row {
  return {
    id: `image-workflow-item-${seed.label}-ic-${position}`,
    runId: RUN_ID(seed.label),
    ...scopeOf(seed),
    position,
    label: `图片 ${position + 1}`,
    variablesJson: { subject: `合成主题${position + 1}` },
    prompt: `水彩风格的合成主题${position + 1}`,
    parametersJson: { prompt: `合成主题${position + 1}` },
    status: 'succeeded',
    invocationId: `image-workflow-invocation-${seed.label}-${position}`,
    invocationMetaJson: {
      invocationId: `image-workflow-invocation-${seed.label}-${position}`,
      status: 'succeeded',
      purpose: 'media.generate',
      profileKey: 'image-default',
      configVersion: 1,
      provider: 'http',
      modelId: 'vendor-image-v1',
    },
    resultJson: { generation: { kind: 'image' }, registered: [] },
    errorJson: null,
    submittedAt: CREATED_AT,
    completedAt: COMPLETED_AT,
    createdAt: CREATED_AT,
    updatedAt: COMPLETED_AT,
  }
}

export function imageWorkflowFixtureRows(seed: ImageWorkflowSeed): {
  imageWorkflowBindings: Row[]
  imageWorkflowRuns: Row[]
  imageWorkflowItems: Row[]
} {
  return {
    imageWorkflowBindings: [bindingRow(seed)],
    imageWorkflowRuns: [runRow(seed)],
    imageWorkflowItems: [itemRow(seed, 0), itemRow(seed, 1)],
  }
}

export function imageWorkflowBatchRows(business: {
  imageWorkflowBindings: Row[]
  imageWorkflowRuns: Row[]
  imageWorkflowItems: Row[]
}): Record<string, Row[]> {
  return {
    'business.image_workflow_bindings': business.imageWorkflowBindings,
    'business.image_workflow_runs': business.imageWorkflowRuns,
    'business.image_workflow_items': business.imageWorkflowItems,
  }
}
