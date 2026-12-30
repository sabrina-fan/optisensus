import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'

export function composerDraft(node: CanvasNode) {
  const value = node.metadata.composerContent
  return node.type === 'config' && typeof value === 'string' ? value : undefined
}

// 双字段旧稿沿用生成时的正文，空串表示用户已清空。单字段稿保持原格式。
export function nodeDraft(node: CanvasNode) {
  const value = composerDraft(node) ?? node.metadata.prompt
  return typeof value === 'string' ? value : ''
}

export function draftFields(node: CanvasNode, prompt: string) {
  if (composerDraft(node) === undefined) return { prompt }
  return Object.hasOwn(node.metadata, 'prompt')
    ? { composerContent: prompt, prompt }
    : { composerContent: prompt }
}
