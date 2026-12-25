type Row = Record<string, unknown>

type EvaluationSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function batchRow(seed: EvaluationSeed, ids: { ownerNamespace: string; batchId: string }): Row {
  return {
    id: ids.batchId,
    workspaceId: seed.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    name: '合成评测批次',
    purpose: 'text.generate',
    profileKey: 'canvas-fixture',
    parameters: { prompt: '合成评测请求' },
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: [],
    exportApproved: false,
    caseCount: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function caseRow(
  seed: EvaluationSeed,
  ids: { ownerNamespace: string; batchId: string; caseId: string },
): Row {
  return {
    id: ids.caseId,
    batchId: ids.batchId,
    workspaceId: seed.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    caseKey: 'fixture-case',
    messages: [{ role: 'user', content: '合成评测样例' }],
    criteria: '合成评测标准',
    document: null,
    contentApproved: true,
    createdAt: CREATED_AT,
  }
}

function recordRow(
  seed: EvaluationSeed,
  ids: { ownerNamespace: string; batchId: string; recordId: string },
): Row {
  return {
    id: ids.recordId,
    batchId: ids.batchId,
    caseKey: 'fixture-case',
    workspaceId: seed.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    traceId: `trace-${seed.label}-evaluation`,
    invocationId: null,
    recordStatus: 'completed',
    errorCode: null,
    sample: { messages: [{ role: 'user', content: '合成评测样例' }], criteria: '合成评测标准' },
    criteria: '合成评测标准',
    reply: '合成评测回复',
    toolEvidence: [],
    versions: {
      purpose: 'text.generate',
      profileKey: 'canvas-fixture',
      configVersion: 1,
      provider: 'http',
      modelId: 'fixture-model',
    },
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, providerFeeMicros: 0 },
    reviewVerdict: null,
    reviewScore: null,
    reviewComment: null,
    reviewedAt: null,
    reviewRevision: 0,
    exportStatus: 'pending',
    exportAttempts: 0,
    lastExportError: null,
    exportedAt: null,
    baseExported: false,
    exportedReviewRevision: 0,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function agentEvaluationFixtureRows(seed: EvaluationSeed): {
  agentEvaluationBatches: Row[]
  agentEvaluationCases: Row[]
  agentEvaluationRecords: Row[]
} {
  const ids = {
    ownerNamespace: seed.ownerNamespace('ic'),
    batchId: `aeb-fixture-${seed.label}`,
    caseId: `aec-fixture-${seed.label}`,
    recordId: `evr-fixture-${seed.label}`,
  }
  return {
    agentEvaluationBatches: [batchRow(seed, ids)],
    agentEvaluationCases: [caseRow(seed, ids)],
    agentEvaluationRecords: [recordRow(seed, ids)],
  }
}

export function agentEvaluationBatchRows(
  rows: ReturnType<typeof agentEvaluationFixtureRows>,
): Record<string, Row[]> {
  return {
    'business.agent_evaluation_batches': rows.agentEvaluationBatches,
    'business.agent_evaluation_cases': rows.agentEvaluationCases,
    'business.agent_evaluation_records': rows.agentEvaluationRecords,
  }
}
