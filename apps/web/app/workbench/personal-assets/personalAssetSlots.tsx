'use client'

import styles from './Library.module.css'
import type { PersonalAssetEntryView, PersonalAssetKind } from '../../../lib/personal-assets-model.ts'
import type { usePersonalAssetsState } from '../../../lib/personal-assets-state.ts'
import type { AssetSlots } from '../asset-browser/index.ts'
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

type Entry = PersonalAssetEntryView

function duplicateLabels(entries: readonly Entry[]) {
  const groups = new Map<string, string[]>()
  for (const entry of entries) {
    const ids = groups.get(entry.title) ?? []
    ids.push(entry.id)
    groups.set(entry.title, ids)
  }
  const labels = new Map<string, string>()
  for (const ids of groups.values()) {
    if (ids.length > 1) ids.forEach((id, index) => labels.set(id, `(${index + 1}/${ids.length})`))
  }
  return labels
}

function assetAttributes(entry: Entry) {
  return {
    'data-kind': entry.kind,
    'data-sha256': entry.file?.sha256 ?? '',
    'data-asset-version-id': entry.assetVersionId ?? '',
  }
}

export function personalAssetSlots(
  state: ReturnType<typeof usePersonalAssetsState>,
  insert: ((entry: Entry) => void) | undefined,
  inserting: ReadonlySet<string>,
): AssetSlots<Entry> {
  const labels = duplicateLabels(state.entries)
  return {
    qualifier: (entry) => labels.get(entry.id),
    kind: (entry) => KIND_LABELS[entry.kind],
    attributes: assetAttributes,
    preview: (entry) => <PersonalAssetPreview entry={entry} previews={state.previews} />,
    details: (entry) => <PersonalAssetMeta entry={entry} />,
    writeActions: (entry, busy, edit) => (
      <>
        {insert && entry.kind !== 'model' && (
          <button
            className="os-button os-button--primary"
            type="button"
            data-testid="personal-asset-insert"
            aria-label={['插入', entry.title, labels.get(entry.id), '到画布'].filter(Boolean).join(' ')}
            disabled={busy}
            onClick={() => insert(entry)}
          >
            {inserting.has(entry.id) ? '插入中…' : '插入画布'}
          </button>
        )}
        {edit}
        <button
          className={`os-button os-button--ghost ${styles.danger}`}
          type="button"
          data-testid="personal-asset-delete"
          disabled={busy}
          onClick={() => void state.deleteEntry(entry.id)}
        >
          {state.busyKey === `delete:${entry.id}` ? '删除中…' : '删除'}
        </button>
      </>
    ),
    editor: (entry, close, busy) => (
      <PersonalAssetEditForm
        entry={entry}
        busy={busy}
        onSave={(draft) => state.updateEntry(entry.id, draft)}
        onCancel={close}
      />
    ),
    inspector: (entry, canWrite, busy) => (
      <PersonalAssetReferences
        entry={entry}
        canWrite={canWrite}
        busy={busy}
        onAdd={state.addReference}
        onRemove={state.removeReference}
      />
    ),
  }
}
