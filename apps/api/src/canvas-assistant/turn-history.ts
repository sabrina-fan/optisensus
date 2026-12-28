import { dialogHistoryMessages } from './tool-mode.js'
import type { CanvasAssistantStore } from '../canvas-assistant-store/index.js'
import type { DialogExtras } from './dialog-tools.js'
import { dialogView } from './dialog-interaction.js'
import { proofOf } from './generation-proofs.js'
import { checkVersion, savedModel } from './dialog-history.js'
import type { CanvasAssistantDatabaseService } from '../canvas-assistant-database.service.js'
import type { RunAssistantPayload } from './policy.js'
import type { AssistantScope } from './types.js'
import { assistantFail } from './errors.js'
import type { CompleteTurn } from './context-budget.js'

type Message = Record<string, unknown>
type Checkpoint = { through: number; text: string }
type HistoryRead = {
  dialog: DialogExtras
  proofs: ReturnType<typeof proofOf>
  turns: CompleteTurn[]
  model: Model | undefined
  checkpoint: Checkpoint | undefined
  title: string | undefined
  number: number
  loaded: number
  hasSteps: boolean
  fallbackTools?: string
}
type Dependencies = {
  input: RunAssistantPayload
  assistants: CanvasAssistantDatabaseService
  canvasId: string
}
type Model = NonNullable<ReturnType<typeof savedModel>>
export function checkModel(expected: Model | undefined, actual: Model | undefined) {
  if (expected && (actual?.modelId !== expected.modelId || actual.configVersion !== expected.configVersion))
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '模型档案不一致')
}

async function reader(deps: Dependencies, scope: AssistantScope, version: number) {
  const { input, canvasId } = deps
  const store = await deps.assistants.store()
  return async (id: string, model: Model | undefined) => {
    const receipt = await store.readTurn({ scope, canvasId, id })
    if (
      !receipt ||
      Reflect.get(receipt.conversation, 'toolMode') !== input.toolMode ||
      receipt.conversation.grantId !== (input.grantId ?? null) ||
      receipt.body.invocation.profileKey !== input.profileKey
    )
      return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '对话不在当前授权范围')
    checkVersion(receipt, version)
    checkModel(model, savedModel(receipt))
    return receipt
  }
}
function pinned({ compression, expectedModel }: RunAssistantPayload) {
  return compression
    ? { modelId: compression.modelId, configVersion: compression.configVersion }
    : expectedModel
}
function nextNumber(data: object) {
  return Number(Reflect.get(data, 'number') ?? 0) + 1
}

function rememberCurrent(state: HistoryRead, receipt: Receipt) {
  const data = receipt.conversation
  state.dialog = dialogView(receipt.body)
  const key = data.messages[0]?.fallbackTools
  if (savedModel(receipt) && typeof key === 'string') state.fallbackTools = key
  state.proofs = proofOf(data)
  state.number = nextNumber(data)
  state.title = Reflect.get(data, 'title') as string | undefined
  state.checkpoint = Reflect.get(data, 'checkpoint') as Checkpoint | undefined
}

type Receipt = NonNullable<Awaited<ReturnType<CanvasAssistantStore['readTurn']>>>

function keepTurn(state: HistoryRead, receipt: Receipt, compression: boolean) {
  const data = receipt.conversation
  // 回退标记仅供服务端选协议，不能进入模型历史或压缩摘要。
  const compact = Reflect.get(data, 'compact') as Message[] | undefined
  const stored = compact ?? data.messages
  const first = stored[0]
  const visible = first?.fallbackTools
    ? [{ role: first.role, content: first.content }, ...stored.slice(1)]
    : stored
  const messages = dialogHistoryMessages(Reflect.get(data, 'toolMode'), visible, receipt.body)
  state.hasSteps ||= Boolean(compact)
  state.loaded += Buffer.byteLength(JSON.stringify(messages))
  if (state.loaded <= 480000) {
    state.turns.unshift(messages)
    return true
  }
  if (compression)
    return assistantFail(
      'ASSISTANT_INVOCATION_FAILED',
      '待归档原文超过单次摘要容量，原文保留。请取消勾选使用近期窗口。',
    )
  return false
}
export async function history(
  deps: Dependencies,
  scope: AssistantScope,
  previousId: string | null,
  version: number,
) {
  const read = await reader(deps, scope, version)
  const { compression } = deps.input
  const state: HistoryRead = {
    dialog: {},
    proofs: [],
    turns: [],
    model: pinned(deps.input),
    checkpoint: undefined,
    title: undefined,
    number: 1,
    loaded: 0,
    hasSteps: false,
  }
  let id = previousId
  while (id) {
    const receipt = await read(id, state.model)
    if (id === previousId) rememberCurrent(state, receipt)
    const data = receipt.conversation
    state.model ??= savedModel(receipt)
    if (!keepTurn(state, receipt, Boolean(compression))) break
    id = data.previousId
    if (state.number - 1 - state.turns.length === state.checkpoint?.through) break
  }
  const through = state.checkpoint?.through ?? 0
  return {
    dialog: state.dialog,
    fallbackTools: state.fallbackTools,
    proofs: state.proofs,
    hasSteps: state.hasSteps,
    messages: state.turns.flat(),
    model: state.model,
    title: state.title,
    number: state.number,
    turns: state.turns,
    checkpoint: state.checkpoint,
    archive: [] as Message[],
    through,
  }
}

export function contextStart(prior: Awaited<ReturnType<typeof history>>, retainedTurns: number) {
  return prior.number - retainedTurns
}
