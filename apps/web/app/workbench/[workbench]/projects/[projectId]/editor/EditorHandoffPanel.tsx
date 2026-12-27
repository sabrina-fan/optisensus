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
import styles from './editor.module.css'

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
      <div className={styles.deliveryGrid}>
        <HandoffTaskFields form={form} onPatch={onPatch} />
        <HandoffMetaFields form={form} onPatch={onPatch} />
      </div>
      <HandoffSizeFields form={form} onPatch={onPatch} />
      {videos.length === 0 ? (
        <p className={styles.warning} data-testid="editor-handoff-no-video">
          项目中没有可用的视频素材，请先上传源成片后再交接。
        </p>
      ) : null}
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
      className={styles.deliveryError}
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
  return (
    <form
      className={styles.deliveryForm}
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

function HandoffPanelHead() {
  return (
    <div className={styles.panelHead}>
      <div>
        <a href="#cut" className={styles.eyebrow}>
          ↑ 返回剪辑台
        </a>
        <p className={styles.eyebrow}>任务交接</p>
        <h2>自动剪辑 / 图书草稿交接为可编辑工程</h2>
        <p className={styles.note}>
          保留来源任务标识、版本、源素材与图书元数据，生成可继续编辑的新工程并保存修订
          0；同版来源重复交接会复用已有工程。
        </p>
      </div>
      <span className={styles.badge}>原任务保持可查</span>
    </div>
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
      <HandoffPanelHead />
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
          只读权限：不能发起交接，仍可查看交接记录与打开目标工程。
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
