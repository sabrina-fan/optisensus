'use client'

import { useMemo, useState } from 'react'
import { videoAssetOptions, type EditorAssetOption } from '../../../../../../lib/editor-model.ts'
import { defaultHandoffForm } from '../../../../../../lib/editor-delivery-model.ts'
import type { DeliveryAttemptFailure, HandoffForm } from '../../../../../../lib/editor-delivery-types.ts'
import {
  HandoffMetaFields,
  HandoffSelectFields,
  HandoffSizeFields,
  HandoffTaskFields,
  validateHandoff,
} from './editor-handoff-fields.tsx'
import { HandoffHistory, HandoffResultNotice } from './EditorHandoffHistory.tsx'
import type { EditorDeliveryState } from './use-editor-delivery.ts'
import { EditorPanelHeader } from './EditorPanelHeader.tsx'
import styles from './editor.module.css'
import delivery from './editor-delivery.module.css'

function HandoffFormFields({
  form,
  videos,
  selectedId,
  onPatch,
}: {
  form: HandoffForm
  videos: readonly EditorAssetOption[]
  selectedId: string
  onPatch: (patch: Partial<HandoffForm>) => void
}) {
  return (
    <>
      <HandoffSelectFields form={form} videos={videos} selectedId={selectedId} onPatch={onPatch} />
      <div className={delivery.deliveryGrid}>
        <HandoffTaskFields form={form} onPatch={onPatch} />
        <HandoffMetaFields form={form} onPatch={onPatch} />
      </div>
      <HandoffSizeFields form={form} onPatch={onPatch} />
    </>
  )
}

function HandoffFailure({
  localError,
  failure,
}: {
  localError: string | null
  failure: DeliveryAttemptFailure | null
}) {
  if (!localError && !failure) return null
  return (
    <div
      className={styles.errorAlert}
      role="alert"
      data-testid="editor-handoff-error"
      data-code={failure?.code ?? 'VALIDATION'}
    >
      {failure?.message ?? localError}
    </div>
  )
}

function HandoffForm({
  form,
  videos,
  selected,
  onPatch,
  onSubmit,
  busy,
}: {
  form: HandoffForm
  videos: readonly EditorAssetOption[]
  selected: EditorAssetOption | undefined
  onPatch: (patch: Partial<HandoffForm>) => void
  onSubmit: () => void
  busy: boolean
}) {
  if (!videos.length)
    return (
      <p className={styles.note} data-testid="editor-handoff-no-video">
        选好源成片后可交接到新工程。
      </p>
    )
  return (
    <form
      className={delivery.deliveryForm}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <HandoffFormFields form={form} videos={videos} selectedId={selected?.id ?? ''} onPatch={onPatch} />
      <div className={styles.actions}>
        <button
          type="submit"
          className="os-button os-button--primary"
          disabled={busy}
          data-testid="editor-handoff-submit"
        >
          {busy ? '正在交接…' : '交接为可编辑工程'}
        </button>
        <span className={styles.hint}>交接不会修改来源任务与已有工程修订。</span>
      </div>
    </form>
  )
}

export function EditorHandoffPanel({
  workspaceId,
  projectName,
  assets,
  state,
  canWrite,
}: {
  workspaceId: string
  projectName: string
  assets: readonly EditorAssetOption[]
  state: EditorDeliveryState
  canWrite: boolean
}) {
  const [form, setForm] = useState<HandoffForm>(() => defaultHandoffForm(projectName))
  const [localError, setLocalError] = useState<string | null>(null)
  const videos = useMemo(() => videoAssetOptions(assets), [assets])
  const selected = videos.find((asset) => asset.id === form.sourceAssetId) ?? videos[0]
  const patch = (next: Partial<HandoffForm>) => setForm((current) => ({ ...current, ...next }))
  const submit = async () => {
    const problem = validateHandoff(form, selected !== undefined)
    if (problem) {
      setLocalError(problem)
      return
    }
    if (!selected) return
    setLocalError(null)
    await state.handoff.submit(form, { id: selected.id, versionId: selected.versionId })
  }
  return (
    <section className={styles.panel} id="handoff" tabIndex={-1} data-testid="editor-handoff-panel">
      <EditorPanelHeader
        title="工程交接"
        note={canWrite ? '自动剪辑或图书草稿将生成新工程，同一来源版本可复用。' : undefined}
      />
      {canWrite ? (
        <HandoffForm
          form={form}
          videos={videos}
          selected={selected}
          onPatch={patch}
          onSubmit={() => void submit()}
          busy={state.handoff.busy}
        />
      ) : (
        <p className={styles.readonlyNote} data-testid="editor-handoff-readonly">
          可从交接记录打开目标工程。
        </p>
      )}
      <HandoffFailure localError={localError} failure={state.handoff.error} />
      {state.handoff.notice ? (
        <HandoffResultNotice workspaceId={workspaceId} notice={state.handoff.notice} />
      ) : null}
      <HandoffHistory workspaceId={workspaceId} state={state} />
    </section>
  )
}
