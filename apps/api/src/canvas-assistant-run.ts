import { randomUUID } from 'node:crypto'
import { isJsonValue } from './mp-005-contract.js'
import { AccessError } from './access-policy.js'
import type { AssistantHttpScope } from './canvas-assistant-http.js'
import { assistantScopeOf } from './canvas-assistant-http.js'
import {
  AssistantError,
  assistantFail,
  changeSummary,
  createToolContext,
  grantedToolDefinitions,
  planToolCalls,
  type AssistantGrantRecord,
  type AssistantScope,
  type AssistantToolCall,
} from './canvas-assistant/index.js'
import type { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import type { CanvasDatabaseService } from './canvas-database.service.js'
import type { IdentityService } from './identity.service.js'
import { platformTraceId } from './mp-005-contract.js'
import type { RunAssistantPayload } from './canvas-assistant/index.js'
import { currentTraceId } from './observability-context.js'
import { resolveApiConfig } from './platform-readiness.js'
import { ModelGatewayClient } from './model-gateway.client.js'
import type { CanvasProject } from './canvas/index.ts'

export type AssistantAuditInput = {
  action: string
  outcome: 'ok' | 'denied' | 'error'
  grantId?: string
  changeId?: string
  toolName?: string
  reason?: string
  details: Record<string, unknown>
}

export type AssistantRunDeps = {
  readonly scope: AssistantHttpScope
  readonly canvasId: string
  readonly input: RunAssistantPayload
  readonly canvases: CanvasDatabaseService
  readonly assistants: CanvasAssistantDatabaseService
  readonly identity: IdentityService
  readonly audit: (entry: AssistantAuditInput) => Promise<void>
  readonly auditSafe: (entry: AssistantAuditInput) => Promise<void>
}

export type ParsedOutput = { text: string; toolCalls: AssistantToolCall[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validCallText(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128
}

function parseToolCall(value: unknown): AssistantToolCall | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => key !== 'id' && key !== 'name' && key !== 'arguments')) {
    return undefined
  }
  if (!validCallText(value.id) || !validCallText(value.name)) return undefined
  if (!isRecord(value.arguments) || !isJsonValue(value.arguments)) return undefined
  return { id: value.id, name: value.name, arguments: value.arguments }
}

export function parseInvocationOutput(output: unknown): ParsedOutput | undefined {
  if (!isRecord(output)) return undefined
  if (typeof output.text !== 'string' || output.text.length > 20_000) return undefined
  if (output.toolCalls === undefined) return { text: output.text, toolCalls: [] }
  if (!Array.isArray(output.toolCalls) || output.toolCalls.length > 16) return undefined
  const toolCalls: AssistantToolCall[] = []
  for (const raw of output.toolCalls) {
    const parsed = parseToolCall(raw)
    if (!parsed) return undefined
    toolCalls.push(parsed)
  }
  return { text: output.text, toolCalls }
}

function invocationFailureReason(invocation: { error: { code: string } | null; status: string }): string {
  return invocation.error?.code ?? `invocation_${invocation.status}`
}

function outputOf(deps: AssistantRunDeps, invocation: { output: unknown }): ParsedOutput {
  const parsed = parseInvocationOutput(invocation.output)
  if (!parsed) return assistantFail('ASSISTANT_INVOCATION_FAILED', '模型输出格式不合法')
  return parsed
}

type LoadedGrant = AssistantGrantRecord | null

function grantTools(grant: LoadedGrant) {
  if (!grant) return undefined
  return grantedToolDefinitions(grant.allowedTools).map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
  }))
}

function gatewayInput(messages: RunAssistantPayload['messages'], tools: unknown) {
  return tools === undefined ? { messages } : { tools, messages }
}

async function loadActiveGrant(deps: AssistantRunDeps, scope: AssistantScope): Promise<LoadedGrant> {
  const { input, canvasId } = deps
  if (input.grantId === undefined) return null
  const store = await deps.assistants.store()
  const grant = await store.getGrant({ scope, canvasId, grantId: input.grantId })
  if (!grant) {
    await deps.auditSafe({
      action: 'assistant.run',
      outcome: 'denied',
      grantId: input.grantId,
      reason: 'ASSISTANT_GRANT_NOT_FOUND',
      details: { profileKey: input.profileKey, purpose: input.purpose },
    })
    return assistantFail('ASSISTANT_GRANT_NOT_FOUND', '画布助手授权不存在或无权访问')
  }
  if (grant.status !== 'active') {
    await deps.auditSafe({
      action: 'assistant.run',
      outcome: 'denied',
      grantId: grant.id,
      reason: 'ASSISTANT_GRANT_REVOKED',
      details: { profileKey: input.profileKey, purpose: input.purpose },
    })
    return assistantFail('ASSISTANT_GRANT_REVOKED', '画布助手授权已撤销')
  }
  return grant
}

type InvocationLike = {
  invocationId: string
  status: string
  profileKey: string
  provider: string
  modelId: string
  usage: unknown
  output: unknown
  error: { code: string } | null
}

async function invokeModel(
  deps: AssistantRunDeps,
  scope: AssistantScope,
  tools: ReturnType<typeof grantTools>,
): Promise<InvocationLike> {
  const client = new ModelGatewayClient(
    resolveApiConfig(process.env).platform,
    deps.identity.serviceJwtConfig(),
  )
  const { input } = deps
  const traceId = platformTraceId(currentTraceId())
  try {
    const result = await client.submitInvocation(
      { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
      {
        purpose: input.purpose,
        profileKey: input.profileKey,
        idempotencyKey: input.idempotencyKey ?? `asst-${randomUUID()}`,
        parameters: input.parameters,
        input: gatewayInput(input.messages, tools),
      },
      traceId,
    )
    return result.invocation
  } catch (error) {
    if (error instanceof AccessError) {
      await deps.auditSafe({
        action: 'assistant.run',
        outcome: 'error',
        reason: error.code,
        details: { profileKey: input.profileKey, purpose: input.purpose },
      })
      throw error
    }
    throw error
  }
}

async function failInvocation(
  deps: AssistantRunDeps,
  grant: LoadedGrant,
  invocation: InvocationLike,
  reason: string,
  message: string,
): Promise<never> {
  await deps.auditSafe({
    action: 'assistant.run',
    outcome: 'error',
    ...(grant ? { grantId: grant.id } : {}),
    reason,
    details: {
      invocationId: invocation.invocationId,
      profileKey: invocation.profileKey,
      modelId: invocation.modelId,
      status: invocation.status,
      errorCode: reason,
    },
  })
  return assistantFail('ASSISTANT_INVOCATION_FAILED', message)
}

type PlanResult = {
  operations: ReturnType<typeof createToolContext>['operations']
  results: ReturnType<typeof createToolContext>['toolResults']
  afterDocument: ReturnType<typeof createToolContext>['document']
  beforeDocument: ReturnType<typeof createToolContext>['document']
}

type PlanInput = {
  canvas: CanvasProject
  grant: LoadedGrant
  parsed: ParsedOutput
  invocation: InvocationLike
}

async function auditPlanFailure(
  deps: AssistantRunDeps,
  grant: LoadedGrant,
  invocation: InvocationLike,
  error: unknown,
): Promise<void> {
  if (!(error instanceof AssistantError)) return
  const fields = {
    action: 'assistant.run',
    outcome: 'denied' as const,
    ...(grant ? { grantId: grant.id } : {}),
    ...(error.toolName ? { toolName: error.toolName } : {}),
    reason: error.code,
    details: {
      invocationId: invocation.invocationId,
      profileKey: invocation.profileKey,
      modelId: invocation.modelId,
      ...(error.toolName ? { toolName: error.toolName } : {}),
    },
  }
  await deps.auditSafe(fields)
  if (error.toolName) {
    await deps.auditSafe({ ...fields, action: 'tool.call', outcome: 'denied' })
  }
}

async function planCalls(deps: AssistantRunDeps, input: PlanInput): Promise<PlanResult> {
  const { canvas, grant, parsed, invocation } = input
  const beforeDocument = structuredClone(canvas.document)
  const context = createToolContext({
    document: canvas.document,
    canvasId: canvas.id,
    version: canvas.version,
    allowedTools: grant?.allowedTools ?? [],
    allowedNodeIds: grant?.allowedNodeIds ?? [],
  })
  try {
    planToolCalls(context, parsed.toolCalls)
  } catch (error) {
    await auditPlanFailure(deps, grant, invocation, error)
    throw error
  }
  return {
    operations: context.operations,
    results: context.toolResults,
    afterDocument: context.document,
    beforeDocument,
  }
}

async function persistChange(
  deps: AssistantRunDeps,
  scope: AssistantScope,
  canvas: CanvasProject,
  grant: LoadedGrant,
  planned: PlanResult,
) {
  if (planned.operations.length === 0) return null
  if (!grant) return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '工具未授权')
  const store = await deps.assistants.store()
  return store.createChange({
    scope,
    canvasId: deps.canvasId,
    grantId: grant.id,
    baseVersion: canvas.version,
    summary: changeSummary(planned.operations),
    operations: planned.operations,
    beforeDocument: planned.beforeDocument,
    afterDocument: planned.afterDocument,
  })
}

async function auditSuccess(
  deps: AssistantRunDeps,
  grant: LoadedGrant,
  planned: PlanResult,
  changeId: string | null,
  invocation: InvocationLike,
): Promise<void> {
  await deps.audit({
    action: 'assistant.run',
    outcome: 'ok',
    ...(grant ? { grantId: grant.id } : {}),
    ...(changeId ? { changeId } : {}),
    details: {
      invocationId: invocation.invocationId,
      profileKey: invocation.profileKey,
      modelId: invocation.modelId,
      toolCallCount: planned.results.length,
      changeId,
    },
  })
  for (const result of planned.results) {
    await deps.audit({
      action: 'tool.call',
      outcome: 'ok',
      ...(grant ? { grantId: grant.id } : {}),
      ...(changeId ? { changeId } : {}),
      toolName: result.name,
      details: { invocationId: invocation.invocationId, kind: result.kind, callId: result.callId },
    })
  }
}

export async function runCanvasAssistant(deps: AssistantRunDeps) {
  const scope = assistantScopeOf(deps.scope)
  const canvasStore = await deps.canvases.store()
  const canvas = await canvasStore.open({
    scope: {
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      ownerNamespace: scope.ownerNamespace,
    },
    projectId: deps.canvasId,
  })
  const grant = await loadActiveGrant(deps, scope)
  const tools = grantTools(grant)
  const invocation = await invokeModel(deps, scope, tools)
  if (invocation.status !== 'succeeded') {
    return failInvocation(
      deps,
      grant,
      invocation,
      invocationFailureReason(invocation),
      `模型调用未成功：${invocationFailureReason(invocation)}`,
    )
  }
  const parsed = outputOf(deps, invocation)
  const planned = await planCalls(deps, { canvas, grant, parsed, invocation })
  const change = await persistChange(deps, scope, canvas, grant, planned)
  await auditSuccess(deps, grant, planned, change?.id ?? null, invocation)
  return {
    status: 200,
    body: {
      status: 'ok',
      reply: parsed.text,
      invocation: {
        invocationId: invocation.invocationId,
        status: invocation.status,
        profileKey: invocation.profileKey,
        provider: invocation.provider,
        modelId: invocation.modelId,
        usage: invocation.usage,
      },
      toolResults: planned.results,
      change,
      canvasVersion: canvas.version,
    },
  }
}
