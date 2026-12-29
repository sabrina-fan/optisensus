'use client'

import { useEffect, useRef, useState } from 'react'
import { scriptVideoErrorText, stopScriptTasks } from '../../../../../../lib/script-video-client.ts'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

type Batch = { copyId: string; version: number; requestKey: string }

function StopControls({
  base,
  copyId,
  version,
  requestKey,
  requested,
}: Batch & { base: string; requested: boolean }) {
  const [state, setState] = useState<'idle' | 'sending' | 'requested'>('idle')
  const sending = useRef(false)
  const active = useRef(true)
  const stopping = requested || state === 'requested'
  const [error, setError] = useState('')
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      sending.current = false
    }
  }, [])
  async function stop() {
    if (sending.current || stopping) return
    sending.current = true
    setState('sending')
    setError('')
    try {
      await stopScriptTasks(base, copyId, { version, requestKey })
      if (active.current) setState('requested')
    } catch (cause) {
      if (active.current) {
        setError(scriptVideoErrorText(cause, '停止请求未送达，请重试。'))
        setState('idle')
      }
    } finally {
      sending.current = false
    }
  }
  return (
    <div className={styles.conflict} data-testid="script-video-stop-controls">
      <div role="status" data-testid="script-video-stop-notice">
        <strong>{stopping ? '已请求停止' : state === 'sending' ? '正在请求停止…' : '正在编写分镜'}</strong>
        <p>
          {error ||
            (stopping
              ? '等待当前分镜回执，后续任务不再送出。'
              : '停止后保留已完成的分镜，已受理的调用按实际结果计费。')}
        </p>
      </div>
      <button
        type="button"
        className={styles.buttonSecondary}
        data-testid="script-video-stop"
        disabled={state !== 'idle' || requested}
        onClick={() => void stop()}
      >
        停止
      </button>
    </div>
  )
}

export function StopStoryboard({ controller }: { controller: ScriptVideoWorkspaceController }) {
  const { activeBoard, detail } = controller.state
  if (!detail) return null
  const board = detail.tasks.find(
    (t) =>
      t.kind === 'storyboard' &&
      (t.status === 'pending' || t.status === 'stop_requested') &&
      t.result.batchKey,
  )
  const batch =
    activeBoard ??
    (board?.result.batchKey
      ? { copyId: detail.copy.copyId, version: detail.version.version, requestKey: board.result.batchKey }
      : null)
  if (!batch || batch.copyId !== detail.copy.copyId) return null
  return (
    <StopControls
      key={batch.requestKey}
      copyId={batch.copyId}
      requestKey={batch.requestKey}
      version={batch.version}
      base={controller.base}
      requested={!activeBoard && board?.status === 'stop_requested'}
    />
  )
}
