import { clearStoredRaw } from './canvas-storage.ts'
import { initialCanvasLabDocument } from './document.ts'
import {
  copyNodes,
  deleteNodes,
  insertMediaList,
  insertTextAtCenter,
  pasteNodes,
  type SelectionClipboard,
} from './editing.ts'
import { createGroupFromSelection } from './grouping.ts'
import { emptyHistory, redoHistory, snapshotOf, undoHistory, type HistoryState } from './history.ts'
import type { CanvasLabSnapshot, CanvasMediaImport, Point } from './model.ts'
import type { CanvasActionResult, CanvasWorkspaceCore } from './use-canvas-workspace-core.ts'

export function addWorkspaceText(core: CanvasWorkspaceCore, text: string, center: Point): CanvasActionResult {
  const current = core.documentRef.current
  const result = insertTextAtCenter(current, text, center)
  if (result === null) {
    const message = '请输入非空文本'
    core.setStatus({ state: 'warning', message })
    return { ok: false, message }
  }
  core.commitSnapshot(snapshotOf(current), result.document)
  core.setSelection(new Set([result.node.id]))
  const message = `已添加文本节点：${result.node.title}`
  core.setStatus({ state: 'ok', message })
  return { ok: true, message }
}

export function addWorkspaceMedia(
  core: CanvasWorkspaceCore,
  items: readonly CanvasMediaImport[],
  center: Point,
): CanvasActionResult {
  const current = core.documentRef.current
  const result = insertMediaList(current, items, center)
  if (result === null) {
    const message = '仅支持粘贴非空的图片和视频文件'
    core.setStatus({ state: 'warning', message })
    return { ok: false, message }
  }
  core.commitSnapshot(snapshotOf(current), result.document)
  core.setSelection(new Set(result.nodes.map((node) => node.id)))
  const names = result.nodes.map((node) => node.title).join('、')
  const message = `已添加 ${result.nodes.length} 个媒体节点：${names}`
  core.setStatus({ state: 'ok', message })
  return { ok: true, message }
}

export function groupWorkspaceSelection(core: CanvasWorkspaceCore): void {
  const current = core.documentRef.current
  const selectedIds = core.selectionRef.current
  const result = createGroupFromSelection(current, selectedIds)
  if (!result.ok) {
    core.setStatus({ state: 'warning', message: result.reason })
    return
  }
  core.commitSnapshot(snapshotOf(current), result.document)
  core.setSelection(new Set([result.group.id]))
  core.setStatus({
    state: 'ok',
    message: `已创建分组 ${result.group.id}（${selectedIds.size} 个节点）`,
  })
}

export function deleteWorkspaceSelection(core: CanvasWorkspaceCore): void {
  const current = core.documentRef.current
  const selectedIds = core.selectionRef.current
  if (selectedIds.size === 0) {
    core.setStatus({ state: 'warning', message: '未选择节点' })
    return
  }
  const result = deleteNodes(current, selectedIds)
  if (result.deletedIds.length === 0) {
    core.setStatus({ state: 'warning', message: '未找到可删除节点' })
    return
  }
  core.commitSnapshot(snapshotOf(current), result.document)
  core.setSelection(new Set())
  core.setStatus({
    state: 'ok',
    message: `已删除 ${result.deletedIds.length} 个节点：${result.deletedIds.join('、')}`,
  })
}

function applyHistoryStep(
  core: CanvasWorkspaceCore,
  nextHistory: HistoryState<CanvasLabSnapshot>,
  snapshot: CanvasLabSnapshot,
  verb: '撤销' | '重做',
): void {
  core.historyRef.current = nextHistory
  core.setHistory(nextHistory)
  const next = { ...core.documentRef.current, ...snapshot }
  core.replaceDocument(next)
  core.setSelection(new Set())
  core.setStatus({ state: 'info', message: `已${verb}（节点 ${next.nodes.length}）` })
}

export function undoWorkspace(core: CanvasWorkspaceCore): void {
  const result = undoHistory(core.historyRef.current, snapshotOf(core.documentRef.current))
  if (!result.ok) {
    core.setStatus({ state: 'warning', message: '没有可撤销的操作' })
    return
  }
  applyHistoryStep(core, result.state, result.snapshot, '撤销')
}

export function redoWorkspace(core: CanvasWorkspaceCore): void {
  const result = redoHistory(core.historyRef.current, snapshotOf(core.documentRef.current))
  if (!result.ok) {
    core.setStatus({ state: 'warning', message: '没有可重做的操作' })
    return
  }
  applyHistoryStep(core, result.state, result.snapshot, '重做')
}

export function selectAllWorkspace(core: CanvasWorkspaceCore): void {
  const current = core.documentRef.current
  core.setSelection(new Set(current.nodes.map((node) => node.id)))
  core.setStatus({ state: 'info', message: `已全选 ${current.nodes.length} 个节点` })
}

export function clearWorkspaceSelection(core: CanvasWorkspaceCore): void {
  core.setSelection(new Set())
}

export function copyWorkspaceSelection(core: CanvasWorkspaceCore): SelectionClipboard | null {
  const copied = copyNodes(core.documentRef.current, core.selectionRef.current)
  if (copied === null) {
    core.setStatus({ state: 'warning', message: '没有可复制的节点' })
    return null
  }
  core.setStatus({ state: 'info', message: `已复制 ${copied.nodes.length} 个节点` })
  return copied
}

export function pasteWorkspaceSelection(
  core: CanvasWorkspaceCore,
  clipboard: SelectionClipboard,
  center: Point,
): boolean {
  const current = core.documentRef.current
  const result = pasteNodes(current, clipboard, center)
  if (result === null) {
    return false
  }
  core.commitSnapshot(snapshotOf(current), result.document)
  core.setSelection(new Set(result.addedIds))
  core.setStatus({ state: 'ok', message: `已粘贴 ${result.addedIds.length} 个节点` })
  return true
}

export function resetWorkspace(core: CanvasWorkspaceCore): void {
  clearStoredRaw()
  const freshHistory = emptyHistory<CanvasLabSnapshot>()
  core.historyRef.current = freshHistory
  core.setHistory(freshHistory)
  core.replaceDocument(initialCanvasLabDocument())
  core.setSelection(new Set())
  core.setStatus({ state: 'info', message: '已重置为初始 5 节点示例' })
}
