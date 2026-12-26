import { AccessError } from '../access-policy.js'
import {
  AssistantError,
  createToolContext,
  grantedToolDefinitions,
  planToolCalls,
  type AssistantToolCall,
} from '../canvas-assistant/index.js'
import { parseInvocationOutput, type ParsedOutput } from '../canvas-assistant-run.js'
import { createEmptyCanvasDocument, parseCanvasDocument, type CanvasDocument } from '../canvas/index.js'
import type { ModelGatewayApi } from '../platform-gateway.service.js'
import type { ModelInvocationView } from '../mp-005-views.js'
import type {
  EvaluationBatch,
  EvaluationCase,
  EvaluationScope,
  EvaluationToolEvidence,
  EvaluationUsage,
  EvaluationVersions,
  NewEvaluationRecord,
} from '../agent-evaluation-store/index.js'
import { sanitizeJson, sanitizeRecordOf, sanitizeText } from './sanitize.js'

export type ExecuteCaseInput = {
  readonly scope: EvaluationScope
  readonly batch: EvaluationBatch
  readonly caseItem: EvaluationCase
  readonly recordId: string
  readonly traceId: string
  readonly gateway: Pick<ModelGatewayApi, 'submitInvocation'>
}

const EMPTY_USAGE: EvaluationUsage = {
  inputTokens: null,
  outputTokens: null,
  totalTokens: null,
  providerFeeMicros: null,
}

function safeErrorCode(error: unknown): string {
  if (error instanceof AccessError) return error.code.slice(0, 128)
  if (error instanceof AssistantError) return error.code.slice(0, 128)
  return 'EVALUATION_MODEL_FAILED'
}

function usageOf(invocation: ModelInvocationView | undefined): EvaluationUsage {
  const usage = invocation?.usage
  if (usage === null || usage === undefined) return EMPTY_USAGE
  return {
    inputTokens: usage.inputTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
    totalTokens: usage.totalTokens ?? null,
    providerFeeMicros: usage.providerFeeMicros ?? null,
  }
}

function versionsOf(batch: EvaluationBatch, invocation: ModelInvocationView | undefined): EvaluationVersions {
  if (invocation === undefined) {
    return {
      purpose: batch.purpose,
      profileKey: batch.profileKey,
      configVersion: 0,
      provider: 'unknown',
      modelId: 'unknown',
    }
  }
  return {
    purpose: invocation.purpose,
    profileKey: invocation.profileKey,
    configVersion: invocation.configVersion,
    provider: invocation.provider,
    modelId: invocation.modelId,
  }
}

function sampleOf(item: EvaluationCase): Record<string, unknown> {
  return {
    messages: sanitizeJson(item.messages),
    criteria: item.criteria === null ? null : sanitizeText(item.criteria),
    document: item.document === null ? null : sanitizeJson(item.document),
  }
}

function baseRecord(
  input: ExecuteCaseInput,
  fields: {
    recordStatus: 'completed' | 'failed'
    invocation: ModelInvocationView | undefined
    errorCode: string | null
    reply: string
    evidence: EvaluationToolEvidence[]
  },
): NewEvaluationRecord {
  return {
    id: input.recordId,
    batchId: input.batch.id,
    caseKey: input.caseItem.caseKey,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: 'ic',
    userId: input.scope.userId,
    traceId: input.traceId.slice(0, 128),
    invocationId: fields.invocation?.invocationId ?? null,
    recordStatus: fields.recordStatus,
    errorCode: fields.errorCode,
    sample: sampleOf(input.caseItem),
    criteria: input.caseItem.criteria === null ? null : sanitizeText(input.caseItem.criteria),
    reply: sanitizeText(fields.reply),
    toolEvidence: fields.evidence,
    versions: versionsOf(input.batch, fields.invocation),
    usage: usageOf(fields.invocation),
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
  }
}

function gatewayInput(batch: EvaluationBatch, item: EvaluationCase): Record<string, unknown> {
  const messages = sanitizeJson(item.messages)
  if (batch.allowedTools.length === 0) return { messages }
  const tools = grantedToolDefinitions(batch.allowedTools).map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }))
  return { tools, messages }
}

function documentOf(item: EvaluationCase): CanvasDocument {
  if (item.document === null) return createEmptyCanvasDocument()
  return parseCanvasDocument(item.document)
}

function evidenceOf(
  batch: EvaluationBatch,
  item: EvaluationCase,
  parsed: ParsedOutput,
): EvaluationToolEvidence[] {
  const context = createToolContext({
    document: documentOf(item),
    canvasId: `evaluation-${batch.id}`.slice(0, 128),
    version: 1,
    allowedTools: batch.allowedTools,
    allowedNodeIds: batch.allowedNodeIds,
  })
  planToolCalls(context, parsed.toolCalls)
  return parsed.toolCalls.map((call: AssistantToolCall) => {
    const result = context.toolResults.find((entry) => entry.callId === call.id)
    return {
      callId: call.id,
      name: call.name,
      kind: result?.kind ?? 'write',
      arguments: sanitizeRecordOf(call.arguments),
      result: sanitizeRecordOf(result?.result ?? {}),
    }
  })
}

function completeRecord(
  input: ExecuteCaseInput,
  invocation: ModelInvocationView,
  parsed: ParsedOutput,
): NewEvaluationRecord {
  try {
    return baseRecord(input, {
      recordStatus: 'completed',
      invocation,
      errorCode: null,
      reply: parsed.text,
      evidence: evidenceOf(input.batch, input.caseItem, parsed),
    })
  } catch (error) {
    return baseRecord(input, {
      recordStatus: 'failed',
      invocation,
      errorCode: safeErrorCode(error),
      reply: parsed.text,
      evidence: [],
    })
  }
}

function failedRecord(
  input: ExecuteCaseInput,
  invocation: ModelInvocationView | undefined,
  error: unknown,
  reply = '',
): NewEvaluationRecord {
  return baseRecord(input, {
    recordStatus: 'failed',
    invocation,
    errorCode: safeErrorCode(error),
    reply,
    evidence: [],
  })
}

export async function executeEvaluationCase(input: ExecuteCaseInput): Promise<NewEvaluationRecord> {
  let invocation: ModelInvocationView
  try {
    const result = await input.gateway.submitInvocation(
      { ownerNamespace: input.scope.ownerNamespace, actorId: input.scope.userId },
      {
        purpose: input.batch.purpose,
        profileKey: input.batch.profileKey,
        idempotencyKey: `eval-${input.recordId}`,
        parameters: sanitizeRecordOf(input.batch.parameters),
        input: gatewayInput(input.batch, input.caseItem),
      },
      input.traceId,
    )
    invocation = result.invocation
  } catch (error) {
    return failedRecord(input, undefined, error)
  }
  if (invocation.status !== 'succeeded') {
    const code = invocation.error?.code ?? `INVOCATION_${invocation.status.toUpperCase()}`
    return baseRecord(input, {
      recordStatus: 'failed',
      invocation,
      errorCode: code.slice(0, 128),
      reply: '',
      evidence: [],
    })
  }
  const parsed = parseInvocationOutput(invocation.output)
  if (parsed === undefined) {
    return failedRecord(input, invocation, new Error('EVALUATION_OUTPUT_INVALID'))
  }
  return completeRecord(input, invocation, parsed)
}
