import type { CanvasDocument } from '../canvas/index.ts'

export type AssistantToolKind = 'read' | 'write'

export type AssistantToolDefinition = {
  readonly name: string
  readonly description: string
  readonly kind: AssistantToolKind
  readonly parameters: Record<string, unknown>
}

export type AssistantToolCall = {
  readonly id: string
  readonly name: string
  readonly arguments: Record<string, unknown>
}

export type AssistantOperation = {
  readonly suggestedProjectTitle?: string
  readonly tool: string
  readonly kind: 'read' | 'write'
  readonly targetIds: string[]
  readonly summary: string
}

type AssistantToolResult = {
  readonly callId: string
  readonly name: string
  readonly kind: AssistantToolKind
  readonly result: Record<string, unknown>
}

export type AssistantDiff = {
  readonly addedNodeIds: string[]
  readonly updatedNodeIds: string[]
  readonly removedNodeIds: string[]
  readonly addedEdgeIds: string[]
  readonly removedEdgeIds: string[]
}

export type AssistantGrantView = {
  readonly id: string
  readonly canvasId: string
  readonly allowedTools: string[]
  readonly allowedNodeIds: string[]
  readonly status: 'active' | 'revoked'
  readonly revision: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly revokedAt: string | null
}

export type AssistantGrantRecord = AssistantGrantView & {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
  readonly tokenHash: string
}

export type AssistantChangeStatus = 'pending' | 'applied' | 'rejected' | 'undone'

export type AssistantChangeView = {
  readonly id: string
  readonly canvasId: string
  readonly grantId: string
  readonly baseVersion: number
  readonly status: AssistantChangeStatus
  readonly summary: string
  readonly operations: AssistantOperation[]
  readonly preview: AssistantDiff
  readonly appliedVersion: number | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly confirmedAt: string | null
  readonly undoneAt: string | null
}

export type AssistantChangeDetail = AssistantChangeView & {
  readonly beforeDocument: CanvasDocument
  readonly afterDocument: CanvasDocument
}

export type AssistantAuditView = {
  readonly id: string
  readonly canvasId: string
  readonly grantId: string | null
  readonly changeId: string | null
  readonly action: string
  readonly outcome: 'ok' | 'denied' | 'error'
  readonly toolName: string | null
  readonly reason: string | null
  readonly details: Record<string, unknown>
  readonly traceId: string | null
  readonly createdAt: string
}

export type AssistantScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
}

export type AssistantToolContext = {
  document: CanvasDocument
  readonly canvasId: string
  readonly version: number
  readonly allowedNodeIds: Set<string>
  readonly allowedTools: Set<string>
  readonly operations: AssistantOperation[]
  readonly toolResults: AssistantToolResult[]
}

export type HistoryBinding = {
  projectId: string
  assets: { nodeId: string; assetId: string; versionId: string }[]
  outputs?: { assetId: string; versionId: string }[]
  analysisKey?: string
  parentGrantId?: string
}
