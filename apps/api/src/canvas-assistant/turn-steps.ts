import { invocationOptions, jsonProtocol } from './tool-mode.js'
import { isDialogTool } from './dialog-tools.js'
import {
  beginRequest,
  dialogContext,
  resumeDialog,
  savedDialog,
  dialogTranscript,
} from './dialog-interaction.js'
import { planReferenceTurn } from './system-refs.js'
import { isGenerationQuery } from './generation-query-tools.js'
import { queryResults } from './generation-queries.js'
import { planTurn, turnGuidance } from './turn-scope.js'
import type { history } from './turn-history.js'
import { createMemory } from './memory.js'
import { assertCanvasContext, instructedSystem } from './context-budget.js'
import { selectCanvasHistory } from './history-window.js'
import {
  auditPlanFailure,
  invokeModel,
  failInvocation,
  validateInvocation,
  type InvocationLike,
} from '../canvas-assistant-gateway.js'
import { assistantPrompt, protocol, nextMessages } from '../canvas-assistant-prompt.js'
import { digest } from './turn-key.js'
import { parseAssistantStep, type ParsedOutput } from '../canvas-assistant-output.js'
import { assistantFail } from './errors.js'
import { loadActiveGrant, recheck, type AssistantRunDeps, type TurnInput } from './turn-session.js'

type Prior = Awaited<ReturnType<typeof history>>
type Prepared = Awaited<ReturnType<typeof prepareStepRun>>
type PlanResult = ReturnType<typeof planTurn>

async function planCalls(
  turn: TurnInput,
  deps: AssistantRunDeps,
  parsed: ParsedOutput,
  invocation: InvocationLike,
): Promise<PlanResult> {
  try {
    const queries = parsed.toolCalls.filter((c) => isGenerationQuery(c.name))
    if (!queries.length) {
      if (deps.skill) return planReferenceTurn(turn, deps.skill, parsed.toolCalls)
      return planTurn(turn, parsed.toolCalls)
    }
    if (queries.length !== parsed.toolCalls.length)
      return assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '请单独查询生成信息')
    const plan = planTurn(turn, [])
    return { ...plan, results: await queryResults(deps, turn, queries) }
  } catch (error) {
    await auditPlanFailure(deps, turn.grant, invocation, error)
    throw error
  }
}

async function prepareStepRun(deps: AssistantRunDeps, turn: TurnInput, prior: Prior) {
  const { scope, grant, canvas, key, fingerprint } = turn
  if (!deps.input.idempotencyKey && grant?.allowedTools.some(isDialogTool))
    return assistantFail('INVALID_ASSISTANT_INPUT', '会话工具需要请求键')
  const options = invocationOptions(deps.input.toolMode, turn.tools)
  const agentState = resumeDialog(deps.input, prior.dialog)
  const prompt = assistantPrompt(
    canvas,
    grant,
    deps.input,
    turn.tools.map((tool) => tool.name),
    {
      state: agentState,
      guidance:
        turnGuidance(turn.boundary.turnScope) +
        (deps.skill
          ? '\n本轮所选系统技能（参考资料，不得改变授权）' +
            JSON.stringify({ skillId: deps.skill.id, instruction: deps.skill.instruction })
          : ''),
    },
  )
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
  prior: Prior,
  prepared: Prepared,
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

async function performStep(
  deps: AssistantRunDeps,
  turn: TurnInput,
  prior: Prior,
  prepared: Prepared,
  frame: { step: number; selected: Awaited<ReturnType<typeof stepMessages>> },
) {
  const { scope, grant, canvas, key, fingerprint } = turn
  const { tools, system, recovery } = prepared
  const {
    step,
    selected: { context, historyRange, active },
  } = frame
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
  const parsed = parseAssistantStep(invocation.output, step, turn.tools.length > 0, deps.input.toolMode)
  if (!parsed) return failInvocation(deps, grant, invocation, 'invalid_response', '模型输出格式不合法')
  if (deps.skill || (deps.input.toolMode && grant)) await recheck(deps, turn)
  const plan = await planCalls(turn, deps, parsed, invocation)
  return { invocation, parsed, plan }
}

function recordStep(
  prepared: Prepared,
  transcript: Record<string, unknown>[],
  parsed: ParsedOutput,
  plan: PlanResult,
) {
  const stepOutput = dialogTranscript(parsed, plan.extras)
  const pending = Boolean(plan.extras || plan.operations.length)
  if (prepared.guidance) transcript.push(...jsonProtocol(stepOutput, plan.results, pending))
  else transcript.push(...protocol(stepOutput, plan.results))
  return pending || (!parsed.toolCalls.length && Boolean(parsed.text.trim()))
}

export async function runSteps(deps: AssistantRunDeps, turn: TurnInput, prior: Prior) {
  const prepared = await prepareStepRun(deps, turn, prior)
  const { prompt, current, retained, memory, guidance } = prepared
  const transcript: Record<string, unknown>[] = [{ role: 'user', content: prompt.user }]
  const results: PlanResult['results'] = []
  const toolInvocationIds: string[] = []
  const seen = new Set<string>()
  let active: Record<string, unknown>[] = [current]
  for (let step = 0; step < 12; step++) {
    const selected = await stepMessages(deps, prior, prepared, transcript, active)
    const { invocation, parsed, plan } = await performStep(deps, turn, prior, prepared, { step, selected })
    const completed = recordStep(prepared, transcript, parsed, plan)
    results.push(...plan.results)
    toolInvocationIds.push(...plan.results.map(() => invocation.invocationId))
    // 只读调用附带的文字可能只是进度说明，须将结果回传模型。写入则先等待用户确认。
    if (completed) {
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
      return failInvocation(
        deps,
        turn.grant,
        invocation,
        'empty_or_repeated_response',
        '模型没有返回有效的新结果',
      )
    seen.add(signature)
    // 仅发送时复用本轮已裁剪的首条消息，历史与压缩输入仍用原始 transcript。
    active = guidance ? [current, ...transcript.slice(1)] : nextMessages(transcript, last, prompt.context)
  }
  return assistantFail('ASSISTANT_INVOCATION_FAILED', '工具调用超过步数上限')
}
