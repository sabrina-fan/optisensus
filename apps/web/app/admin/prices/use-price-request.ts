import { useEffect, useRef, useState, type FormEvent } from 'react'
import { saveEstimate } from './actions.ts'

export type PriceNotice = Awaited<ReturnType<typeof saveEstimate>>
export type PriceAccessLoss = {
  message: string
  to: '/login' | '/workbench'
}

type EffectiveAt = { value: string; notice?: never } | { value?: never; notice: PriceNotice } | null

function accessLossOf(result: PriceNotice): PriceAccessLoss | undefined {
  if (result.ok || (result.kind !== 'unauthenticated' && result.kind !== 'forbidden')) return undefined
  return {
    message: result.message,
    to: result.kind === 'unauthenticated' ? '/login' : '/workbench',
  }
}

function resolveEffectiveAt(data: FormData): EffectiveAt {
  const time = data.get('effectiveAt')
  if (typeof time !== 'string') return null
  if (!time) return { value: new Date().toISOString() }
  if (!Number.isFinite(Date.parse(time))) {
    return { notice: { ok: false, kind: 'invalid', message: '生效时间无效。' } }
  }
  return { value: new Date(time).toISOString() }
}

function isCurrent(mounted: { current: boolean }, sequence: { current: number }, id: number) {
  return mounted.current && sequence.current === id
}

export function usePriceRequest({
  onSaved,
  onAccessLoss,
}: {
  onSaved: () => void
  onAccessLoss: (loss: PriceAccessLoss) => void
}) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<PriceNotice>()
  const inFlight = useRef(false)
  const sequence = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      sequence.current++
    }
  }, [])

  function acceptResult(result: PriceNotice, id: number) {
    if (!isCurrent(mounted, sequence, id)) return
    setNotice(result)
    const loss = accessLossOf(result)
    if (loss) onAccessLoss(loss)
    else if (result.ok) onSaved()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    const data = new FormData(event.currentTarget)
    const effectiveAt = resolveEffectiveAt(data)
    if (!effectiveAt) return
    if (effectiveAt.notice) {
      setNotice(effectiveAt.notice)
      return
    }
    data.set('effectiveAt', effectiveAt.value)

    inFlight.current = true
    const id = ++sequence.current
    setNotice(undefined)
    setBusy(true)
    try {
      acceptResult(await saveEstimate(data), id)
    } catch {
      if (!isCurrent(mounted, sequence, id)) return
      setNotice({ ok: false, kind: 'uncertain', message: '未能确认保存结果，请先重新查询价格版本。' })
    } finally {
      if (isCurrent(mounted, sequence, id)) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }

  return { busy, notice, submit }
}
