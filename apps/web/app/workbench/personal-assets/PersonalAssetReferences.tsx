'use client'

import { useState, type FormEvent } from 'react'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'

function ReferenceList({
  entry,
  canWrite,
  busy,
  onRemove,
}: {
  entry: PersonalAssetEntryView
  canWrite: boolean
  busy: boolean
  onRemove: (entryId: string, referenceId: string) => Promise<void>
}) {
  return (
    <ul className="personal-reference-list">
      {entry.references.map((reference) => (
        <li
          key={reference.id}
          className="personal-reference-item"
          data-testid="personal-asset-reference"
          data-reference-id={reference.id}
          data-target={reference.target}
        >
          <code>{reference.target}</code>
          {canWrite ? (
            <button
              className="os-button os-button--ghost personal-mini-button"
              type="button"
              data-testid="personal-reference-remove"
              disabled={busy}
              onClick={() => void onRemove(entry.id, reference.id)}
            >
              移除引用
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

function ReferenceForm({
  entry,
  busy,
  onAdd,
}: {
  entry: PersonalAssetEntryView
  busy: boolean
  onAdd: (entryId: string, target: string) => Promise<boolean>
}) {
  const [target, setTarget] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const added = await onAdd(entry.id, target)
    if (added) setTarget('')
  }

  return (
    <form className="personal-reference-form" onSubmit={(event) => void submit(event)}>
      <input
        className="os-input"
        aria-label={`${entry.title} 的画布引用目标`}
        data-testid="personal-reference-target"
        placeholder="如 canvas:<canvasId>:node:<nodeId>"
        value={target}
        maxLength={200}
        onChange={(event) => setTarget(event.target.value)}
      />
      <button
        className="os-button os-button--ghost"
        type="submit"
        data-testid="personal-reference-add"
        disabled={busy}
      >
        添加引用
      </button>
    </form>
  )
}

export function PersonalAssetReferences({
  entry,
  canWrite,
  busy,
  onAdd,
  onRemove,
}: {
  entry: PersonalAssetEntryView
  canWrite: boolean
  busy: boolean
  onAdd: (entryId: string, target: string) => Promise<boolean>
  onRemove: (entryId: string, referenceId: string) => Promise<void>
}) {
  return (
    <div className="personal-references">
      <div className="personal-references-head">
        <span>画布引用</span>
        <span className="count-badge" data-testid="personal-reference-count">
          {entry.references.length} 项
        </span>
      </div>
      <ReferenceList entry={entry} canWrite={canWrite} busy={busy} onRemove={onRemove} />
      {canWrite ? <ReferenceForm entry={entry} busy={busy} onAdd={onAdd} /> : null}
    </div>
  )
}
