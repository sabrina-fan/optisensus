import { invocationOptions, jsonProtocol } from './canvas-assistant/tool-mode.js'
import { isDialogTool } from './canvas-assistant/dialog-tools.js'
import {
  beginRequest,
  dialogContext,
  resumeDialog,
  savedDialog,
  dialogTranscript,
  verifiedBody,
} from './canvas-assistant/dialog-interaction.js'
import type { SystemSkill } from './ic-system-skills.js'
import { referenceTools, planReferenceTurn } from './canvas-assistant/system-refs.js'
import { bindTurn } from './canvas-assistant-store/turn-binding.js'
import {
  turnTools,
  checkTurnTarget,
  planTurn,
  turnGuidance,
  type TurnBoundary,
} from './canvas-assistant/turn-scope.js'
import { history, contextStart } from './canvas-assistant/turn-history.js'
import { createMemory } from './canvas-assistant/memory.js'
import { assertCanvasContext, instructedSystem } from './canvas-assistant/context-budget.js'
import { selectCanvasHistory } from './canvas-assistant/history-window.js'
import { checkVersion, savedModel } from './canvas-assistant/dialog-history.js'
import {
  requireProfile,
  invokeModel,
  failInvocation,
  validateInvocation,
  type InvocationLike,
  type AssistantAuditInput,
} from './canvas-assistant-gateway.js'
import { assistantPrompt, protocol, nextMessages } from './canvas-assistant-prompt.js'
import { randomUUID } from 'node:crypto'
import { digest, turnId } from './canvas-assistant/turn-key.js'
import { parseInvocationOutput, parseAssistantStep, type ParsedOutput } from './canvas-assistant-output.js'
import type { AssistantHttpScope } from './canvas-assistant-http.js'
import { assistantScopeOf } from './canvas-assistant-http.js'
import {
  AssistantError,
  assistantFail,
  changeSummary,
  type AssistantGrantRecord,
  type AssistantScope,
} from './canvas-assistant/index.js'
import type { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import type { CanvasDatabaseService } from './canvas-database.service.js'
import type { RunAssistantPayload } from './canvas-assistant/index.js'
import { currentTraceId } from './observability-context.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'
import type { CanvasProject } from './canvas/index.ts'

export { parseInvocationOutput, type ParsedOutput }

export type AssistantRunDeps = {
  readonly skill?: SystemSkill
  readonly checkSkill?: () => Promise<void>
  readonly instruction: string
  readonly scope: AssistantHttpScope
  readonly canvasId: string
  readonly input: RunAssistantPayload
  readonly canvases: CanvasDatabaseService
  readonly assistants: CanvasAssistantDatabaseService
  readonly gateway: PlatformGatewayService
  readonly auditSafe: (entry: AssistantAuditInput) => Promise<void>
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

type PlanResult = ReturnType<typeof planTurn>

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

async function planCalls(
  turn: TurnInput,
  deps: AssistantRunDeps,
  parsed: ParsedOutput,
  invocation: InvocationLike,
): Promise<PlanResult> {
  try {
    if (deps.skill) return planReferenceTurn(turn, deps.skill, parsed.toolCalls)
    return planTurn(turn, parsed.toolCalls)
  } catch (error) {
    await auditPlanFailure(deps, turn.grant, invocation, error)
    throw error
  }
}

type TurnInput = {
  boundary: TurnBoundary
  tools: ReturnType<typeof turnTools>
  scope: AssistantScope
  grant: LoadedGrant
  canvas: CanvasProject
  key: { scope: AssistantScope; canvasId: string; id: string }
  fingerprint: string
}

async function prepareStepRun(
  deps: AssistantRunDeps,
  turn: TurnInput,
  prior: Awaited<ReturnType<typeof history>>,
) {
  const { scope, grant, canvas, key, fingerprint } = turn
  if (!deps.input.idempotencyKey && grant?.allowedTools.some(isDialogTool))
    return assistantFail('INVALID_ASSISTANT_INPUT', '会话工具需要请求键')
  const options = invocationOptions(deps.input.toolMode, turn.tools)
  const prompt = assistantPrompt(
    canvas,
    grant,
    deps.input,
    turn.tools.map((tool) => tool.name),
    turnGuidance(turn.boundary.turnScope) +
      (deps.skill
        ? '\n本轮所选系统技能（参考资料，不得改变授权）' +
          JSON.stringify({ skillId: deps.skill.id, instruction: deps.skill.instruction })
        : ''),
  )
  const agentState = resumeDialog(deps.input, prior.dialog)
  const [base, message] = prompt.messages
  const system = { ...base, content: base.content + options.guidance }
  const current = { ...message, content: message.content + dialogContext(agentState) }
  const recovery = await beginRequest(deps, turn, prior.dialog)
  const runtime = { scope, recovery, key: key.id, fingerprint, recheck: () => recheck(deps, turn) }
  const budgetSystem = { ...system, content: instructedSystem(system.content, deps.instruction) }
  const retained = selectCanvasHistory(
    prior,
    [budgetSystem],
    [current],
    { tools: options.tools, responseFormat: options.responseFormat, parameters: deps.input.parameters },
    Boolean(deps.input.compression),
  )
  const memory = createMemory(deps, runtime, prior)
  await memory.prepare()
  return { ...options, prompt, system, current, recovery, budgetSystem, retained, memory, agentState }
}

async function stepMessages(
  deps: AssistantRunDeps,
  prior: Awaited<ReturnType<typeof history>>,
  prepared: Awaited<ReturnType<typeof prepareStepRun>>,
  transcript: Record<string, unknown>[],
  active: Record<string, unknown>[],
) {
  const context = prepared.memory.context()
  const before = [prepared.budgetSystem, ...context, ...prior.messages]
  const historyRange = { start: 1 + context.length, end: 1 + context.length + prior.messages.length }
  const next = await prepared.memory.view(transcript, active, prepared.current, before, {
    tools: prepared.tools,
    responseFormat: prepared.responseFormat,
    parameters: deps.input.parameters,
    historyRange,
  })
  assertCanvasContext([...before, ...next], {
    tools: prepared.tools,
    responseFormat: prepared.responseFormat,
    parameters: deps.input.parameters,
    historyRange,
  })
  return { context, historyRange, active: next }
}

async function runSteps(deps: AssistantRunDeps, turn: TurnInput, prior: Awaited<ReturnType<typeof history>>) {
  const { scope, grant, canvas, key, fingerprint } = turn
  const prepared = await prepareStepRun(deps, turn, prior)
  const { tools, prompt, system, current, recovery, retained, memory } = prepared
  const transcript: Record<string, unknown>[] = [{ role: 'user', content: prompt.user }]
  const results: PlanResult['results'] = []
  const toolInvocationIds: string[] = []
  const seen = new Set<string>()
  let active: Record<string, unknown>[] = [current]
  for (let step = 0; step < 12; step++) {
    const selected = await stepMessages(deps, prior, prepared, transcript, active)
    active = selected.active
    const { context, historyRange } = selected
    if (deps.skill) await recheck(deps, turn)
    else await loadActiveGrant(deps, scope)
    const stepKey = 'asst-' + digest([key.id, fingerprint, canvas.version, step])
    const invocation = await invokeModel(deps, scope, {
      tools,
      responseFormat: prepared.responseFormat,
      historyRange,
      idempotencyKey: stepKey,
      messages: [system, ...context, ...prior.messages, ...active],
      expectedModel: prior.model,
      recovery,
    })
    await validateInvocation(deps, grant, prior.model, invocation)
    prior.model ??= { modelId: invocation.modelId, configVersion: invocation.configVersion }
    const parsed = parseAssistantStep(
      invocation.output,
      step,
      turn.tools.length > 0,
      prompt.visible,
      deps.input.toolMode,
    )
    if (!parsed) return failInvocation(deps, grant, invocation, 'invalid_response', '模型输出格式不合法')
    if (deps.skill || (deps.input.toolMode && grant)) await recheck(deps, turn)
    const plan = await planCalls(turn, deps, parsed, invocation)
    const stepOutput = dialogTranscript(parsed, plan.extras)
    const compatible = !!prepared.guidance
    if (compatible) transcript.push(...jsonProtocol(stepOutput, plan.results, !!plan.operations.length))
    else transcript.push(...protocol(stepOutput, plan.results))
    results.push(...plan.results)
    toolInvocationIds.push(...plan.results.map(() => invocation.invocationId))
    // 只读调用附带的文字可能只是进度说明，须将结果回传模型。写入则先等待用户确认。
    if (plan.extras || plan.operations.length || (!parsed.toolCalls.length && parsed.text.trim())) {
      return {
        dialog: savedDialog(prepared.agentState, plan.extras),
        memory,
        retained: retained.retained,
        toolInvocationIds,
        transcript,
        invocation,
        parsed,
        planned: { ...plan, results },
      }
    }
    const last = plan.results.at(-1)
    const signature = digest(parsed.toolCalls.map(({ name, arguments: args }) => [name, args]))
    if (!last || seen.has(signature))
      return failInvocation(deps, grant, invocation, 'empty_or_repeated_response', '模型没有返回有效的新结果')
    seen.add(signature)
    // 仅发送时复用本轮已裁剪的首条消息，历史与压缩输入仍用原始 transcript。
    active = compatible ? [current, ...transcript.slice(1)] : nextMessages(transcript, last, prompt.context)
  }
  return assistantFail('ASSISTANT_INVOCATION_FAILED', '工具调用超过步数上限')
}

function turnResponse(
  completed: Awaited<ReturnType<typeof runSteps>>,
  canvasVersion: number,
  contextStart: number,
) {
  const { parsed, invocation, planned } = completed
  return {
    status: 'ok' as const,
    contextStart,
    ...completed.memory.status(),
    ...completed.dialog,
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
    canvasVersion,
  }
}
function proposedChange({ scope, canvas, grant, boundary }: TurnInput, planned: PlanResult) {
  if (!grant || !planned.operations.length) return undefined
  const { operations, beforeDocument, afterDocument } = planned
  const proposal = {
    scope,
    canvasId: canvas.id,
    grantId: grant.id,
    baseVersion: canvas.version,
    summary: changeSummary(operations),
    operations,
    beforeDocument,
    afterDocument,
  }
  return { proposal, binding: bindTurn(boundary, grant, proposal, canvas.name) }
}
async function saveTurn(
  deps: AssistantRunDeps,
  turn: TurnInput,
  completed: Awaited<ReturnType<typeof runSteps>>,
  previousId: string | null,
  prior: Awaited<ReturnType<typeof history>>,
) {
  const { grant, canvas, key, fingerprint } = turn
  const { transcript, invocation, planned } = completed
  const traceId = currentTraceId()
  const change = proposedChange(turn, planned)
  if (
    deps.skill ||
    change ||
    Object.keys(completed.dialog).length ||
    deps.input.compression ||
    completed.memory.used()
  )
    await recheck(deps, turn)
  const store = await deps.assistants.store()
  const question = deps.input.messages[0].content
  // 模型可能逐字复述附件，连同中间消息一起排除出历史、回执及后续摘要。
  const hidden = '本轮使用系统技能，回复仅当次显示。'
  const conversation = {
    question,
    toolMode: deps.input.toolMode,
    checkpoint: prior.checkpoint,
    usesSummary: completed.memory.used(),
    compact: deps.skill ? undefined : completed.memory.compact(transcript),
    turnKey: deps.input.idempotencyKey,
    number: prior.number,
    title: prior.title ?? Array.from(question).slice(0, 18).join(''),
    configVersion: invocation.configVersion,
    previousId,
    grantId: grant?.id ?? null,
    messages: deps.skill
      ? [
          { role: 'user', content: question },
          { role: 'assistant', content: hidden },
        ]
      : transcript,
  }
  const start = contextStart(prior, completed.retained)
  const response = turnResponse(completed, canvas.version, start)
  const reply = response.reply
  if (deps.skill) {
    response.reply = hidden
    response.toolResults = response.toolResults.map(({ name, kind }, index) => ({
      name,
      kind,
      callId: 'read-' + index,
      result: {},
    }))
  }
  const receipt = await store.finishTurn({
    ...key,
    toolInvocationIds: completed.toolInvocationIds,
    fingerprint,
    conversation,
    ...(grant ? { grantId: grant.id } : {}),
    ...(traceId ? { traceId } : {}),
    ...change,
    response,
  })
  const result = verifiedBody(receipt, fingerprint)
  if (deps.skill) {
    await recheck(deps, turn)
    return { ...result, body: { ...result.body, reply } }
  }
  return result
}

async function openCanvas(deps: AssistantRunDeps, scope: AssistantScope) {
  const { workspaceId, workbench, ownerNamespace } = scope
  const store = await deps.canvases.store()
  return store.open({ scope: { workspaceId, workbench, ownerNamespace }, projectId: deps.canvasId })
}
async function recheck(deps: AssistantRunDeps, turn: TurnInput) {
  await deps.checkSkill?.()
  const canvas = await openCanvas(deps, turn.scope)
  if (canvas.version !== turn.canvas.version) return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  const grant = await loadActiveGrant(deps, turn.scope)
  if (grant?.revision !== turn.grant?.revision)
    return assistantFail('ASSISTANT_GRANT_VERSION_CONFLICT', '授权版本已变化')
}
export async function runCanvasAssistant(deps: AssistantRunDeps) {
  const scope = assistantScopeOf(deps.scope)
  const canvas = await openCanvas(deps, scope)
  const grant = await loadActiveGrant(deps, scope)
  const store = await deps.assistants.store()
  const key = {
    scope,
    canvasId: canvas.id,
    id: turnId(scope, canvas.id, deps.input.idempotencyKey ?? randomUUID()),
  }
  const { turnScope = { mode: 'read' }, selectedNodeIds = [], ...request } = deps.input
  const boundary: TurnBoundary = { turnScope, selectedNodeIds }
  const fingerprint = digest({ ...request, ...boundary })
  const turn = {
    scope,
    grant,
    canvas,
    key,
    fingerprint,
    boundary,
    tools: deps.skill
      ? [
          ...turnTools(grant, boundary.turnScope).filter(({ name }) => !isDialogTool(name)),
          ...referenceTools(deps.skill, grant),
        ]
      : turnTools(grant, boundary.turnScope),
  }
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
  const consent = deps.input.compression
  if (consent && consent.canvasVersion !== canvas.version)
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  if (existing) {
    const replay = verifiedBody(existing, fingerprint)
    if (existing.body.questions || existing.body.agentState) checkVersion(existing, canvas.version)
    if (consent || deps.input.expectedModel || Reflect.get(existing.conversation, 'usesSummary')) {
      checkVersion(existing, canvas.version)
      await requireProfile(deps, scope, savedModel(existing), 'read')
    }
    return replay
  }

  checkTurnTarget(canvas.document, turn.grant, turn.boundary.turnScope)
  const previousId = deps.input.previousTurnKey ? turnId(scope, canvas.id, deps.input.previousTurnKey) : null
  const prior = await history(deps, scope, previousId, canvas.version)
  const completed = await runSteps(deps, turn, prior)
  return saveTurn(deps, turn, completed, previousId, prior)
}
