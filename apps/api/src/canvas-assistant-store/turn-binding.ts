import { isDeepStrictEqual } from 'node:util'
import { withRenderNode } from '../canvas-assistant/render-node.js'
import { turnId } from '../canvas-assistant/turn-key.js'
import type { CanvasDocument } from '../canvas/index.js'
import type { BusinessModels } from '@optisensus/database'
import { canonicalJson, sha256Hex } from '../mp-003-contract-common.js'
import {
  assistantFail,
  type AssistantGrantRecord,
  type AssistantOperation,
} from '../canvas-assistant/index.js'
import type { HistoryBinding } from '../canvas-assistant/types.js'
import type { TurnBoundary } from '../canvas-assistant/turn-scope.js'
import { isMediaTool } from '../canvas-assistant/media.js'
import { scopeWhere, type Row } from './records.js'

export type CheckMediaAccess = (grant: AssistantGrantRecord, media: HistoryBinding) => Promise<void>
type Proposal = {
  baseVersion: number
  beforeDocument: unknown
  afterDocument: unknown
  operations: readonly AssistantOperation[]
}

// JSONB changes key order. Include the complete documents, not just the displayed diff.
export function bindTurn(
  boundary: TurnBoundary | { media: HistoryBinding },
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
  checkMedia?: CheckMediaAccess,
) {
  const audit = await tx.canvasAssistantAudit.findFirst({
    where: {
      ...scopeWhere(grant),
      canvasId: grant.canvasId,
      changeId: String(row.id),
      action: 'assistant.run',
      outcome: 'ok',
    },
    select: { id: true, details: true, grantId: true },
  })
  if (!audit) return verifyIndependentChange(tx, grant, row)
  if (audit.grantId !== grant.id) return forbidden()
  const details = audit.details as Record<string, unknown>
  const proof = details.binding as ReturnType<typeof bindTurn> | undefined
  if (!proof) return legacyRender(grant, row, { id: audit.id, receipt: details.receipt }, checkMedia)
  if (proof.fingerprint !== bindTurn(proof.boundary, grant, row as Proposal, projectName).fingerprint)
    forbidden()
  if ('media' in proof.boundary) {
    verifyMediaChange(grant, row)
    if (!checkMedia) return forbidden()
    await checkMedia(grant, proof.boundary.media)
    return
  }
  return proof.boundary.turnScope.mode
}

// Only Popost could create a media change before per-turn proofs were introduced.
async function legacyRender(
  grant: AssistantGrantRecord,
  row: Row,
  details: Row,
  checkMedia?: CheckMediaAccess,
) {
  const operation = verifyMediaChange(grant, row)
  if (!checkMedia || operation.tool !== 'popost_render' || typeof details.receipt !== 'string')
    return forbidden()
  const media = legacyMedia(grant, row, operation, details.receipt)
  const after = row.afterDocument as CanvasDocument
  const key = after.nodes.at(-1)?.metadata.popostTurnKey
  if (typeof key !== 'string' || turnId(scopeWhere(grant), grant.canvasId, key) !== details.id)
    return forbidden()
  const expected = withRenderNode(
    row.beforeDocument as CanvasDocument,
    operation.targetIds[0]!,
    key,
    media.title,
  )
  if (!isDeepStrictEqual(expected, after)) return forbidden()
  await checkMedia(grant, media.binding)
}

function legacyMedia(grant: AssistantGrantRecord, row: Row, operation: AssistantOperation, receipt: string) {
  const { conversation, body } = JSON.parse(receipt) as {
    conversation: {
      media?: HistoryBinding
      grantId?: string
      messages: { toolCalls?: { name: string; arguments: Row }[] }[]
    }
    body: { toolResults: { name: string; result: Row }[]; change?: { id: string } }
  }
  if (!conversation.media || conversation.grantId !== grant.id || body.change?.id !== row.id)
    return forbidden()
  const tool = body.toolResults.at(-1)
  if (
    tool?.name !== operation.tool ||
    tool.result.status !== 'succeeded' ||
    tool.result.nodeId !== operation.targetIds[0]
  )
    return forbidden()
  return { binding: conversation.media, title: renderTitle(conversation.messages, operation.tool) }
}

function renderTitle(messages: { toolCalls?: { name: string; arguments: Row }[] }[], tool: string) {
  const call = messages.at(-2)?.toolCalls?.[0]
  if (call?.name !== tool || typeof call.arguments.title !== 'string') return forbidden()
  return call.arguments.title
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
  return operations[0]!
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
