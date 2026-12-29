'use client'

import styles from './Library.module.css'
import { useState, type FormEvent } from 'react'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'

import { CopyValue } from '../asset-browser/index.ts'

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
    <ul className={styles.referenceList}>
      {entry.references.map((reference, index) => (
        <li
          key={reference.id}
          className={styles.referenceItem}
          data-testid="personal-asset-reference"
          data-reference-id={reference.id}
          data-target={reference.target}
        >
          <details>
            <summary>
              画布引用 {index + 1} /{' '}
              <span data-testid="personal-reference-count">{entry.references.length}</span>
            </summary>
            <CopyValue label="引用目标" value={reference.target} />
            <CopyValue label="引用 ID" value={reference.id} />
          </details>
          {canWrite ? (
            <button
              className={`os-button os-button--ghost ${styles.miniButton}`}
              type="button"
              data-testid="personal-reference-remove"
              aria-label={`移除引用 ${index + 1}`}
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
    <form className={styles.referenceForm} onSubmit={(event) => void submit(event)}>
      <input
        className="os-input"
        aria-label={`${entry.title} 的画布引用目标`}
        data-testid="personal-reference-target"
        placeholder="粘贴画布引用"
        title="格式示例：canvas:<canvasId>:node:<nodeId>"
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
  if (!canWrite && !entry.references.length) return null
  return (
    <div className={styles.references}>
      {entry.references.length > 0 ? (
        <ReferenceList entry={entry} canWrite={canWrite} busy={busy} onRemove={onRemove} />
      ) : null}
      {canWrite ? <ReferenceForm entry={entry} busy={busy} onAdd={onAdd} /> : null}
    </div>
  )
}
