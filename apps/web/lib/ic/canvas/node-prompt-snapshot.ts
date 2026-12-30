import type { openCanvas } from '../../canvas-archive-client.ts'
import type { CanvasNode } from '../../canvas-archive-types.ts'
import { asRecord } from '../../identity-client.ts'

export function promptHint({ type, metadata }: CanvasNode) {
  const mode = type === 'config' ? (metadata.generationMode ?? 'image') : type
  if (mode === 'video') return '描述视频中的动作和镜头变化'
  if (mode === 'audio') return '输入朗读文本或描述音频内容'
  if (mode === 'panorama') return '描述全景场景，或连接参考图片'
  if (mode === 'image') return hasImage(metadata) ? '描述希望对图片做的修改' : '描述图片的主体、环境和风格'
  return metadata.content ? '输入对这段文本的修改要求' : '描述要生成的文本'
}

export async function copyNodePrompt(
  node: CanvasNode,
  authorized: boolean,
  write: (text: string) => Promise<void> = (text) => navigator.clipboard.writeText(text),
) {
  if (!authorized) return '没有读取这张图片的权限'
  const prompt = asRecord(node.metadata.generationSnapshot)?.prompt
  if (
    node.type !== 'image' ||
    !node.metadata.generationInvocationId ||
    typeof prompt !== 'string' ||
    !prompt.trim()
  )
    return '这张图片没有原提示词快照'
  try {
    await write(prompt)
    return '已复制原提示词'
  } catch {
    return '无法写入剪贴板，请允许浏览器复制后重试'
  }
}

export async function copySavedPrompt(
  workspaceId: string,
  canvasId: string,
  node: CanvasNode,
  read: typeof openCanvas,
) {
  if (!node.metadata.generationInvocationId) return '这张图片没有原提示词快照'
  const result = await read(workspaceId, canvasId)
  if (!result.ok) return result.error.status === 403 ? '没有读取这张图片的权限' : result.error.message
  const current = result.value.document.nodes.find((n) => n.id === node.id)
  if (
    result.value.id !== canvasId ||
    result.value.status !== 'active' ||
    !current ||
    !samePicture(node, current)
  )
    return '图片版本已变化，请重新打开画布'
  return copyNodePrompt(current, true)
}

function hasImage(metadata: CanvasNode['metadata']) {
  return metadata.assetReference || metadata.storageKey || metadata.dataUrl
}
function samePicture(node: CanvasNode, current: CanvasNode) {
  const ref = asRecord(node.metadata.assetReference)
  const saved = asRecord(current.metadata.assetReference)
  return (
    current.metadata.generationInvocationId === node.metadata.generationInvocationId &&
    !!ref?.versionId &&
    ref.versionId === saved?.versionId &&
    ref.assetId === saved.assetId
  )
}
