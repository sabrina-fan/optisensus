'use client'

import { useRef, useEffect } from 'react'
import { usePromptEntryForm, type PromptEntryFormState } from './use-prompt-entry-form.ts'
import type { PromptController } from './use-prompt-controller.ts'
import styles from './PromptPanel.module.css'

function EntryFormBasics({ form, disabled }: { form: PromptEntryFormState; disabled: boolean }) {
  const title = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (form.editing) title.current?.focus()
  }, [form.editing])
  return (
    <div className={styles.formGrid}>
      <label className={styles.field}>
        <span>标题</span>
        <input
          className={styles.input}
          ref={title}
          data-testid="prompt-form-title"
          value={form.title}
          onChange={(event) => form.setTitle(event.target.value)}
          disabled={disabled}
          required
        />
      </label>
      <label className={styles.field}>
        <span>分类</span>
        <select
          className={styles.input}
          data-testid="prompt-form-category"
          value={form.categoryCode}
          onChange={(event) => form.setCategoryCode(event.target.value)}
          disabled={disabled}
          required
        >
          {form.categories.map((category) => (
            <option key={category.id} value={category.code}>
              {category.name}（{category.code}）
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function EntryFormContent({ form, disabled }: { form: PromptEntryFormState; disabled: boolean }) {
  return (
    <>
      <label className={styles.field}>
        <span>提示词正文</span>
        <textarea
          className={styles.textarea}
          data-testid="prompt-form-text"
          value={form.promptText}
          onChange={(event) => form.setPromptText(event.target.value)}
          disabled={disabled}
          rows={4}
          required
        />
      </label>
      <label className={styles.field}>
        <span>标签（用逗号分隔）</span>
        <input
          className={styles.input}
          data-testid="prompt-form-tags"
          value={form.tagsText}
          onChange={(event) => form.setTagsText(event.target.value)}
          disabled={disabled}
        />
      </label>
    </>
  )
}

export function PromptEntryForm({ controller }: { controller: PromptController }) {
  const form = usePromptEntryForm(controller)
  const disabled = controller.entries.busy || !controller.canWrite
  return (
    <form
      className={styles.block}
      id="prompt-editor"
      tabIndex={-1}
      data-testid="prompt-entry-form"
      onSubmit={(event) => void form.submit(event)}
    >
      <div className={styles.blockHead}>
        <h3 data-testid="prompt-form-mode">
          {form.editing ? `编辑提示词（v${form.editing.version}）` : '新建提示词'}
        </h3>
        {form.editing ? (
          <button
            type="button"
            className={styles.smallButton}
            data-testid="prompt-form-cancel"
            onClick={() => controller.setEditing(undefined)}
          >
            取消编辑
          </button>
        ) : null}
      </div>
      {controller.canWrite && form.categories.length === 0 && (
        <p className={styles.hint}>请先新建分类，再保存提示词。</p>
      )}
      <EntryFormBasics form={form} disabled={disabled} />
      <EntryFormContent form={form} disabled={disabled} />
      <button
        type="submit"
        className={styles.primaryButton}
        data-testid="prompt-form-submit"
        disabled={disabled || form.categories.length === 0}
      >
        {form.editing ? '保存修改' : '创建提示词'}
      </button>
    </form>
  )
}
