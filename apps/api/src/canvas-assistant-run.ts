import { invokeModel, type InvocationLike, type AssistantAuditInput } from './canvas-assistant-gateway.js'
import {
  assistantPrompt,
  requestedTools,
  grantTools,
  protocol,
  nextMessages,
} from './canvas-assistant-prompt.js'
import { createHash, randomUUID } from 'node:crypto'
import { isJsonValue } from './mp-005-contract.js'
import type { AssistantHttpScope } from './canvas-assistant-http.js'
import { assistantScopeOf } from './canvas-assistant-http.js'
import {
  AssistantError,
  assistantFail,
  changeSummary,
  createToolContext,
  planToolCalls,
  type AssistantGrantRecord,
  type AssistantScope,
  type AssistantToolCall,
} from './canvas-assistant/index.js'
import type { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import type { CanvasDatabaseService } from './canvas-database.service.js'
import type { RunAssistantPayload } from './canvas-assistant/index.js'
import { currentTraceId } from './observability-context.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'
import type { CanvasProject } from './canvas/index.ts'

export type AssistantRunDeps = {
  readonly scope: AssistantHttpScope
  readonly canvasId: string
  readonly input: RunAssistantPayload
  readonly canvases: CanvasDatabaseService
  readonly assistants: CanvasAssistantDatabaseService
  readonly gateway: PlatformGatewayService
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

type LoadedGrant = AssistantGrantRecord | null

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
    allowedTools: requestedTools(grant, deps.input.messages[0].content),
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

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function verifiedBody<T>(receipt: { fingerprint: string; body: T }, fingerprint: string) {
  if (receipt.fingerprint !== fingerprint)
    return assistantFail('INVALID_ASSISTANT_INPUT', '同一请求键不能更换请求内容')
  return { status: 200, body: receipt.body }
}

async function history(deps: AssistantRunDeps, scope: AssistantScope, previousId: string | null) {
  const store = await deps.assistants.store()
  const turns: Record<string, unknown>[][] = []
  let id = previousId
  while (id && turns.length < 9) {
    const receipt = await store.readTurn({ scope, canvasId: deps.canvasId, id })
    if (
      !receipt ||
      receipt.conversation.grantId !== (deps.input.grantId ?? null) ||
      receipt.body.invocation.profileKey !== deps.input.profileKey
    ) {
      return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '对话不在当前授权范围')
    }
    turns.unshift(receipt.conversation.messages)
    id = receipt.conversation.previousId
  }
  return turns.flat()
}

type TurnInput = {
  scope: AssistantScope
  grant: LoadedGrant
  canvas: CanvasProject
  key: { scope: AssistantScope; canvasId: string; id: string }
  fingerprint: string
}

async function beginRequest(deps: AssistantRunDeps, turn: TurnInput) {
  if (!deps.input.idempotencyKey) return false
  const store = await deps.assistants.store()
  return store.beginTurn({ ...turn.key, fingerprint: turn.fingerprint, version: turn.canvas.version })
}

async function runSteps(deps: AssistantRunDeps, turn: TurnInput, prior: Record<string, unknown>[]) {
  const { scope, grant, canvas, key, fingerprint } = turn
  const tools = grantTools(grant, deps.input.messages[0].content)
  const prompt = assistantPrompt(canvas, grant, deps.input, tools?.map((tool) => tool.name) ?? [])
  const [system, current] = prompt.messages
  const recovering = await beginRequest(deps, turn)
  const transcript: Record<string, unknown>[] = [{ role: 'user', content: prompt.user }]
  const results: PlanResult['results'] = []
  const toolInvocationIds: string[] = []
  const seen = new Set<string>()
  let active: Record<string, unknown>[] = [current]
  for (let step = 0; step < 12; step++) {
    await loadActiveGrant(deps, scope)
    const stepKey = 'asst-' + digest([key.id, fingerprint, canvas.version, step])
    const invocation = await invokeModel(deps, scope, {
      tools,
      idempotencyKey: stepKey,
      messages: [system, ...prior, ...active],
      recovering,
    })
    if (invocation.status !== 'succeeded') {
      const reason = invocationFailureReason(invocation)
      return failInvocation(deps, grant, invocation, reason, '模型调用未成功：' + reason)
    }
    const parsed = parseInvocationOutput(invocation.output)
    if (!parsed) return failInvocation(deps, grant, invocation, 'invalid_response', '模型输出格式不合法')
    const plan = await planCalls(deps, { canvas, grant, parsed, invocation })
    transcript.push(...protocol(parsed, plan.results))
    results.push(...plan.results)
    toolInvocationIds.push(...plan.results.map(() => invocation.invocationId))
    if (parsed.text.trim() || plan.operations.length) {
      return { toolInvocationIds, transcript, invocation, parsed, planned: { ...plan, results } }
    }
    const last = plan.results.at(-1)
    const signature = digest(parsed.toolCalls.map(({ name, arguments: args }) => [name, args]))
    if (!last || seen.has(signature))
      return failInvocation(deps, grant, invocation, 'empty_or_repeated_response', '模型没有返回有效的新结果')
    seen.add(signature)
    active = nextMessages(transcript, last, prompt.context)
  }
  return assistantFail('ASSISTANT_INVOCATION_FAILED', '工具调用超过步数上限')
}

async function saveTurn(
  deps: AssistantRunDeps,
  turn: TurnInput,
  completed: Awaited<ReturnType<typeof runSteps>>,
  previousId: string | null,
) {
  const { scope, grant, canvas, key, fingerprint } = turn
  const { transcript, invocation, parsed, planned } = completed
  const traceId = currentTraceId()
  const proposal =
    planned.operations.length && grant
      ? {
          scope,
          canvasId: canvas.id,
          grantId: grant.id,
          baseVersion: canvas.version,
          summary: changeSummary(planned.operations),
          operations: planned.operations,
          beforeDocument: planned.beforeDocument,
          afterDocument: planned.afterDocument,
        }
      : undefined
  const store = await deps.assistants.store()
  const receipt = await store.finishTurn({
    ...key,
    toolInvocationIds: completed.toolInvocationIds,
    fingerprint,
    conversation: {
      previousId,
      grantId: grant?.id ?? null,
      messages: transcript,
    },
    ...(grant ? { grantId: grant.id } : {}),
    ...(traceId ? { traceId } : {}),
    ...(proposal ? { proposal } : {}),
    response: {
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
      canvasVersion: canvas.version,
    },
  })
  return verifiedBody(receipt, fingerprint)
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
  const store = await deps.assistants.store()
  const key = {
    scope,
    canvasId: canvas.id,
    id: 'aud_' + digest([scope, canvas.id, deps.input.idempotencyKey ?? randomUUID()]),
  }
  const fingerprint = digest(deps.input)
  const turn = { scope, grant, canvas, key, fingerprint }
  const running = inFlight.get(key.id)
  if (running) {
    if (running.fingerprint !== fingerprint)
      return assistantFail('INVALID_ASSISTANT_INPUT', '同一请求键不能更换请求内容')
    return running.result
  }
  const result = executeTurn(deps, turn, store)
  inFlight.set(key.id, { fingerprint, result })
  try {
    return await result
  } finally {
    inFlight.delete(key.id)
  }
}

const inFlight = new Map<string, { fingerprint: string; result: ReturnType<typeof executeTurn> }>()

async function executeTurn(
  deps: AssistantRunDeps,
  turn: TurnInput,
  store: Awaited<ReturnType<CanvasAssistantDatabaseService['store']>>,
) {
  const { scope, canvas, key, fingerprint } = turn
  const existing = await store.readTurn(key)
  if (existing) return verifiedBody(existing, fingerprint)

  const previousId = deps.input.previousTurnKey
    ? 'aud_' + digest([scope, canvas.id, deps.input.previousTurnKey])
    : null
  const prior = await history(deps, scope, previousId)
  const completed = await runSteps(deps, turn, prior)
  return saveTurn(deps, turn, completed, previousId)
}
