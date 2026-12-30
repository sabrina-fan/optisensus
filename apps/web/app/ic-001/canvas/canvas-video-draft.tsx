import { useState } from 'react'
import {
  draftOrders,
  promotionRequest,
  promoteDraft,
  hasPromotion,
  type DraftScope,
} from '../../../lib/ic/canvas/canvas-node-draft.ts'
import styles from './CanvasArchive.module.css'

function useDraft(scope: DraftScope, disabled: boolean) {
  const [ids, setIds] = useState<string[]>([])
  const [draft, setDraft] = useState<Awaited<ReturnType<typeof promotionRequest>>>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  async function act(action: () => Promise<string>) {
    if (disabled || busy) return
    setBusy(true)
    setNotice('正在核对原单…')
    try {
      setNotice(await action())
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '原单核对失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  async function load() {
    setDraft(undefined)
    const orders = await draftOrders(scope)
    setIds(orders)
    return orders.length ? '选择原任务核对草稿凭证' : '此项目没有匹配的已完成任务'
  }
  async function choose(id: string) {
    setDraft(undefined)
    if (!id) return '请选择原任务'
    const next = await promotionRequest(scope, id)
    setDraft(next)
    return '草稿版本 · ' + next.sourceDraft.platformVersionId
  }
  return { ids, draft, busy, notice, act, load, choose }
}
export function DraftPanel({ disabled, ...scope }: DraftScope & { disabled: boolean }) {
  const { ids, draft, busy, notice, act, load, choose } = useDraft(scope, disabled)
  if (!scope.projectId || !hasPromotion(scope.profile)) return null
  return (
    <details>
      <summary>草稿转 1080p 正片</summary>
      <p>沿用原稿的提示词和时长，草稿会保留在项目中。</p>
      <div className={styles.inlineControls}>
        <button type="button" disabled={disabled || busy} onClick={() => void act(load)}>
          读取原任务
        </button>
        {ids.length > 0 && (
          <label>
            原任务
            <select
              className={styles.select}
              disabled={disabled || busy}
              value={draft?.sourceDraft.invocationId ?? ''}
              onChange={(e) => void act(() => choose(e.target.value))}
            >
              <option value="">选择已完成任务</option>
              {ids.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        )}
        {draft && (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => void act(() => promoteDraft(scope, draft))}
          >
            转正片或查询原单
          </button>
        )}
      </div>
      <p role="status">{notice}</p>
    </details>
  )
}
