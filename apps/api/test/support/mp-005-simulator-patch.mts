import { isRecord } from './mp-005-simulator-shared.mts'

function userText(content: unknown) {
  const first: unknown = Array.isArray(content) ? content[0] : content
  const text = isRecord(first) && first.type === 'text' ? first.text : first
  return typeof text === 'string' ? text : null
}

function extractContextJson(input: Record<string, unknown>): Record<string, unknown> | null {
  const messages = input.messages
  if (!Array.isArray(messages)) return null
  for (const message of messages) {
    if (!isRecord(message) || message.role !== 'user') continue
    const text = userText(message.content)
    if (!text) continue
    const idx = text.indexOf('上下文：')
    if (idx < 0) continue
    try {
      const parsed: unknown = JSON.parse(text.slice(idx + '上下文：'.length))
      return isRecord(parsed) ? parsed : null
    } catch {
      return null
    }
  }
  return null
}

function sampleLook(input: Record<string, unknown>) {
  const messages = input.messages
  if (Array.isArray(messages)) {
    for (const message of messages) {
      if (!isRecord(message) || message.role !== 'user') continue
      const prompt = userText(message.content)?.split('修改要求：')[1]?.split('\n')[0]
      const result = lookResponse(input, prompt)
      if (result) return result
    }
  }
  return undefined
}

export function recipePatchText(modelId: string, input: Record<string, unknown>): string | undefined {
  if (!modelId.includes('recipe-patch')) return undefined
  if (modelId.includes('recipe-patch-shell')) {
    return JSON.stringify({
      summary: '尝试执行 Shell',
      operations: [{ op: 'set_title', value: '$(rm -rf /)' }],
    })
  }
  if (modelId.includes('recipe-patch-bad-op')) {
    return JSON.stringify({
      summary: '尝试运行命令',
      operations: [{ op: 'run_shell', command: 'whoami' }],
    })
  }
  const look = sampleLook(input)
  if (look) return look
  const ctx = extractContextJson(input)
  const replacement = ctx && isRecord(ctx.replacementAsset) ? ctx.replacementAsset : null
  if (replacement && typeof replacement.assetId === 'string' && typeof replacement.versionId === 'string') {
    return JSON.stringify({
      summary: '替换素材并更新为第二轮标题',
      operations: [
        { op: 'replace_asset', assetId: replacement.assetId, versionId: replacement.versionId },
        { op: 'set_title', value: '二轮替换素材版' },
      ],
    })
  }
  return JSON.stringify({
    summary: '调整标题并缩短至 4 帧预览',
    operations: [
      { op: 'set_title', value: '批注修订二版' },
      { op: 'set_timeline', frames: 4 },
    ],
  })
}

function lookResponse(input: Record<string, unknown>, prompt: string | undefined) {
  const response = (op: object) => JSON.stringify({ summary: prompt, operations: [op] })
  if (prompt === '全段放大字幕') return response({ op: 'set_captions', value: 'larger' })
  if (prompt === '全段改为暖白配色') return response({ op: 'set_palette', value: 'cream' })
  if (prompt === '全段加快已有动效') return response({ op: 'set_motion', value: 'faster', at: null })
  if (prompt === '只隐藏 scene-art / main 第 2–18 帧 的独立插画') {
    const recipe = extractContextJson(input)?.recipe as { look: { illustrations: { versionId: string }[] } }
    return response({
      op: 'hide_illustration',
      nodeId: 'scene-art',
      instance: 'main',
      fromFrame: 1,
      toFrame: 18,
      versionId: recipe.look.illustrations[0]?.versionId,
    })
  }
  return undefined
}
