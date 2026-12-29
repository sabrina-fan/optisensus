'use client'

import { useRef, useState, type FormEvent } from 'react'
import { parseTagInput } from '../../../lib/personal-assets-model.ts'
import type { PersonalAssetsDraft } from '../../../lib/personal-assets-state.ts'

function CreateMetaFields({
  title,
  tags,
  category,
  onTitle,
  onTags,
  onCategory,
}: {
  title: string
  tags: string
  category: string
  onTitle: (value: string) => void
  onTags: (value: string) => void
  onCategory: (value: string) => void
}) {
  return (
    <div className="personal-create-row">
      <label className="os-field">
        <span>文字标题</span>
        <input
          className="os-input"
          data-testid="personal-create-title"
          value={title}
          maxLength={200}
          placeholder="如：湖畔提示词"
          onChange={(event) => onTitle(event.target.value)}
        />
      </label>
      <label className="os-field">
        <span>标签（逗号分隔）</span>
        <input
          className="os-input"
          data-testid="personal-create-tags"
          value={tags}
          placeholder="公园, 湖边"
          onChange={(event) => onTags(event.target.value)}
        />
      </label>
      <label className="os-field">
        <span>分类</span>
        <input
          className="os-input"
          data-testid="personal-create-category"
          value={category}
          maxLength={60}
          placeholder="提示词"
          onChange={(event) => onCategory(event.target.value)}
        />
      </label>
    </div>
  )
}

export function PersonalAssetsCreateForm({
  busy,
  onCreate,
}: {
  busy: boolean
  onCreate: (draft: PersonalAssetsDraft) => Promise<boolean>
}) {
  const disclosure = useRef<HTMLDetailsElement>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const [category, setCategory] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const saved = await onCreate({
      title: title.trim(),
      content,
      tags: parseTagInput(tags),
      category: category.trim().length > 0 ? category.trim() : null,
    })
    if (!saved) return
    setTitle('')
    setContent('')
    setTags('')
    setCategory('')
    if (disclosure.current?.open) {
      disclosure.current.open = false
      disclosure.current.querySelector('summary')?.focus()
    }
  }

  return (
    <details ref={disclosure}>
      <summary data-testid="personal-create-toggle">新建文字</summary>
      <form
        className="personal-create-form"
        data-testid="personal-create-form"
        onSubmit={(event) => void submit(event)}
      >
        <CreateMetaFields
          title={title}
          tags={tags}
          category={category}
          onTitle={setTitle}
          onTags={setTags}
          onCategory={setCategory}
        />
        <label className="os-field">
          <span>内容</span>
          <textarea
            className="os-input personal-textarea"
            data-testid="personal-create-content"
            value={content}
            rows={1}
            placeholder="输入文字素材内容"
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
        <div className="personal-form-actions">
          <button className="os-button" type="submit" data-testid="personal-create-submit" disabled={busy}>
            {busy ? '保存中…' : '保存文字素材'}
          </button>
        </div>
      </form>
    </details>
  )
}
