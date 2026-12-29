'use client'

import styles from './Library.module.css'
import { useRef, type FormEvent } from 'react'
import { parseTagInput } from '../../../lib/personal-assets-model.ts'
import type { PersonalAssetsDraft } from '../../../lib/personal-assets-state.ts'

function CreateMetaFields() {
  return (
    <div className={styles.createRow}>
      <label className="os-field">
        <span>文字标题</span>
        <input
          className="os-input"
          data-testid="personal-create-title"
          name="title"
          maxLength={200}
          placeholder="如：湖畔提示词"
        />
      </label>
      <label className="os-field">
        <span>标签（逗号分隔）</span>
        <input className="os-input" data-testid="personal-create-tags" name="tags" placeholder="公园, 湖边" />
      </label>
      <label className="os-field">
        <span>分类</span>
        <input
          className="os-input"
          data-testid="personal-create-category"
          name="category"
          maxLength={60}
          placeholder="提示词"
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

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    function text(name: string) {
      const value = fields.get(name)
      return typeof value === 'string' ? value : ''
    }
    const saved = await onCreate({
      title: text('title').trim(),
      content: text('content'),
      tags: parseTagInput(text('tags')),
      category: text('category').trim() || null,
    })
    if (!saved) return
    form.reset()
    if (disclosure.current?.open) {
      disclosure.current.open = false
      disclosure.current.querySelector('summary')?.focus()
    }
  }

  return (
    <details ref={disclosure}>
      <summary data-testid="personal-create-toggle">新建文字</summary>
      <form
        className={styles.createForm}
        data-testid="personal-create-form"
        onSubmit={(event) => void submit(event)}
      >
        <CreateMetaFields />
        <label className="os-field">
          <span>内容</span>
          <textarea
            className={`os-input ${styles.textarea}`}
            data-testid="personal-create-content"
            name="content"
            rows={1}
            placeholder="输入文字素材内容"
          />
        </label>
        <div className={styles.formActions}>
          <button className="os-button" type="submit" data-testid="personal-create-submit" disabled={busy}>
            {busy ? '保存中…' : '保存文字素材'}
          </button>
        </div>
      </form>
    </details>
  )
}
