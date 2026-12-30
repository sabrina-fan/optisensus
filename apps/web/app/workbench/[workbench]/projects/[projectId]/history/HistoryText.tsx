'use client'
import { useEffect, useRef, useState } from 'react'
import { fetchProjectHistoryFullText } from '../../../../../../lib/project-history-client.ts'
import styles from './history.module.css'

type Target = { base: string; historyId: string; versionNo: number }
function useHistoryText(target: Target) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)
  function clear() {
    request.current?.abort()
    request.current = null
    setText('')
    setError('')
    setLoading(false)
  }
  useEffect(() => {
    window.addEventListener('pagehide', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      request.current?.abort()
      window.removeEventListener('pagehide', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  async function toggle() {
    if (request.current) {
      clear()
      return
    }
    const current = new AbortController()
    request.current = current
    setLoading(true)
    setError('')
    try {
      const value = await fetchProjectHistoryFullText(
        target.base,
        target.historyId,
        target.versionNo,
        current.signal,
      )
      if (!current.signal.aborted) setText(value)
    } catch (reason) {
      if (current.signal.aborted) return
      request.current = null
      setError(
        reason instanceof Error && !(reason instanceof TypeError) ? reason.message : '暂时无法读取全文。',
      )
    } finally {
      if (!current.signal.aborted) setLoading(false)
    }
  }
  return { text, error, loading, toggle }
}
export function HistoryText(target: Target) {
  const { text, error, loading, toggle } = useHistoryText(target)
  return (
    <div className={styles.stack}>
      <button
        type="button"
        data-testid="history-fulltext"
        className="os-button os-button--secondary"
        aria-expanded={!!text}
        onClick={() => void toggle()}
      >
        {loading ? '取消读取' : text ? '收起全文' : '展开全文'}
      </button>
      {error && (
        <p role="alert" className={styles.note}>
          {error}
        </p>
      )}
      {text && (
        <>
          <span className={styles.hint}>
            V{target.versionNo} · 成片字幕 · {Array.from(text).length} 字
          </span>
          <pre className={styles.fullText} data-testid="history-text" aria-label="成片字幕全文" tabIndex={0}>
            {text}
          </pre>
        </>
      )}
    </div>
  )
}
