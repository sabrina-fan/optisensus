import type { CanvasProject } from '../../canvas-archive-types.ts'
import { asRecord, parseCanvas, requestJson } from '../../canvas-archive-wire.ts'

export const clipboardToken = /^cbc_[A-Za-z0-9_-]{43}$/u
async function clipboardRequest(workspace: string, action: 'copy' | 'paste', body: unknown) {
  const path = `/api/ic/canvas/${encodeURIComponent(workspace)}/canvases/clipboard/${action}`
  const result = await requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!result.ok)
    throw Error(result.error.status === 403 ? '账号或写入权限已变化，请刷新画布' : result.error.message)
  if (result.payload.status !== 'ok') throw Error('剪贴板响应无效')
  return result.payload
}
export async function copySelection(workspace: string, source: CanvasProject, selectedIds: string[]) {
  const result = await clipboardRequest(workspace, 'copy', {
    sourceCanvasId: source.id,
    sourceVersion: source.version,
    selectedIds,
  })
  const clip = asRecord(result.clipboard)
  if (
    !clip ||
    typeof clip.token !== 'string' ||
    !clipboardToken.test(clip.token) ||
    typeof clip.expiresAt !== 'string' ||
    !Number.isFinite(Date.parse(clip.expiresAt))
  )
    throw Error('复制令牌无效')
  return clip.token
}
function validSelection(ids: unknown, canvas: CanvasProject): ids is string[] {
  if (!Array.isArray(ids) || !ids.length) return false
  return (
    ids.every((id: unknown) => typeof id === 'string' && canvas.document.nodes.some((n) => n.id === id)) &&
    new Set(ids).size === ids.length
  )
}
export async function pasteSelection(
  workspace: string,
  target: CanvasProject,
  token: string,
  viewport: { x: number; y: number; k: number; width: number; height: number },
) {
  const result = await clipboardRequest(workspace, 'paste', {
    targetCanvasId: target.id,
    targetVersion: target.version,
    token,
    viewport,
    idempotencyKey: crypto.randomUUID(),
  })
  const canvas = parseCanvas(result.canvas)
  const pasted = asRecord(result.pasted)
  const ids: unknown = pasted?.nodeIds
  if (
    !canvas ||
    canvas.id !== target.id ||
    canvas.version !== target.version + 1 ||
    !validSelection(ids, canvas)
  )
    throw Error('无法确认粘贴结果，请刷新画布')
  return {
    canvas,
    ids,
    pending: Array.isArray(pasted?.pendingAssetNodeIds) && pasted.pendingAssetNodeIds.length > 0,
  }
}
