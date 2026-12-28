import { randomUUID } from 'node:crypto'
import { bindTurn } from './canvas-assistant-store/turn-binding.js'
import type { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import { requireProfile } from './canvas-assistant-gateway.js'
import { assistantScopeOf } from './canvas-assistant-http.js'
import { assistantFail, changeSummary } from './canvas-assistant/index.js'
import { verifiedBody } from './canvas-assistant/dialog-interaction.js'
import { checkVersion, savedModel } from './canvas-assistant/dialog-history.js'
import { isDialogTool } from './canvas-assistant/dialog-tools.js'
import { proofOf, queryProofs } from './canvas-assistant/generation-proofs.js'
import { verifyQueries } from './canvas-assistant/generation-access.js'
import { referenceTools } from './canvas-assistant/system-refs.js'
import { history, contextStart } from './canvas-assistant/turn-history.js'
import { digest, turnId } from './canvas-assistant/turn-key.js'
import { turnTools, checkTurnTarget, type TurnBoundary } from './canvas-assistant/turn-scope.js'
import { runSteps } from './canvas-assistant/turn-steps.js'
import {
  openCanvas,
  loadActiveGrant,
  recheck,
  type AssistantRunDeps,
  type TurnInput,
} from './canvas-assistant/turn-session.js'
import { currentTraceId } from './observability-context.js'

export { parseInvocationOutput, type ParsedOutput } from './canvas-assistant-output.js'
export type { AssistantRunDeps } from './canvas-assistant/turn-session.js'

type Completion = Awaited<ReturnType<typeof runSteps>>
type Prior = Awaited<ReturnType<typeof history>>

function turnResponse(completed: Completion, canvasVersion: number, contextStart: number) {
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
function proposedChange({ scope, canvas, grant, boundary }: TurnInput, planned: Completion['planned']) {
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
// 模型可能逐字复述附件，连同中间消息一起排除出历史、回执及后续摘要。
const hidden = '本轮使用系统技能，回复仅当次显示。'
function dialogRecord(
  deps: AssistantRunDeps,
  completed: Completion,
  previousId: string | null,
  prior: Prior,
) {
  const { transcript, invocation } = completed
  const question = deps.input.messages[0].content
  return {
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
    messages: deps.skill
      ? [
          { role: 'user', content: question },
          { role: 'assistant', content: hidden },
        ]
      : transcript,
  }
}

function suppressSkillContent(response: ReturnType<typeof turnResponse>) {
  response.reply = hidden
  response.toolResults = response.toolResults.map(({ name, kind }, index) => ({
    name,
    kind,
    callId: 'read-' + index,
    result: {},
  }))
}

function needsRecheck(deps: AssistantRunDeps, completed: Completion) {
  return (
    deps.skill || Object.keys(completed.dialog).length || deps.input.compression || completed.memory.used()
  )
}

async function saveTurn(
  deps: AssistantRunDeps,
  turn: TurnInput,
  completed: Completion,
  previousId: string | null,
  prior: Prior,
) {
  const { grant, canvas, key, fingerprint } = turn
  const { planned } = completed
  const traceId = currentTraceId()
  const change = proposedChange(turn, planned)
  const checks = queryProofs(prior.proofs, planned.results)
  if (change || checks.generationProofs || needsRecheck(deps, completed)) await recheck(deps, turn)
  await verifyQueries(deps, turn, proofOf(checks))
  const store = await deps.assistants.store()
  const conversation = {
    ...checks,
    grantId: grant?.id ?? null,
    ...dialogRecord(deps, completed, previousId, prior),
  }
  const start = contextStart(prior, completed.retained)
  const response = turnResponse(completed, canvas.version, start)
  const reply = response.reply
  if (deps.skill) suppressSkillContent(response)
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

async function replayTurn(
  deps: AssistantRunDeps,
  turn: TurnInput,
  existing: Parameters<typeof verifiedBody>[0],
) {
  const { canvas, fingerprint, scope } = turn
  const replay = verifiedBody(existing, fingerprint)
  await verifyQueries(deps, turn, proofOf(existing.conversation))
  if (existing.body.questions || existing.body.agentState || proofOf(existing.conversation).length)
    checkVersion(existing, canvas.version)
  const pinned = Boolean(
    deps.input.compression || deps.input.expectedModel || Reflect.get(existing.conversation, 'usesSummary'),
  )
  if (pinned) checkVersion(existing, canvas.version)
  if (pinned || deps.input.toolMode === 'auto') {
    await requireProfile(deps, scope, savedModel(existing), 'read')
  }
  return replay
}

async function executeTurn(
  deps: AssistantRunDeps,
  turn: TurnInput,
  store: Awaited<ReturnType<CanvasAssistantDatabaseService['store']>>,
) {
  const { scope, canvas, key } = turn
  const existing = await store.readTurn(key)
  const consent = deps.input.compression
  if (consent && consent.canvasVersion !== canvas.version)
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  if (existing) return replayTurn(deps, turn, existing)

  checkTurnTarget(canvas.document, turn.grant, turn.boundary.turnScope)
  const previousId = deps.input.previousTurnKey ? turnId(scope, canvas.id, deps.input.previousTurnKey) : null
  const prior = await history(deps, scope, previousId, canvas.version)
  await verifyQueries(deps, turn, prior.proofs)
  const completed = await runSteps(deps, turn, prior)
  return saveTurn(deps, turn, completed, previousId, prior)
}
