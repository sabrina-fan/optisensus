import { useEffect, useState } from 'react'
import type { DraftRunItem } from '../../../../../../lib/image-workflow-types.ts'
import { preview, type Batch, type Options, type Preview } from './workflow-batch.ts'
export { sendBatch, type Batch } from './workflow-batch.ts'

async function prepare(options: Options, input: Batch) {
  if (!options.image) return null
  return preview(options.base, input)
}

function matches(reviewed: Preview | null, input: Batch): reviewed is Preview {
  if (!reviewed) return false
  const previous = reviewed.input
  return (
    previous.idempotencyKey === input.idempotencyKey &&
    previous.bindingId === input.bindingId &&
    previous.items.length === input.items.length &&
    input.items.every((item, i) => item === previous.items[i])
  )
}

function visiblePreview(shown: Preview | null, batch: Batch) {
  if (
    !shown ||
    shown.input.bindingId !== batch.bindingId ||
    shown.input.idempotencyKey !== batch.idempotencyKey
  )
    return null
  if (shown.input.items === batch.items) return shown
  const [item] = shown.input.items
  return shown.input.items.length === 1 && item?.seriesPrompt !== undefined && batch.items.includes(item)
    ? shown
    : null
}

export function useWorkflowPreview(options: Options, batch: Batch, ready: boolean) {
  const [shown, setShown] = useState<Preview | null>(null)
  const { base, image } = options
  const { bindingId, items, idempotencyKey } = batch
  const [checked, setChecked] = useState<{ items: DraftRunItem[]; idempotencyKey: string; error?: string }>()
  const current = visiblePreview(shown, batch)
  const checkedBatch = checked?.items === items && checked.idempotencyKey === idempotencyKey
  const checking = ready && image && !current && !checkedBatch
  useEffect(() => {
    if (!checking) return
    let active = true
    const timer = setTimeout(() => {
      void prepare({ base, image }, { bindingId, items, idempotencyKey })
        .then((result) => {
          if (!active) return
          setShown(result)
          setChecked({ idempotencyKey, items })
        })
        .catch(() => {
          if (active) setChecked({ idempotencyKey, items, error: '未能预览最终提示词，请检查输入后重试。' })
        })
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [base, image, bindingId, items, idempotencyKey, checking])
  return {
    current,
    checking,
    error: checkedBatch ? checked.error : undefined,
    async review(input: Batch) {
      if (matches(current, input)) return current
      const next = await prepare(options, input)
      if (!next) return null
      setShown(next)
      return next.hasSystemPrompt ? undefined : next
    },
    async refresh(input: Batch) {
      setShown(null)
      setShown({ ...(await preview(base, input)), changed: true })
    },
  }
}
