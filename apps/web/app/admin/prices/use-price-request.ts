import { useEffect, useRef, useState, type FormEvent } from 'react'
import { saveEstimate } from './actions.ts'

export type PriceNotice = Awaited<ReturnType<typeof saveEstimate>>
export type PriceAccessLoss = {
  message: string
  to: '/login' | '/workbench'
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    const data = new FormData(event.currentTarget)
    const time = data.get('effectiveAt')
    if (typeof time !== 'string') return
    if (time && !Number.isFinite(Date.parse(time))) {
      setNotice({ ok: false, kind: 'invalid', message: '生效时间无效。' })
      return
    }
    data.set('effectiveAt', time ? new Date(time).toISOString() : new Date().toISOString())

    inFlight.current = true
    const id = ++sequence.current
    setNotice(undefined)
    setBusy(true)
    try {
      const result = await saveEstimate(data)
      if (!mounted.current || sequence.current !== id) return
      if (!result.ok && (result.kind === 'unauthenticated' || result.kind === 'forbidden')) {
        setNotice(result)
        onAccessLoss({
          message: result.message,
          to: result.kind === 'unauthenticated' ? '/login' : '/workbench',
        })
        return
      }
      setNotice(result)
      if (result.ok) onSaved()
    } catch {
      if (!mounted.current || sequence.current !== id) return
      setNotice({ ok: false, kind: 'uncertain', message: '未能确认保存结果，请先重新查询价格版本。' })
    } finally {
      if (mounted.current && sequence.current === id) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }

  return { busy, notice, submit }
}
