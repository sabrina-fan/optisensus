'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { PersonalAssetEntryView, PersonalAssetKind } from '../../../lib/personal-assets-model.ts'
import type { PersonalAssetsDraft } from '../../../lib/personal-assets-state.ts'
import type { PersonalAssetPreviewMap } from '../../../lib/personal-assets-previews.ts'
import { PersonalAssetEditForm } from './PersonalAssetEditForm.tsx'
import { PersonalAssetMeta } from './PersonalAssetMeta.tsx'
import { PersonalAssetPreview } from './PersonalAssetPreview.tsx'
import { PersonalAssetReferences } from './PersonalAssetReferences.tsx'

const KIND_LABELS: Record<PersonalAssetKind, string> = {
  text: '文字',
  model: '三维模型',
  image: '图片',
  video: '视频',
  audio: '音频',
}

type CardActions = {
  canWrite: boolean
  busyKey: string | undefined
  selected: boolean
  onInsert?: ((entry: PersonalAssetEntryView) => void) | undefined
  onToggleSelect: (entryId: string) => void
  onDelete: (entryId: string) => Promise<void>
  onUpdate: (entryId: string, draft: PersonalAssetsDraft) => Promise<boolean>
  onAddReference: (entryId: string, target: string) => Promise<boolean>
  onRemoveReference: (entryId: string, referenceId: string) => Promise<void>
}

function CardHeader({
  entry,
  actions,
  editing,
  onEdit,
}: {
  entry: PersonalAssetEntryView
  actions: CardActions
  editing: boolean
  onEdit: (editing: boolean) => void
}) {
  const busy = actions.busyKey !== undefined
  return (
    <header className="personal-card-head">
      <label className="personal-select-label">
        <input
          type="checkbox"
          data-testid="personal-asset-select"
          aria-label={`选择 ${entry.title}`}
          checked={actions.selected}
          onChange={() => actions.onToggleSelect(entry.id)}
        />
        <span className={`personal-kind personal-kind--${entry.kind}`} data-testid="personal-asset-kind">
          {KIND_LABELS[entry.kind]}
        </span>
      </label>
      <h3 className="personal-card-title" data-testid="personal-asset-title">
        {entry.title}
      </h3>
      {actions.canWrite && !editing ? (
        <CardActionButtons entry={entry} actions={actions} busy={busy} onEdit={onEdit} />
      ) : null}
    </header>
  )
}

function CardActionButtons({
  entry,
  actions,
  busy,
  onEdit,
}: {
  entry: PersonalAssetEntryView
  actions: CardActions
  busy: boolean
  onEdit: (editing: boolean) => void
}) {
  return (
    <div className="personal-card-actions">
      {actions.onInsert && entry.kind !== 'model' ? (
        <button
          className="os-button os-button--primary personal-mini-button"
          type="button"
          data-testid="personal-asset-insert"
          aria-label={`插入 ${entry.title} 到画布`}
          disabled={busy}
          onClick={() => actions.onInsert?.(entry)}
        >
          {actions.busyKey === `insert:${entry.id}` ? '插入中…' : '插入画布'}
        </button>
      ) : null}
      <button
        className="os-button os-button--ghost personal-mini-button"
        type="button"
        data-edit=""
        data-testid="personal-asset-edit"
        disabled={busy}
        onClick={() => onEdit(true)}
      >
        编辑
      </button>
      <button
        className="os-button os-button--ghost personal-mini-button personal-danger"
        type="button"
        data-testid="personal-asset-delete"
        disabled={busy}
        onClick={() => void actions.onDelete(entry.id)}
      >
        {actions.busyKey === `delete:${entry.id}` ? '删除中…' : '删除'}
      </button>
    </div>
  )
}

export function PersonalAssetCard({
  entry,
  previews,
  actions,
}: {
  entry: PersonalAssetEntryView
  previews: PersonalAssetPreviewMap
  actions: CardActions
}) {
  const [editing, setEditing] = useState(false)
  const row = useRef<HTMLElement>(null)
  const wasEditing = useRef(false)
  useLayoutEffect(() => {
    if (editing) row.current?.querySelector<HTMLInputElement>('form input')?.focus()
    else if (wasEditing.current) row.current?.querySelector<HTMLButtonElement>('[data-edit]')?.focus()
    wasEditing.current = editing
  }, [editing])
  const busy = actions.busyKey !== undefined
  return (
    <article
      ref={row}
      data-selected={actions.selected}
      className="personal-card"
      data-testid="personal-asset-item"
      data-entry-id={entry.id}
      data-kind={entry.kind}
      data-sha256={entry.file?.sha256 ?? ''}
      data-asset-version-id={entry.assetVersionId ?? ''}
    >
      <CardHeader entry={entry} actions={actions} editing={editing} onEdit={setEditing} />
      <div>
        <PersonalAssetPreview entry={entry} previews={previews} />
        <PersonalAssetMeta entry={entry} />
      </div>
      {editing ? (
        <PersonalAssetEditForm
          entry={entry}
          busy={busy}
          onSave={(draft) => actions.onUpdate(entry.id, draft)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <PersonalAssetReferences
          entry={entry}
          canWrite={actions.canWrite}
          busy={busy}
          onAdd={actions.onAddReference}
          onRemove={actions.onRemoveReference}
        />
      )}
    </article>
  )
}
