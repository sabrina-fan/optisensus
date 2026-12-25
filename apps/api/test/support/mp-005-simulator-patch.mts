import { isRecord } from './mp-005-simulator-shared.mts'

function extractContextJson(input: Record<string, unknown>): Record<string, unknown> | null {
  const messages = input.messages
  if (!Array.isArray(messages)) return null
  for (const message of messages) {
    if (!isRecord(message) || message.role !== 'user' || typeof message.content !== 'string') continue
    const idx = message.content.indexOf('上下文：')
    if (idx < 0) continue
    try {
      const parsed: unknown = JSON.parse(message.content.slice(idx + '上下文：'.length))
      return isRecord(parsed) ? parsed : null
    } catch {
      return null
    }
  }
  return null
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
