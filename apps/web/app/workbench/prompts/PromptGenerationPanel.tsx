'use client'

import { useState, type FormEvent } from 'react'
import type { PromptController } from './use-prompt-controller.ts'
import styles from './PromptPanel.module.css'

const aspectOptions = ['16:9', '1:1', '9:16', '4:3'] as const

function formText(form: FormData, name: string, fallback: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value : fallback
}

function paramsOf(model: string, aspectRatio: string, countText: string, seedText: string) {
  const count = Number(countText)
  const seed = seedText.trim().length > 0 ? Number(seedText) : undefined
  const invalid =
    model.trim().length === 0 ||
    !Number.isInteger(count) ||
    count < 1 ||
    (seed !== undefined && !Number.isFinite(seed))
  if (invalid) return undefined
  return {
    model: model.trim(),
    aspectRatio,
    count,
    ...(seed === undefined ? {} : { seed }),
  }
}

function GenerationFields({ disabled }: { disabled: boolean }) {
  return (
    <div className={styles.formGrid}>
      <label className={styles.field}>
        <span>模型</span>
        <input
          className={styles.input}
          data-testid="prompt-gen-model"
          defaultValue="synthetic-image-v1"
          name="prompt-gen-model"
          disabled={disabled}
        />
      </label>
      <label className={styles.field}>
        <span>画幅</span>
        <select
          className={styles.input}
          data-testid="prompt-gen-aspect"
          defaultValue="16:9"
          name="prompt-gen-aspect"
          disabled={disabled}
        >
          {aspectOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>数量</span>
        <input
          className={styles.input}
          data-testid="prompt-gen-count"
          defaultValue="1"
          name="prompt-gen-count"
          inputMode="numeric"
          disabled={disabled}
        />
      </label>
      <label className={styles.field}>
        <span>种子（可选）</span>
        <input
          className={styles.input}
          data-testid="prompt-gen-seed"
          name="prompt-gen-seed"
          inputMode="numeric"
          disabled={disabled}
        />
      </label>
    </div>
  )
}

export function PromptGenerationPanel({ controller }: { controller: PromptController }) {
  const [error, setError] = useState('')
  const disabled = !controller.canWrite || controller.references.busy
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!controller.selectedPrompt) {
      setError('请先在提示词列表中选择“用于生成”的条目')
      return
    }
    const form = new FormData(event.currentTarget)
    const model = formText(form, 'prompt-gen-model', '')
    const aspectRatio = formText(form, 'prompt-gen-aspect', '16:9')
    const countText = formText(form, 'prompt-gen-count', '1')
    const seedText = formText(form, 'prompt-gen-seed', '')
    const parameters = paramsOf(model, aspectRatio, countText, seedText)
    if (!parameters) {
      setError('请填写模型名称、正整数数量与有效的数字种子')
      return
    }
    setError('')
    await controller.createReference(parameters)
  }
  return (
    <form
      className={styles.block}
      data-testid="prompt-generation-panel"
      onSubmit={(event) => void submit(event)}
    >
      <div className={styles.blockHead}>
        <h3>生成快照</h3>
        <span className={styles.countBadge} data-testid="prompt-gen-target">
          {controller.selectedPrompt
            ? `${controller.selectedPrompt.title}（v${controller.selectedPrompt.version}）`
            : '尚未选择提示词'}
        </span>
      </div>
      <p className={styles.hint}>保存选中的正文与参数，不会调用模型。</p>
      <GenerationFields disabled={disabled} />
      {error ? (
        <p className={styles.error} data-testid="prompt-gen-error" role="alert">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        className={styles.primaryButton}
        data-testid="prompt-gen-create"
        disabled={disabled || !controller.selectedPrompt}
      >
        保存生成引用快照
      </button>
    </form>
  )
}
