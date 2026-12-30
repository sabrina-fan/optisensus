import type { MediaRequest, Source } from './media-action.js'
import { digest } from './turn-key.js'
import { isRecord } from '../mp-005-contract-base.js'
import type { AnalyzeRange } from '../hypit-remake/inspect.js'

type Receipt = NonNullable<Awaited<ReturnType<MediaRequest['store']['readTurn']>>>
export const transcriptionTool = 'hypit_transcribe_video'

function matchesSource(receipt: Receipt, req: MediaRequest, source: Source) {
  const binding: unknown = Reflect.get(receipt.conversation, 'media')
  if (
    !isRecord(binding) ||
    binding.projectId !== req.scope.projectId ||
    !Array.isArray(binding.assets) ||
    binding.assets.length !== 1
  )
    return
  const item: unknown = binding.assets[0]
  return (
    isRecord(item) &&
    item.nodeId === req.args.nodeId &&
    item.assetId === source.assetId &&
    item.versionId === source.versionId
  )
}

function matchingWords(receipt: Receipt, req: MediaRequest, source: Source) {
  if (!matchesSource(receipt, req, source)) return
  const tool = receipt.body.toolResults.at(-1)
  if (
    tool?.name !== transcriptionTool ||
    tool.result.status !== 'succeeded' ||
    !Array.isArray(tool.result.words)
  )
    return
  return tool.result.words as unknown[]
}

// 确认键只保存原提案 ID 的摘要。只沿该提案的对话链回查，不从其他会话或节点元数据取词。
async function originalTurn(req: MediaRequest) {
  const { scope, store, grantId } = req
  const canvasId = req.canvas.id
  const grant = await store.getGrant({ scope, canvasId, grantId })
  if (grant?.status !== 'active' || !grant.allowedTools.includes(transcriptionTool)) return
  const recent = await store.listAudit({ scope, canvasId, action: 'assistant.run', outcome: 'ok', limit: 16 })
  const origin = recent.find((row) => row.grantId === grantId && 'media-' + digest(row.id) === req.key)
  return origin?.id
}

export async function previousWords(req: MediaRequest, source: Source) {
  const { scope, store, grantId } = req
  const canvasId = req.canvas.id
  let id: string | null | undefined = await originalTurn(req)
  for (let i = 0; id && i < 9; i++) {
    const receipt: Receipt | null = await store.readTurn({ scope, canvasId, id })
    if (
      !receipt ||
      receipt.conversation.grantId !== grantId ||
      receipt.body.canvasVersion !== req.expectedVersion
    )
      break
    const words = matchingWords(receipt, req, source)
    if (words) return words
    id = receipt.conversation.previousId
  }
  return []
}

function millis(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function windowWords(words: unknown[], range: AnalyzeRange) {
  const quotes = []
  let remaining = 4096
  for (const word of words) {
    if (!isRecord(word)) continue
    const { beginMs, endMs, text } = word
    if (typeof text !== 'string' || !millis(beginMs) || !millis(endMs)) continue
    if (beginMs < range.startMs || endMs > range.endMs || beginMs >= endMs) continue
    const quote = { beginMs, endMs, text }
    remaining -= Buffer.byteLength(JSON.stringify(quote)) + 1
    if (remaining < 0) break
    quotes.push(quote)
  }
  return quotes
}
