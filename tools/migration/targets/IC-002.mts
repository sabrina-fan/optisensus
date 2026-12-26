import { sample } from '../sample.mts'
import { initialCanvasLabDocument } from '../../../apps/web/app/ic-002/canvas-lab/document.ts'
import { insertTextAtCenter } from '../../../apps/web/app/ic-002/canvas-lab/editing.ts'
import {
  emptyHistory,
  recordHistory,
  snapshotOf,
  undoHistory,
  redoHistory,
} from '../../../apps/web/app/ic-002/canvas-lab/history.ts'
import type { CanvasLabSnapshot } from '../../../apps/web/app/ic-002/canvas-lab/model.ts'
sample((text: string) => {
  const original = initialCanvasLabDocument()
  const pasted = insertTextAtCenter(original, text, { x: 320, y: 180 })
  if (!pasted) throw Error('粘贴失败')
  const history = recordHistory(emptyHistory<CanvasLabSnapshot>(), snapshotOf(original))
  const undo = undoHistory(history, snapshotOf(pasted.document))
  if (!undo.ok) throw Error('无法撤销')
  const redo = redoHistory(undo.state, undo.snapshot)
  if (!redo.ok) throw Error('无法重做')
  return [original, pasted.document, undo.snapshot, redo.snapshot].map((doc) => doc.nodes.length)
})
