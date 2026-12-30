'use client'
import { useEffect, useRef, useState } from 'react'
import { readJsonRecord } from '../../../../../../lib/identity-client.ts'
import styles from './history.module.css'

type Target = { base: string; historyId: string; versionNo: number }
const invalid = '全文校验失败，请重新展开。'

async function readPart(path: string, i: number, historyId: string, versionNo: number, signal: AbortSignal) {
  const response = await fetch(path + '?part=' + i, { signal, cache: 'no-store' })
  if (response.status === 410) throw new Error('此版本未保存正文，不可恢复。')
  if (response.status === 413) throw new Error('正文超过 120000 字上限，无法展开。')
  if (!response.ok) throw new Error('未找到此版本或当前账号无权查看。')
  const data = await readJsonRecord(response)
  if (
    data?.historyId !== historyId ||
    data.versionNo !== versionNo ||
    data.part !== i ||
    typeof data.text !== 'string' ||
    data.type !== 'subtitle-srt'
  )
    throw new Error(invalid)
  return { text: data.text, sha256: data.sha256, length: data.length, parts: data.parts }
}
function checkedCount(count: unknown) {
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 4)
    throw new Error(invalid)
  return count
}
async function loadText({ base, historyId, versionNo }: Target, signal: AbortSignal) {
  const path = base + '/' + encodeURIComponent(historyId) + '/fulltext/' + versionNo
  let text = ''
  let digest: unknown
  let length: unknown
  let parts = 1
  for (let i = 0; i < parts; i++) {
    const data = await readPart(path, i, historyId, versionNo, signal)
    if (i === 0) {
      digest = data.sha256
      length = data.length
      parts = checkedCount(data.parts)
    }
    if (parts !== data.parts || digest !== data.sha256 || length !== data.length) throw new Error(invalid)
    text += data.text
  }
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const actual = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (actual !== digest || Array.from(text).length !== length) throw new Error(invalid)
  return text
}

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
      const value = await loadText(target, current.signal)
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
