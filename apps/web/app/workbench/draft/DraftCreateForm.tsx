'use client'

import { useState, type FormEvent } from 'react'
import { toggleAssetSelection, type DraftAssetOption, type DraftSaveInput } from '../../../lib/draft-model.ts'
import { DraftFormActions, DraftFormFields } from './DraftFields.tsx'

const DRAFT_CREATE_LABELS = {
  title: '草稿标题',
  body: '正文文字',
  titleTestId: 'draft-title',
  bodyTestId: 'draft-text',
  pickerTestId: 'draft-ref-option',
}

export function DraftCreateForm({
  assets,
  canWrite,
  busyKey,
  onCreate,
}: {
  assets: readonly DraftAssetOption[]
  canWrite: boolean
  busyKey: string | undefined
  onCreate: (input: DraftSaveInput) => Promise<boolean>
}) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const disabled = !canWrite || busyKey !== undefined

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (disabled) return
    const saved = await onCreate({
      title,
      text,
      references: selected.map((assetId) => ({ assetId })),
    })
    if (saved) {
      setTitle('')
      setText('')
      setSelected([])
    }
  }

  return (
    <form
      className="gallery-form-block draft-create"
      data-testid="draft-create"
      onSubmit={(event) => void submit(event)}
    >
      <h4>新建草稿</h4>
      <DraftFormFields
        labels={DRAFT_CREATE_LABELS}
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
        testId="draft-save"
        disabled={disabled}
        label={busyKey === 'create' ? '正在保存草稿…' : '保存草稿'}
      />
    </form>
  )
}
