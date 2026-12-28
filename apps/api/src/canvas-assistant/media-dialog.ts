import { isRecord } from '../mp-005-contract.js'
import { checkModel } from './turn-history.js'
import { checkVersion, savedModel } from './dialog-history.js'
import { coalesce } from './media-flight.js'
import type { CanvasProject } from '../canvas/index.js'
import type { AssistantRoute } from '../canvas-assistant-http.js'
import type { WorkbenchAccessService } from '../workbench-access.service.js'
import type { AssetDatabaseService } from '../asset-database.service.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { maxContextNodes } from './policy.js'
import { digest, turnId } from './turn-key.js'
import type { AssistantRunDeps } from '../canvas-assistant-run.js'
import { assistantScopeOf } from '../canvas-assistant-http.js'
import { assistantPrompt, protocol } from '../canvas-assistant-prompt.js'
import { parseAssistantStep } from '../canvas-assistant-output.js'
import { invokeModel } from '../canvas-assistant-gateway.js'
import { assertCanvasContext, instructedSystem } from './context-budget.js'
import { retainRecentTurns } from './history-window.js'
import type { CanvasAssistantStore } from '../canvas-assistant-store/index.js'
import type { AssistantScope, AssistantGrantRecord, HistoryBinding } from './types.js'
import { assistantFail } from './errors.js'
import { deniedMedia, invalidMedia, isMediaTool, mediaToolsFor, mediaProposal } from './media.js'

export { digest, turnId }
type Access = { route: AssistantRoute; workbench: WorkbenchAccessService; assets: AssetDatabaseService }
type Dialog = {
  access: Access
  deps: AssistantRunDeps
  store: CanvasAssistantStore
  scope: AssistantScope
  grant: AssistantGrantRecord
}
async function priorTurns(dialog: Dialog, previousId: string | null, version: number) {
  const { deps, store, scope, grant } = dialog
  let id = previousId
  const turns: Record<string, unknown>[][] = []
  let model = deps.input.expectedModel
  let loaded = 0
  while (id && loaded < 512000) {
    const receipt = await store.readTurn({ scope, canvasId: deps.canvasId, id })
    if (
      !receipt ||
      receipt.conversation.grantId !== grant.id ||
      receipt.body.invocation.profileKey !== deps.input.profileKey
    )
      deniedMedia()
    checkVersion(receipt, version)
    checkModel(model, savedModel(receipt))
    model ??= savedModel(receipt)
    const messages = receipt.conversation.messages
    loaded += Buffer.byteLength(JSON.stringify(messages))
    await authorizeHistory(dialog, receipt.conversation)
    turns.push(messages)
    id = receipt.conversation.previousId
  }
  return { turns: turns.reverse(), model }
}

export async function authorizeHistory(
  { scope, access, grant, store, deps }: Omit<Dialog, 'deps'> & { deps: { canvasId: string } },
  conversation: object,
) {
  const binding = Reflect.get(conversation, 'media') as HistoryBinding | undefined
  if (!binding) return
  const { projectId, assets, parentGrantId } = binding
  await access.workbench.authorizeProjectScope(
    { ...access.route, projectId, action: 'assistant.media.history' },
    true,
  )
  if (parentGrantId) {
    const parent = await store.getGrant({ scope, canvasId: deps.canvasId, grantId: parentGrantId })
    if (parent?.status !== 'active') deniedMedia()
  }
  for (const { nodeId, assetId, versionId } of assets) {
    if (!grant.allowedNodeIds.includes(nodeId)) deniedMedia()
    await resolveAuthorizedSample(await access.assets.store(), { ...scope, projectId }, assetId, versionId)
  }
  for (const { assetId, versionId } of binding.outputs ?? []) {
    await resolveAuthorizedSample(await access.assets.store(), { ...scope, projectId }, assetId, versionId)
  }
  return binding.analysisKey ? { projectId, key: binding.analysisKey } : undefined
}
function mediaContext({ grant, deps }: Dialog, canvas: CanvasProject) {
  const selectedNodeIds = deps.input.selectedNodeIds ?? []
  const selected = new Set(selectedNodeIds)
  const allowed = new Set(grant.allowedNodeIds)
  const nodes = canvas.document.nodes
    .filter((n) => allowed.has(n.id))
    .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)))
    .slice(0, maxContextNodes)
    .map(({ id, type, metadata }) => ({ id, type, ready: metadata.status === 'success' }))
  if (selectedNodeIds.some((id) => !nodes.some((n) => n.id === id))) deniedMedia()
  return '\n授权媒体节点（所有操作仍需用户单独确认）' + JSON.stringify({ nodes, selectedNodeIds })
}
// MP-005 仅允许工具级说明。超出 500 字的字段说明整条移入系统消息，参与上下文预算。
function permittedTools(grant: AssistantGrantRecord) {
  const notes: string[] = []
  const tools = mediaToolsFor(grant.allowedTools).map(({ name, parameters, description }) => {
    const properties = parameters.properties
    if (!isRecord(properties)) return { name, parameters, description }
    const fields = { ...properties }
    for (const [key, value] of Object.entries(properties)) {
      if (!isRecord(value) || typeof value.description !== 'string') continue
      const { description: help, ...schema } = value
      fields[key] = schema
      const note = key + '：' + help
      const combined = description + '。' + note
      if (combined.length <= 500) description = combined
      else notes.push(name + '.' + note)
    }
    return { name, parameters: { ...parameters, properties: fields }, description }
  })
  return { tools, supplement: notes.length ? '\n\n' + notes.join('\n') : '' }
}

async function auditInvalidResponse(
  deps: AssistantRunDeps,
  grant: AssistantGrantRecord,
  invocationId: string,
) {
  await deps.auditSafe({
    action: 'assistant.run',
    grantId: grant.id,
    outcome: 'error',
    details: { invocationId },
  })
}

function preparedMessages(
  dialog: Dialog,
  canvas: CanvasProject,
  prompt: ReturnType<typeof assistantPrompt>,
  { tools, supplement }: ReturnType<typeof permittedTools>,
  prior: Awaited<ReturnType<typeof priorTurns>>,
) {
  const [base, user] = prompt.messages
  const system = { ...base, content: base.content + supplement }
  const before = [{ ...system, content: instructedSystem(system.content, dialog.deps.instruction) }]
  const active = [{ ...user, content: user.content + mediaContext(dialog, canvas) }]
  const chosen = retainRecentTurns(prior.turns, before, active, {
    tools,
    parameters: dialog.deps.input.parameters,
  })
  const historyRange = { start: 1, end: 1 + chosen.messages.length }
  assertCanvasContext([...before, ...chosen.messages, ...active], {
    tools,
    parameters: dialog.deps.input.parameters,
    historyRange,
  })
  return { system, active, chosen, historyRange }
}

type RequestKey = { scope: AssistantScope; canvasId: string; id: string }
async function ask(
  dialog: Dialog,
  canvas: CanvasProject,
  key: RequestKey,
  fingerprint: string,
  previousId: string | null,
) {
  const { deps, grant, scope, store } = dialog
  const { input } = deps
  const prior = await priorTurns(dialog, previousId, canvas.version)
  const permitted = permittedTools(grant)
  const { tools } = permitted
  const prompt = assistantPrompt(
    canvas,
    grant,
    { ...input, selectedNodeIds: [] },
    tools.map((t) => t.name),
  )
  const { system, active, chosen, historyRange } = preparedMessages(dialog, canvas, prompt, permitted, prior)
  const recovery = await store.beginTurn({
    ...key,
    fingerprint,
    version: canvas.version,
    instruction: deps.instruction,
  })
  const invocation = await invokeModel(deps, scope, {
    tools,
    historyRange,
    expectedModel: prior.model,
    messages: [system, ...chosen.messages, ...active],
    recovery,
    idempotencyKey: 'asst-' + digest([key.id, fingerprint, canvas.version, 0]),
  })
  checkModel(prior.model, invocation)
  if (invocation.profileKey !== input.profileKey) return deniedMedia()
  const parsed = parseAssistantStep(invocation.output, 0, true)
  if (
    invocation.status !== 'succeeded' ||
    !parsed ||
    parsed.toolCalls.length > 1 ||
    (!parsed.toolCalls.length && !parsed.text.trim())
  ) {
    await auditInvalidResponse(deps, grant, invocation.invocationId)
    return assistantFail('ASSISTANT_INVOCATION_FAILED', '模型调用失败')
  }
  const results = parsed.toolCalls.map((call) =>
    mediaProposal(
      {
        document: canvas.document,
        allowedTools: new Set(grant.allowedTools),
        allowedNodeIds: new Set(grant.allowedNodeIds),
      },
      call,
    ),
  )
  return { invocation, prompt, parsed, results }
}
async function runDialog(dialog: Dialog) {
  const { deps, scope, grant, store } = dialog
  const { canvasId, input } = deps
  if (!input.idempotencyKey) return invalidMedia()
  const canvas = await (
    await deps.canvases.store()
  ).open({
    scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'ic' },
    projectId: canvasId,
  })
  const key = { scope, canvasId, id: turnId(scope, canvasId, input.idempotencyKey) }
  const fingerprint = digest(input)
  const previousId = input.previousTurnKey ? turnId(scope, canvasId, input.previousTurnKey) : null
  const existing = await store.readTurn(key)
  if (existing) {
    if (existing.fingerprint !== fingerprint) return invalidMedia()
    checkVersion(existing, canvas.version)
    await priorTurns(dialog, previousId, canvas.version)
    return { status: 200, body: existing.body }
  }
  const { invocation, prompt, parsed, results } = await ask(dialog, canvas, key, fingerprint, previousId)
  const { invocationId, status, profileKey, provider, modelId, usage } = invocation
  const conversation = {
    configVersion: invocation.configVersion,
    grantId: grant.id,
    previousId,
    messages: [{ role: 'user', content: prompt.user }, ...protocol(parsed, results)],
  }
  const receipt = await store.finishTurn({
    ...key,
    fingerprint,
    grantId: grant.id,
    toolInvocationIds: results.map(() => invocationId),
    conversation,
    response: {
      status: 'ok',
      canvasVersion: canvas.version,
      reply: results.length ? '媒体操作等待确认' : parsed.text,
      invocation: { invocationId, status, profileKey, provider, modelId, usage },
      toolResults: results,
    },
  })
  return { status: 200, body: receipt.body }
}

export async function mediaDialog(deps: AssistantRunDeps, access: Access) {
  const { grantId } = deps.input
  if (!grantId) return undefined
  const scope = assistantScopeOf(deps.scope)
  const store = await deps.assistants.store()
  const grant = await store.getGrant({ scope, canvasId: deps.canvasId, grantId })
  if (!grant?.allowedTools.some(isMediaTool)) return undefined
  if (grant.status !== 'active') return assistantFail('ASSISTANT_GRANT_REVOKED', '授权已撤销')
  if (deps.input.toolMode) return assistantFail('INVALID_ASSISTANT_INPUT', '媒体对话不支持工具模式切换')
  if (deps.input.systemSkill || deps.input.turnScope || !deps.input.idempotencyKey || deps.input.compression)
    return invalidMedia()
  const id = turnId(scope, deps.canvasId, deps.input.idempotencyKey)
  return askOnce(id, digest(deps.input), () => runDialog({ deps, scope, grant, store, access }))
}

const askOnce = coalesce<Awaited<ReturnType<typeof runDialog>>>()
