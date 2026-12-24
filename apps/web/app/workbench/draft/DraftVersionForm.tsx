'use client'

import { useEffect, useState, type FormEvent } from 'react'
import {
  toggleAssetSelection,
  type DraftAssetOption,
  type DraftSaveInput,
  type DraftView,
} from '../../../lib/draft-model.ts'
import { DraftFormActions, DraftFormFields } from './DraftFields.tsx'

function initialSelection(draft: DraftView): string[] {
  return draft.references.map((reference) => reference.assetId)
}

function currentText(draft: DraftView): string {
  const current = draft.versions.find((version) => version.version === draft.currentVersion)
  return current?.text ?? draft.versions[0]?.text ?? ''
}

const DRAFT_VERSION_LABELS = {
  title: '版本标题',
  body: '版本正文',
  titleTestId: 'draft-edit-title',
  bodyTestId: 'draft-edit-text',
  pickerTestId: 'draft-edit-ref-option',
}

export function DraftVersionForm({
  draft,
  assets,
  canWrite,
  busyKey,
  onSave,
}: {
  draft: DraftView
  assets: readonly DraftAssetOption[]
  canWrite: boolean
  busyKey: string | undefined
  onSave: (input: DraftSaveInput) => Promise<boolean>
}) {
  const [title, setTitle] = useState(draft.title)
  const [text, setText] = useState(currentText(draft))
  const [selected, setSelected] = useState<string[]>(() => initialSelection(draft))
  const disabled = !canWrite || busyKey !== undefined

  useEffect(() => {
    setTitle(draft.title)
    setText(currentText(draft))
    setSelected(initialSelection(draft))
  }, [draft.draftId, draft.currentVersion, assets])

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (disabled) return
    await onSave({
      title,
      text,
      references: selected.map((assetId) => ({ assetId })),
    })
  }

  return (
    <form
      className="gallery-form-block draft-version-form"
      data-testid="draft-version-form"
      onSubmit={(event) => void submit(event)}
    >
      <h4>保存新版本</h4>
      <p className="gallery-hint">修改文字或重新选择素材后保存会生成新版本，历史版本继续保留。</p>
      <DraftFormFields
        labels={DRAFT_VERSION_LABELS}
        values={{ title, text, selected }}
        assets={assets}
        disabled={disabled}
        handlers={{
          onTitle: setTitle,
          onText: setText,
          onToggle: (assetId) => setSelected((current) => toggleAssetSelection(current, assetId)),
        }}
      />
      <DraftFormActions
        testId="draft-save-version"
        disabled={disabled}
        label={busyKey === `version:${draft.draftId}` ? '正在保存版本…' : '保存新版本'}
      />
    </form>
  )
}
