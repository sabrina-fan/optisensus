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

type PriceWorkspaceProps = {
  history: PriceHistory
  toolbar: ReactNode
  onAccessLoss: (loss: PriceAccessLoss) => void
}

function usePriceSelection(onAccessLoss: (loss: PriceAccessLoss) => void) {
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
  const request = usePriceRequest({ onSaved, onAccessLoss })

  useEffect(() => {
    if (!origin.current) return
    const field = !draft.row ? 'resolution' : draft.enabled ? 'unit' : 'priceVersion'
    editor.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus()
  }, [draft])

  function edit(row: PriceVersion, enabled: boolean, button: HTMLButtonElement) {
    if (request.busy) return
    origin.current = button
    setOpen(true)
    setDraft({ row, enabled })
  }
  function jump(button: HTMLButtonElement) {
    if (request.busy) return
    origin.current = button
    setOpen(true)
    setDraft({ ...draft })
  }
  function reset() {
    if (request.busy) return
    origin.current?.focus()
    origin.current = null
    setDraft({ enabled: true })
  }
  return { draft, open, setOpen, formVersion, editor, origin, versionsHeading, edit, jump, reset, ...request }
}

function PriceFormPanel({
  editor,
  formKey,
  draft,
  history,
  busy,
  notice,
  submit,
  reset,
}: {
  editor: React.RefObject<HTMLDivElement | null>
  formKey: string
  draft: PriceDraft
  history: PriceHistory
  busy: boolean
  notice: ReturnType<typeof usePriceRequest>['notice']
  submit: ReturnType<typeof usePriceRequest>['submit']
  reset: () => void
}) {
  return (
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
  )
}

function PriceWorkspace({ history, toolbar, onAccessLoss }: PriceWorkspaceProps) {
  const {
    draft,
    open,
    setOpen,
    formVersion,
    editor,
    origin,
    versionsHeading,
    edit,
    jump,
    reset,
    busy,
    notice,
    submit,
  } = usePriceSelection(onAccessLoss)

  const formKey = [formVersion, draft.row?.priceVersion ?? 'new', draft.enabled].join(':')
  const inspector = {
    label: '估价表单',
    open,
    onOpenChange(next: boolean) {
      setOpen(next)
      if (!next) origin.current?.focus()
    },
    children: (
      <PriceFormPanel
        editor={editor}
        formKey={formKey}
        draft={draft}
        history={history}
        busy={busy}
        notice={notice}
        submit={submit}
        reset={reset}
      />
    ),
  }
  return (
    <WorkspaceLayout variant="management" toolbar={toolbar} label="价格历史" inspector={inspector}>
      <Versions history={history} edit={edit} jump={jump} busy={busy} headingRef={versionsHeading} />
    </WorkspaceLayout>
  )
}
