export type EvaluationScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
}

export type EvaluationMetricScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
}

export type EvaluationMessage = {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

export type EvaluationVersions = {
  readonly purpose: string
  readonly profileKey: string
  readonly configVersion: number
  readonly provider: string
  readonly modelId: string
}

export type EvaluationUsage = {
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly totalTokens: number | null
  readonly providerFeeMicros: number | null
}

export type EvaluationToolEvidence = {
  readonly callId: string
  readonly name: string
  readonly kind: 'read' | 'write'
  readonly arguments: Record<string, unknown>
  readonly result: Record<string, unknown>
}

export type EvaluationReviewVerdict = 'approved' | 'needs_revision'
export type EvaluationRecordStatus = 'completed' | 'failed'
export type EvaluationExportStatus = 'pending' | 'exported'

export type EvaluationBatch = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
  readonly name: string
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly allowedTools: string[]
  readonly allowedNodeIds: string[]
  readonly exportApproved: boolean
  readonly caseCount: number
  readonly createdAt: string
  readonly updatedAt: string
}

export type EvaluationCase = {
  readonly id: string
  readonly batchId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
  readonly caseKey: string
  readonly messages: EvaluationMessage[]
  readonly criteria: string | null
  readonly document: Record<string, unknown> | null
  readonly contentApproved: boolean
  readonly createdAt: string
}

export type EvaluationRecord = {
  readonly id: string
  readonly batchId: string
  readonly caseKey: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
  readonly traceId: string
  readonly invocationId: string | null
  readonly recordStatus: EvaluationRecordStatus
  readonly errorCode: string | null
  readonly sample: Record<string, unknown>
  readonly criteria: string | null
  readonly reply: string
  readonly toolEvidence: EvaluationToolEvidence[]
  readonly versions: EvaluationVersions
  readonly usage: EvaluationUsage
  readonly reviewVerdict: EvaluationReviewVerdict | null
  readonly reviewScore: number | null
  readonly reviewComment: string | null
  readonly reviewedAt: string | null
  readonly reviewRevision: number
  readonly exportStatus: EvaluationExportStatus
  readonly exportAttempts: number
  readonly lastExportError: string | null
  readonly exportedAt: string | null
  readonly baseExported: boolean
  readonly exportedReviewRevision: number
  readonly createdAt: string
  readonly updatedAt: string
}

export type EvaluationMetrics = {
  readonly batches: number
  readonly cases: number
  readonly records: number
  readonly completed: number
  readonly failed: number
  readonly pendingExport: number
  readonly exported: number
  readonly reviewed: number
}

export type NewEvaluationBatch = Omit<EvaluationBatch, 'createdAt' | 'updatedAt'>
export type NewEvaluationCase = Omit<EvaluationCase, 'createdAt'>
export type NewEvaluationRecord = Omit<EvaluationRecord, 'createdAt' | 'updatedAt'>

export type Row = Record<string, unknown>
