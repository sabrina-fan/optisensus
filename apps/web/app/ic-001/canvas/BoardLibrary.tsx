import { useContext, useEffect, useRef, useState } from 'react'
import * as canvasLibrary from '../../../lib/ic/canvas/library-node-client.ts'
import { ImageScope } from './BoardPng.tsx'
import type { Board } from './use-board.ts'
import styles from './BoardLibrary.module.css'

export function BoardLibrary({ b, hidden }: { b: Board; hidden: boolean }) {
  const scope = useContext(ImageScope)
  const node = b.current.nodes.find((n) => n.id === b.current.selection[0])
  const workspaceId = scope?.state.activeWorkspace?.id
  if (
    hidden ||
    !scope ||
    !workspaceId ||
    !node ||
    b.current.selection.length !== 1 ||
    !['text', 'image', 'audio', 'video'].includes(node.type)
  )
    return null
  const { canvas, editing } = scope
  return (
    <Save
      key={JSON.stringify([workspaceId, canvas.id, canvas.version, node.id])}
      b={b}
      workspaceId={workspaceId}
      canvasId={canvas.id}
      nodeId={node.id}
      version={canvas.version}
      editing={editing}
    />
  )
}

type Props = {
  b: Board
  workspaceId: string
  canvasId: string
  nodeId: string
  version: number
  editing: boolean
}
function Save({ b, workspaceId, canvasId, nodeId, version, editing }: Props) {
  const request = useRef<string | null>(null)
  const pending = useRef<AbortController | null>(null)
  const [status, setStatus] = useState<'ready' | 'busy' | 'saved'>('ready')
  useEffect(() => () => pending.current?.abort(), [])
  async function save() {
    if (b.locked || pending.current || status !== 'ready') return
    if (b.dirty || editing) {
      b.report('请先完成编辑并保存画布，再存入我的素材')
      return
    }
    const controller = new AbortController()
    pending.current = controller
    request.current ??= crypto.randomUUID()
    setStatus('busy')
    const result = await canvasLibrary.saveNode(
      { workspaceId, workbench: 'ic' },
      { canvasId, nodeId, expectedVersion: version, requestId: request.current },
      controller.signal,
    )
    if (controller.signal.aborted) return
    pending.current = null
    setStatus(result.ok ? 'saved' : 'ready')
    b.report(result.ok ? '已存入我的素材' : result.error.message)
  }
  const label = status === 'saved' ? '已存入' : status === 'busy' ? '存入中' : '存素材'
  return (
    <button
      className={styles.save}
      title={label}
      disabled={b.locked || status !== 'ready'}
      onClick={() => void save()}
    >
      {label}
    </button>
  )
}
