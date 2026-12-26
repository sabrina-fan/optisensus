import { checkVersion, savedModel } from './dialog-history.js'
import type { CanvasAssistantDatabaseService } from '../canvas-assistant-database.service.js'
import type { RunAssistantPayload } from './policy.js'
import type { AssistantScope } from './types.js'
import { assistantFail } from './errors.js'

type Message = Record<string, unknown>
type Checkpoint = { through: number; text: string }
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
function checkArchive(remaining: number) {
  if (remaining < -300000)
    return assistantFail(
      'ASSISTANT_INVOCATION_FAILED',
      '待归档原文超过单次摘要预算，原文保留。请取消勾选使用近期窗口。',
    )
}
function nextNumber(data: object) {
  return Number(Reflect.get(data, 'number') ?? 0) + 1
}
export async function history(
  deps: Dependencies,
  scope: AssistantScope,
  previousId: string | null,
  version: number,
) {
  const read = await reader(deps, scope, version)
  const { compression } = deps.input
  const turns: Message[][] = []
  const archive: Message[][] = []
  let id = previousId
  let model = pinned(deps.input)
  let checkpoint: Checkpoint | undefined
  let title: string | undefined
  let number = 1
  const sizes: number[] = []
  let remaining = 192000
  let through = 0
  let hasSteps = false
  while (id) {
    const receipt = await read(id, model)
    const data = receipt.conversation
    if (id === previousId) {
      model ??= savedModel(receipt)
      number = nextNumber(data)
      title = Reflect.get(data, 'title') as string | undefined
      checkpoint = Reflect.get(data, 'checkpoint') as Checkpoint | undefined
    }
    const compact = Reflect.get(data, 'compact') as Message[] | undefined
    const messages = compact ?? data.messages
    if (compact) hasSteps = true
    const bytes = Buffer.byteLength(JSON.stringify(messages))
    remaining -= bytes
    if (remaining < 0) {
      if (!compression) break
      checkArchive(remaining)
      through = number - 1 - sizes.length
      archive.unshift(messages)
    } else {
      sizes.push(bytes)
      turns.unshift(messages)
    }
    id = data.previousId
    if (number - 1 - sizes.length - archive.length === checkpoint?.through) break
  }
  return {
    hasSteps,
    messages: turns.flat(),
    model,
    title,
    number,
    sizes,
    checkpoint,
    archive: archive.flat(),
    through,
  }
}

export function contextStart(
  prior: Awaited<ReturnType<typeof history>>,
  messages: Record<string, unknown>[],
) {
  let remaining = 192000
  let start = prior.number + 1
  for (const size of [Buffer.byteLength(JSON.stringify(messages)), ...prior.sizes]) {
    remaining -= size
    if (remaining < 0) break
    start--
  }
  return start
}
