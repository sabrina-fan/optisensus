import { accessFail } from '../access-policy.js'
import type { DialogExtras } from '../canvas-assistant/dialog-tools.js'
import type { bindTurn } from './turn-binding.js'
import { digest, type TurnMode } from '../canvas-assistant/turn-key.js'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  assistantFail,
  type AssistantScope,
  type AssistantChangeView,
  type AssistantToolContext,
} from '../canvas-assistant/index.js'
import { appendAuditRecord } from './audit.js'
import { lockActiveGrant, createChangeRecord, type CreateChangeRecordInput } from './changes.js'
import { scopeWhere } from './records.js'

type TurnKey = { scope: AssistantScope; canvasId: string; id: string }
type ResponseData = DialogExtras & {
  status: 'ok'
  reply: string
  invocation: {
    invocationId: string
    status: string
    profileKey: string
    provider: string
    modelId: string
    usage: unknown
  }
  toolResults: AssistantToolContext['toolResults']
  canvasVersion: number
}
type Conversation = { grantId: string | null; previousId: string | null; messages: Record<string, unknown>[] }
type Receipt = {
  closed?: boolean
  conversation: Conversation
  fingerprint: string
  body: ResponseData & { change: AssistantChangeView | null }
}
type Completion = TurnKey & {
  toolInvocationIds: string[]
  conversation: Conversation
  fingerprint: string
  grantId?: string
  traceId?: string
  binding?: ReturnType<typeof bindTurn>
  proposal?: CreateChangeRecordInput
  response: ResponseData
}

export async function readTurn(client: BusinessModels, key: TurnKey): Promise<Receipt | null> {
  const row = await client.canvasAssistantAudit.findFirst({
    where: {
      ...scopeWhere(key.scope),
      canvasId: key.canvasId,
      id: key.id,
      action: 'assistant.run',
      outcome: 'ok',
    },
  })
  if (!row) return null
  const details = row.details as Record<string, unknown>
  if (typeof details.receipt !== 'string') return assistantFail('INVALID_ASSISTANT_INPUT', '回执不可用')
  const receipt = JSON.parse(details.receipt) as Receipt
  if (receipt.body.questions || receipt.body.pendingApproval) {
    receipt.closed = Boolean(
      await client.canvasAssistantAudit.findFirst({
        where: {
          ...scopeWhere(key.scope),
          canvasId: key.canvasId,
          id: 'request_dialog_' + key.id,
          action: 'assistant.request',
        },
        select: { id: true },
      }),
    )
  }
  return receipt
}

async function commitTurn(tx: BusinessModels, input: Completion): Promise<Receipt> {
  const { scope, canvasId, grantId, traceId, response } = input
  if (grantId) await lockActiveGrant(tx, { scope, canvasId, grantId })
  const change = input.proposal ? await createChangeRecord(tx, input.proposal, 'turn') : null
  const receipt = {
    conversation: input.conversation,
    fingerprint: input.fingerprint,
    body: { ...response, change },
  }
  const common = {
    scope,
    canvasId,
    outcome: 'ok' as const,
    ...(traceId ? { traceId } : {}),
    ...(grantId ? { grantId } : {}),
    ...(change ? { changeId: change.id } : {}),
  }
  const { invocationId, profileKey, modelId } = response.invocation
  await appendAuditRecord(tx, {
    ...common,
    id: input.id,
    action: 'assistant.run',
    details: {
      invocationId,
      profileKey,
      modelId,
      toolCallCount: response.toolResults.length,
      changeId: change?.id ?? null,
      ...(input.binding ? { binding: input.binding } : {}),
      receipt: JSON.stringify(receipt),
    },
  })
  for (const [index, result] of response.toolResults.entries()) {
    await appendAuditRecord(tx, {
      ...common,
      action: 'tool.call',
      toolName: result.name,
      details: { invocationId: input.toolInvocationIds[index], kind: result.kind, callId: result.callId },
    })
  }
  return receipt
}

export async function finishTurn(client: ConnectedBusinessClient, input: Completion): Promise<Receipt> {
  try {
    return await client.$transaction((tx) => commitTurn(tx, input))
  } catch (error) {
    // A concurrent winner committed the receipt and proposal together.
    const existing = await readTurn(client, input)
    if (!existing) throw error
    return existing
  }
}

// Bind the request before the first remote call. A crash, timeout or rejected
// proposal must not free its key for a different payload or canvas revision.
export async function beginTurn(
  client: BusinessModels,
  input: TurnKey & { fingerprint: string; version: number; instruction?: string },
): Promise<TurnMode> {
  const { scope, canvasId, fingerprint, version } = input
  // 按受理时的工作空间设置锁定请求。只持久化指纹，旧请求按未配置处理。
  const instructionDigest = input.instruction ? digest(input.instruction) : undefined
  const id = 'request_' + input.id
  try {
    await appendAuditRecord(client, {
      id,
      scope,
      canvasId,
      action: 'assistant.request',
      outcome: 'ok',
      details: { fingerprint, version, ...(instructionDigest && { instructionDigest }) },
    })
    return 'initial'
  } catch (error) {
    const row = await client.canvasAssistantAudit.findFirst({
      where: { ...scopeWhere(scope), canvasId, id, action: 'assistant.request' },
    })
    if (!row) throw error
    const details = row.details as Record<string, unknown>
    if (details.fingerprint !== fingerprint)
      return assistantFail('INVALID_ASSISTANT_INPUT', '同一请求键不能更换请求内容')
    if (details.version !== version) return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
    // 预算拒绝发生在受理前，没有中台原单。重放必须保留拒绝，不能在充值后补交。
    if (
      await client.canvasAssistantAudit.findFirst({
        where: {
          ...scopeWhere(scope),
          canvasId,
          id: 'budget_' + input.id,
          action: 'assistant.run',
          reason: 'BUDGET_EXCEEDED',
        },
        select: { id: true },
      })
    )
      accessFail('BUDGET_EXCEEDED', '用户预算不足，暂停提交', 409, 'budget_exceeded')
    return details.instructionDigest === instructionDigest ? 'recover' : 'lookup-only'
  }
}
