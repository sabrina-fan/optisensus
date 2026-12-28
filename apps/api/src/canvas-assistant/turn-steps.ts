import { chooseTools, invocationOptions, jsonProtocol, type ToolMode } from './tool-mode.js'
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
  requireProfile,
  invokeModel,
  failInvocation,
  validateInvocation,
  type InvocationLike,
} from '../canvas-assistant-gateway.js'
import { assistantPrompt, protocol, nextMessages } from '../canvas-assistant-prompt.js'
import { digest } from './turn-key.js'
import {
  fallbackSignal,
  parseAutoStep,
  parseAssistantStep,
  type ParsedOutput,
} from '../canvas-assistant-output.js'
import { assistantFail } from './errors.js'
import {
  reauthorizeFallback,
  loadActiveGrant,
  recheck,
  type AssistantRunDeps,
  type TurnInput,
} from './turn-session.js'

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

function stepProtocol(
  deps: AssistantRunDeps,
  turn: TurnInput,
  agentState: ReturnType<typeof resumeDialog>,
  mode: ToolMode,
  { declared, canFallback }: { declared: boolean; canFallback?: boolean },
) {
  const { canvas, grant } = turn
  const options = invocationOptions(mode, turn.tools, declared)
  const prompt = assistantPrompt(
    canvas,
    grant,
    { ...deps.input, toolMode: mode },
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
  const fallback =
    canFallback && grant && options.tools
      ? '\n若确需使用本轮工具却无法发起原生调用，请单独返回 ' + fallbackSignal + '。能直接回答时正常作答。'
      : ''
  const system = { ...base, content: base.content + options.guidance + fallback }
  const current = { ...message, content: message.content + dialogContext(agentState) }
  const budgetSystem = { ...system, content: instructedSystem(system.content, deps.instruction) }
  return { ...options, prompt, system, current, budgetSystem, mode }
}

function scopeDigest({ grant, tools, boundary }: TurnInput, modes: unknown) {
  if (!grant || !tools.length) return undefined
  return digest([
    grant.id,
    grant.revision,
    grant.allowedNodeIds,
    tools,
    boundary.turnScope,
    ...(modes ? [modes, boundary.selectedNodeIds] : []),
  ])
}

async function declaredModes(deps: AssistantRunDeps, turn: TurnInput, prior: Prior) {
  if ((!deps.input.toolMode && !deps.explicitNative) || !turn.tools.length) return
  const profile = await requireProfile(deps, turn.scope, prior.model, 'read')
  if (profile.chatModes) prior.model ??= { modelId: profile.modelId, configVersion: profile.configVersion }
  return profile.chatModes
}

// history 已核验主体、画布版本、授权和档案。仅沿用直接前轮的成功协议。
async function initialProtocol(deps: AssistantRunDeps, turn: TurnInput, prior: Prior) {
  const modes = await declaredModes(deps, turn, prior)
  const requested = deps.input.toolMode ?? 'native'
  const fallbackTools = requested === 'auto' ? scopeDigest(turn, modes) : undefined
  const selected = chooseTools(
    requested,
    turn.tools,
    modes,
    fallbackTools !== undefined && fallbackTools === prior.fallbackTools,
  )
  return { ...selected, fallbackTools, declared: Boolean(modes) }
}

async function prepareStepRun(deps: AssistantRunDeps, turn: TurnInput, prior: Prior) {
  const { scope, grant, key, fingerprint } = turn
  if (!deps.input.idempotencyKey && grant?.allowedTools.some(isDialogTool))
    return assistantFail('INVALID_ASSISTANT_INPUT', '会话工具需要请求键')
  const agentState = resumeDialog(deps.input, prior.dialog)
  const { mode, fallbackTools, fallback, declared } = await initialProtocol(deps, turn, prior)
  const options = stepProtocol(deps, turn, agentState, mode, { declared, canFallback: Boolean(fallback) })
  const { budgetSystem, current } = options
  const recovery = await beginRequest(deps, turn, prior.dialog)
  const runtime = { scope, recovery, key: key.id, fingerprint, recheck: () => recheck(deps, turn) }
  const retained = selectCanvasHistory(
    prior,
    [budgetSystem],
    [current],
    { tools: options.tools, responseFormat: options.responseFormat, parameters: deps.input.parameters },
    Boolean(deps.input.compression),
  )
  const memory = createMemory(deps, runtime, prior)
  await memory.prepare()
  return { ...options, recovery, retained, memory, agentState, fallbackTools, fallback, declared }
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

type StepFrame = { step: number; selected: Awaited<ReturnType<typeof stepMessages>> }

async function pinProfile(deps: AssistantRunDeps, turn: TurnInput, prior: Prior, prepared: Prepared) {
  const profile = await requireProfile(
    deps,
    turn.scope,
    prior.model,
    prepared.recovery === 'initial' ? 'submit' : 'read',
  )
  prior.model ??= { modelId: profile.modelId, configVersion: profile.configVersion }
  return profile
}

async function invokeStep(
  deps: AssistantRunDeps,
  turn: TurnInput,
  prior: Prior,
  prepared: Prepared,
  frame: StepFrame,
) {
  const { scope, grant, canvas, key, fingerprint } = turn
  const { tools, system, recovery } = prepared
  const {
    step,
    selected: { context, historyRange, active },
  } = frame
  const auto = deps.input.toolMode === 'auto'
  if (deps.skill || auto) await recheck(deps, turn)
  else await loadActiveGrant(deps, scope)
  const identity = [key.id, fingerprint, canvas.version, step]
  if (auto) identity.push(prepared.mode)
  const stepKey = 'asst-' + digest(identity)
  const checkedProfile = auto ? await pinProfile(deps, turn, prior, prepared) : undefined
  const invocation = await invokeModel(deps, scope, {
    tools,
    responseFormat: prepared.responseFormat,
    historyRange,
    idempotencyKey: stepKey,
    ...(auto && { turnId: key.id }),
    ...(checkedProfile && { checkedProfile }),
    messages: [system, ...context, ...prior.messages, ...active],
    expectedModel: prior.model,
    recovery,
  })
  if (auto) await auditStep(deps, turn, invocation, step, prepared.mode)
  await validateInvocation(deps, grant, prior.model, invocation)
  prior.model ??= { modelId: invocation.modelId, configVersion: invocation.configVersion }
  return invocation
}

async function auditStep(
  deps: AssistantRunDeps,
  turn: TurnInput,
  invocation: InvocationLike,
  step: number,
  mode: ToolMode,
) {
  const { grant } = turn
  await deps.auditSafe({
    id: 'aud_' + digest([turn.key.id, invocation.invocationId]),
    action: 'assistant.model',
    outcome: invocation.status === 'succeeded' && !invocation.error ? 'ok' : 'error',
    ...(grant && { grantId: grant.id }),
    details: {
      invocationId: invocation.invocationId,
      profileKey: invocation.profileKey,
      modelId: invocation.modelId,
      step,
      mode,
    },
  })
}

async function performStep(
  deps: AssistantRunDeps,
  turn: TurnInput,
  prior: Prior,
  prepared: Prepared,
  frame: StepFrame,
) {
  const invocation = await invokeStep(deps, turn, prior, prepared, frame)
  const { grant } = turn
  const { step } = frame
  const auto = deps.input.toolMode === 'auto'
  if (invocation.error)
    return failInvocation(deps, grant, invocation, invocation.error.code, '模型调用未成功')
  const decode = auto ? parseAutoStep : parseAssistantStep
  // MP-005 prompt_json 与 Schema 回执都应包含与原文一致的 structured 对象。
  const responseMode = prepared.responseFormat?.type === 'prompt_json' ? 'structured-json' : prepared.mode
  const parsed = decode(invocation.output, step, turn.tools.length > 0, responseMode)
  if (parsed === null) return null
  if (!parsed) return failInvocation(deps, grant, invocation, 'invalid_response', '模型输出格式不合法')
  if (deps.skill || grant) await recheck(deps, turn)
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
  const { prompt, current, retained, memory } = prepared
  const transcript: Record<string, unknown>[] = [{ role: 'user', content: prompt.user }]
  const results: PlanResult['results'] = []
  const toolInvocationIds: string[] = []
  const seen = new Set<string>()
  let active: Record<string, unknown>[] = [current]
  let step = 0
  while (step < 12) {
    const selected = await stepMessages(deps, prior, prepared, transcript, active)
    const result = await performStep(deps, turn, prior, prepared, { step, selected })
    if (!result) {
      if (!prepared.fallback)
        return assistantFail('ASSISTANT_INVOCATION_FAILED', '当前档案没有可用的 JSON 回退方式')
      await reauthorizeFallback(deps, turn)
      Object.assign(prepared, stepProtocol(deps, turn, prepared.agentState, prepared.fallback, prepared))
      prepared.fallback = undefined
      continue
    }
    step++
    const { invocation, parsed, plan } = result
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
        transcript:
          prepared.mode !== 'native' && prepared.fallbackTools
            ? [{ ...transcript[0], fallbackTools: prepared.fallbackTools }, ...transcript.slice(1)]
            : transcript,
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
    active = prepared.guidance
      ? [current, ...transcript.slice(1)]
      : nextMessages(transcript, last, prompt.context)
  }
  return assistantFail('ASSISTANT_INVOCATION_FAILED', '工具调用超过步数上限')
}
