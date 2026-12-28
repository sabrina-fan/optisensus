'use client'

import { useEffect, useState } from 'react'
import { generateStudioIdeas } from '../../../../../../lib/book-studio-client.ts'
import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { fetchModelSelections } from '../../../../../../lib/model-settings-client.ts'
import type { StudioRun } from './useBookStudio.ts'
import styles from './book-studio.module.css'

type Props = {
  base: string
  bookId: string
  researchRun: string
  busy: string | null
  canWrite: boolean
  run: StudioRun
}

async function actor() {
  const response = await fetch('/api/auth/get-session', { cache: 'no-store', credentials: 'same-origin' })
  const id = asRecord((await readJsonRecord(response))?.user)?.id
  if (!response.ok || typeof id !== 'string' || !id) throw new Error('请重新登录后核对选稿权限。')
  return id
}

type Order = { user: string; slot: string; key: string | null }

async function pendingOrder(base: string, bookId: string, round: string): Promise<Order> {
  const user = await actor()
  const slot = JSON.stringify(['book-ideas', user, base, bookId, round])
  return { user, slot, key: sessionStorage.getItem(slot) }
}

function useGeneration({ base, bookId, researchRun, busy, canWrite, run }: Props) {
  const [order, setOrder] = useState<Order>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!canWrite) return
    let active = true
    void pendingOrder(base, bookId, researchRun).then(
      (value) => {
        if (active) setOrder(value)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [base, bookId, researchRun, canWrite])

  function clear() {
    if (!order) return
    sessionStorage.removeItem(order.slot)
    setOrder({ ...order, key: null })
  }
  function generate() {
    if (!order || busy || !canWrite) return
    void run(
      'ideas',
      async () => {
        const selections = await fetchModelSelections(base.replace(/\/books$/u, '/models'))
        const configured = selections.some((row) => row.purpose === 'book.ideas')
        if ((await actor()) !== order.user) throw new Error('当前账号已变化，请刷新图书页。')
        const key = sessionStorage.getItem(order.slot) ?? 'book-ideas-ui-' + crypto.randomUUID()
        sessionStorage.setItem(order.slot, key)
        setOrder({ ...order, key })
        const result = await generateStudioIdeas(base, bookId, {
          mode: 'ai',
          // 网页读到空配置后仍可能发生首配，旧默认值仅作兜底。
          ...(!configured && { profileKey: 'book-ideas-default', profileFallback: true }),
          idempotencyKey: key,
          ...(researchRun && { researchRun }),
        })
        clear()
        return result
      },
      'AI 稿件已生成。',
    )
  }
  return { order, failed, generate, clear }
}

export function StudioIdeaGeneration(props: Props) {
  const { canWrite, busy } = props
  const { order, failed, generate, clear } = useGeneration(props)
  const disabled = !!busy || !canWrite || !order
  return (
    <>
      {failed && <span role="alert">无法核对本次请求，请检查登录和浏览器存储后刷新。</span>}
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="book-studio-generate-ideas"
        disabled={disabled}
        onClick={generate}
      >
        {busy === 'ideas' ? '生成中…' : order?.key ? '重试原请求' : '生成稿件'}
      </button>
      {!disabled && order.key && (
        <>
          <span className={styles.note}>
            上次请求尚未确认。放弃重试不会取消已提交的任务，重新生成可能再次计费。
          </span>
          <button type="button" className="os-button" onClick={clear}>
            放弃重试
          </button>
        </>
      )}
    </>
  )
}
