'use client'
import { useRouter } from 'next/navigation.js'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { PriceHistory, PriceVersion } from '../../../lib/model-settings-prices.ts'
import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { PriceForm, type PriceDraft } from './PriceForm.tsx'
import { Versions } from './Versions.tsx'
import styles from './PriceEditor.module.css'
import { usePriceRequest, type PriceAccessLoss } from './use-price-request.ts'

type PriceEditorProps = { history: PriceHistory | undefined; toolbar: ReactNode }

export function PriceEditor({ history, toolbar }: PriceEditorProps) {
  const router = useRouter()
  const [accessLoss, setAccessLoss] = useState<PriceAccessLoss>()
  const alert = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (!accessLoss) return
    alert.current?.focus()
    router.replace(accessLoss.to)
  }, [accessLoss, router])

  if (accessLoss)
    return (
      <WorkspaceLayout variant="management" label="价格历史">
        <p ref={alert} role="alert" tabIndex={-1}>
          {accessLoss.message}
        </p>
      </WorkspaceLayout>
    )
  if (!history)
    return (
      <WorkspaceLayout variant="management" label="价格历史" toolbar={toolbar}>
        {null}
      </WorkspaceLayout>
    )
  return <PriceWorkspace history={history} toolbar={toolbar} onAccessLoss={setAccessLoss} />
}

function PriceWorkspace({
  history,
  toolbar,
  onAccessLoss,
}: {
  history: PriceHistory
  toolbar: ReactNode
  onAccessLoss: (loss: PriceAccessLoss) => void
}) {
  const router = useRouter()
  const [draft, setDraft] = useState<PriceDraft>({ enabled: true })
  const [open, setOpen] = useState(true)
  const [formVersion, setFormVersion] = useState(0)
  const editor = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  const versionsHeading = useRef<HTMLHeadingElement>(null)
  const onSaved = useCallback(() => {
    origin.current = null
    setDraft({ enabled: true })
    setFormVersion((value) => value + 1)
    setOpen(true)
    router.refresh()
    requestAnimationFrame(() => versionsHeading.current?.focus())
  }, [router])
  const { busy, notice, submit } = usePriceRequest({ onSaved, onAccessLoss })

  useEffect(() => {
    if (!origin.current) return
    const field = !draft.row ? 'resolution' : draft.enabled ? 'unit' : 'priceVersion'
    editor.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus()
  }, [draft])

  function edit(row: PriceVersion, enabled: boolean, button: HTMLButtonElement) {
    if (busy) return
    origin.current = button
    setOpen(true)
    setDraft({ row, enabled })
  }
  function jump(button: HTMLButtonElement) {
    if (busy) return
    origin.current = button
    setOpen(true)
    setDraft({ ...draft })
  }
  function reset() {
    if (busy) return
    origin.current?.focus()
    origin.current = null
    setDraft({ enabled: true })
  }

  const formKey = [formVersion, draft.row?.priceVersion ?? 'new', draft.enabled].join(':')
  const inspector = {
    label: '估价表单',
    open,
    onOpenChange(next: boolean) {
      setOpen(next)
      if (!next) origin.current?.focus()
    },
    children: (
      <div className={styles.editor} ref={editor}>
        <PriceForm
          key={formKey}
          draft={draft}
          history={history}
          busy={busy}
          notice={notice}
          onSubmit={submit}
          onReset={reset}
        />
      </div>
    ),
  }
  return (
    <WorkspaceLayout variant="management" toolbar={toolbar} label="价格历史" inspector={inspector}>
      <Versions history={history} edit={edit} jump={jump} busy={busy} headingRef={versionsHeading} />
    </WorkspaceLayout>
  )
}
