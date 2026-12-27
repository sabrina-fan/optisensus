import type { BusinessModels } from '@optisensus/database'
import { canonicalJson, sha256Hex } from '../mp-003-contract-common.js'
import {
  assistantFail,
  type AssistantGrantRecord,
  type AssistantOperation,
} from '../canvas-assistant/index.js'
import type { TurnBoundary } from '../canvas-assistant/turn-scope.js'
import { isMediaTool } from '../canvas-assistant/media.js'
import { scopeWhere, type Row } from './records.js'

type Proposal = {
  baseVersion: number
  beforeDocument: unknown
  afterDocument: unknown
  operations: readonly AssistantOperation[]
}

// JSONB changes key order. Include the complete documents, not just the displayed diff.
export function bindTurn(
  boundary: TurnBoundary,
  grant: AssistantGrantRecord,
  proposal: Proposal,
  projectName: string,
) {
  const { revision, allowedTools, allowedNodeIds, id } = grant
  const { baseVersion, beforeDocument, afterDocument, operations } = proposal
  const fingerprint = sha256Hex(
    canonicalJson({
      boundary,
      id,
      revision,
      allowedTools,
      allowedNodeIds,
      baseVersion,
      beforeDocument,
      afterDocument,
      operations,
      ...(operations[0]?.suggestedProjectTitle ? { projectName } : {}),
    }),
  )
  return { boundary, fingerprint }
}

export async function verifyTurnBinding(
  tx: BusinessModels,
  grant: AssistantGrantRecord,
  row: Row,
  projectName: string,
) {
  const audit = await tx.canvasAssistantAudit.findFirst({
    where: {
      ...scopeWhere(grant),
      canvasId: grant.canvasId,
      changeId: String(row.id),
      action: 'assistant.run',
      outcome: 'ok',
    },
    select: { details: true, grantId: true },
  })
  if (!audit) return verifyIndependentChange(tx, grant, row)
  if (audit.grantId !== grant.id) return forbidden()
  const details = audit.details as Record<string, unknown>
  const proof = details.binding as ReturnType<typeof bindTurn> | undefined
  if (!proof) return verifyMediaChange(grant, row)
  if (proof.fingerprint !== bindTurn(proof.boundary, grant, row as Proposal, projectName).fingerprint)
    forbidden()
  return proof.boundary.turnScope.mode
}

function verifyMediaChange(grant: AssistantGrantRecord, row: Row) {
  const operations = row.operations as AssistantOperation[]
  const tool = operations[0]?.tool
  if (
    operations.length !== 1 ||
    !isMediaTool(tool) ||
    !grant.allowedTools.every(isMediaTool) ||
    !grant.allowedTools.includes(tool)
  )
    forbidden()
}

// Only the separate store.createChange entry writes this internal origin.
// Older standalone MCP proposals predate it and must have a matching successful tool audit.
async function verifyIndependentChange(tx: BusinessModels, grant: AssistantGrantRecord, row: Row) {
  const operations = row.operations as (AssistantOperation & { source?: string })[]
  if (!operations.length || !operations.every((op) => grant.allowedTools.includes(op.tool)))
    return forbidden()
  if (operations.every((op) => op.source === 'direct')) return
  const audit = await tx.canvasAssistantAudit.findFirst({
    where: {
      ...scopeWhere(grant),
      canvasId: grant.canvasId,
      changeId: String(row.id),
      grantId: grant.id,
      action: 'mcp.tool_call',
      outcome: 'ok',
      toolName: operations[0]!.tool,
    },
    select: { details: true },
  })
  if (!audit || operations.length !== 1 || (audit.details as Row).kind !== 'write') forbidden()
}

function forbidden(): never {
  return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '提案与原始授权或本轮操作不一致，请重新发起。')
}
