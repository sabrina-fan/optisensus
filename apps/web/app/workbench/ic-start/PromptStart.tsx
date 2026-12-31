'use client'
import { useEffect, useRef, useState } from 'react'
import { useWorkbenchSession } from '../WorkbenchSessionProvider.tsx'
import { pending, start, type Origin } from './prompt-start.ts'
import styles from './PromptStart.module.css'

export function PromptStart({ workspaceId }: { workspaceId: string }) {
  const actor = useWorkbenchSession()?.user?.accountKey
  return actor ? (
    <Form key={JSON.stringify([workspaceId, actor])} workspaceId={workspaceId} actor={actor} />
  ) : null
}

function useCreation(origin: Origin) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { actor, workspaceId } = origin
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    setText(pending({ actor, workspaceId })?.text ?? '')
    function stop() {
      request.current?.abort()
      request.current = null
      setBusy(false)
    }
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      request.current?.abort()
    }
  }, [actor, workspaceId])
  async function submit() {
    if (!text.trim() || request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      const canvasId = await start(origin, text, controller.signal)
      if (!controller.signal.aborted)
        window.location.assign(
          '/ic-001/canvas?' + new URLSearchParams({ workspaceId: origin.workspaceId, canvasId }),
        )
    } catch (e) {
      if (controller.signal.aborted) return
      request.current = null
      setBusy(false)
      setError(e instanceof Error ? e.message : '创建失败，请重试')
    }
  }
  return { text, setText, busy, error, submit }
}
function Form(origin: Origin) {
  const { text, setText, busy, error, submit } = useCreation(origin)
  return (
    <form
      className={styles.prompt}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <textarea
        aria-label="创作需求"
        rows={2}
        maxLength={4000}
        placeholder="描述你想创作的内容，例如为海岸日出设计三组分镜"
        value={text}
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
      />
      <div>
        <span>创建画布并发送给助手</span>
        <button className="os-button os-button--primary" disabled={!text.trim() || busy} type="submit">
          {busy ? '正在创建…' : '开始创作'}
        </button>
      </div>
      {error && <span role="alert">{error}</span>}
    </form>
  )
}
