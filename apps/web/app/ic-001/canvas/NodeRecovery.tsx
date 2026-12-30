import { useEffect, useRef, useState } from 'react'
import { nodeOrder } from '../../../lib/ic/canvas/node-writeback.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  disabled: boolean
  onSaved: () => void | Promise<void>
}

export function NodeRecovery({ workspaceId, canvas, disabled, onSaved }: Props) {
  const [message, report] = useState('')
  const [attempt, retry] = useState(0)
  const refresh = useRef(onSaved)
  refresh.current = onSaved
  useEffect(() => {
    if (disabled) return
    let active = true
    async function resume() {
      const { results, errors } = await nodeOrder(workspaceId, canvas.id, { action: 'resume' })
      if (!active) return
      if (results.some((result) => result.version !== null && result.version > canvas.version)) {
        await refresh.current()
        return
      }
      const pending = results
        .filter((row) => row.version === null)
        .map((row) => '任务 ' + row.id + ' · ' + row.status)
      report([...errors, ...pending].join('，'))
    }
    void resume().catch((e) => {
      if (active) report(e instanceof Error ? e.message : '原单查询失败')
    })
    return () => {
      active = false
    }
  }, [workspaceId, canvas.id, canvas.version, disabled, attempt])
  if (!message) return null
  return (
    <div role="status">
      {message}{' '}
      <button disabled={disabled} onClick={() => retry((n) => n + 1)}>
        重新查询任务
      </button>
    </div>
  )
}
