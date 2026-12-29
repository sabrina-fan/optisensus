'use client'

import styles from './Library.module.css'
import { useState, type FormEvent } from 'react'
import { parseTagInput, type PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import type { PersonalAssetsDraft } from '../../../lib/personal-assets-state.ts'

function EditContentField({ content, onContent }: { content: string; onContent: (value: string) => void }) {
  return (
    <label className="os-field">
      <span>内容</span>
      <textarea
        className={`os-input ${styles.textarea}`}
        data-testid="personal-edit-content"
        value={content}
        rows={3}
        onChange={(event) => onContent(event.target.value)}
      />
    </label>
  )
}

function EditMetaFields({
  entry,
  title,
  content,
  tags,
  category,
  onTitle,
  onContent,
  onTags,
  onCategory,
}: {
  entry: PersonalAssetEntryView
  title: string
  content: string
  tags: string
  category: string
  onTitle: (value: string) => void
  onContent: (value: string) => void
  onTags: (value: string) => void
  onCategory: (value: string) => void
}) {
  return (
    <>
      <label className="os-field">
        <span>标题</span>
        <input
          className="os-input"
          data-testid="personal-edit-title"
          value={title}
          maxLength={200}
          onChange={(event) => onTitle(event.target.value)}
        />
      </label>
      {entry.kind === 'text' ? <EditContentField content={content} onContent={onContent} /> : null}
      <label className="os-field">
        <span>标签（逗号分隔）</span>
        <input
          className="os-input"
          data-testid="personal-edit-tags"
          value={tags}
          onChange={(event) => onTags(event.target.value)}
        />
      </label>
      <label className="os-field">
        <span>分类</span>
        <input
          className="os-input"
          data-testid="personal-edit-category"
          value={category}
          maxLength={60}
          onChange={(event) => onCategory(event.target.value)}
        />
      </label>
    </>
  )
}

export function PersonalAssetEditForm({
  entry,
  busy,
  onSave,
  onCancel,
}: {
  entry: PersonalAssetEntryView
  busy: boolean
  onSave: (draft: PersonalAssetsDraft) => Promise<boolean>
  onCancel: () => void
}) {
  const [title, setTitle] = useState(entry.title)
  const [content, setContent] = useState(entry.content ?? '')
  const [tags, setTags] = useState(entry.tags.join(', '))
  const [category, setCategory] = useState(entry.category ?? '')

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const saved = await onSave({
      title,
      ...(entry.kind === 'text' ? { content } : {}),
      tags: parseTagInput(tags),
      category: category.trim().length > 0 ? category.trim() : null,
    })
    if (saved) onCancel()
  }

  return (
    <form
      className={styles.editForm}
      data-testid="personal-edit-form"
      onSubmit={(event) => void submit(event)}
    >
      <EditMetaFields
        entry={entry}
        title={title}
        content={content}
        tags={tags}
        category={category}
        onTitle={setTitle}
        onContent={setContent}
        onTags={setTags}
        onCategory={setCategory}
      />
      <div className={styles.formActions}>
        <button className="os-button" type="submit" data-testid="personal-edit-save" disabled={busy}>
          {busy ? '保存中…' : '保存修改'}
        </button>
        <button
          className="os-button os-button--ghost"
          type="button"
          data-testid="personal-edit-cancel"
          onClick={onCancel}
        >
          取消
        </button>
      </div>
    </form>
  )
}
