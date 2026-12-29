'use client'

import { useState, type FormEvent } from 'react'
import type { PromptCategoryView } from '../../../lib/prompt-library-client.ts'
import type { PromptController } from './use-prompt-controller.ts'
import styles from './PromptPanel.module.css'

function CategoryCreateForm({ controller }: { controller: PromptController }) {
  if (!controller.canWrite) {
    return (
      <p className={styles.readonlyNote} data-testid="prompt-readonly-note">
        当前角色为只读：可检索分类与提示词、查看生成引用快照，不能创建或修改内容。
      </p>
    )
  }
  return <CategoryFields controller={controller} />
}
function SystemCategory({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />{' '}
      系统分类
    </label>
  )
}

function CategoryFields({ controller }: { controller: PromptController }) {
  const [system, setSystem] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const created = await controller.createCategory(code.trim(), name.trim(), system)
    if (created) {
      setSystem(false)
      setCode('')
      setName('')
    }
  }
  const busy = controller.categories.busy
  return (
    <form
      className={styles.inlineForm}
      data-testid="prompt-category-form"
      onSubmit={(event) => void submit(event)}
    >
      <input
        className={styles.input}
        aria-label="分类编码"
        data-testid="prompt-category-code"
        placeholder="分类编码，如 scene"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        disabled={busy}
        required
      />
      <input
        className={styles.input}
        aria-label="分类名称"
        data-testid="prompt-category-name"
        placeholder="分类名称"
        value={name}
        onChange={(event) => setName(event.target.value)}
        disabled={busy}
        required
      />
      {controller.canManage && <SystemCategory checked={system} disabled={busy} onChange={setSystem} />}
      <button
        type="submit"
        className={styles.primaryButton}
        data-testid="prompt-category-create"
        disabled={busy}
      >
        新建分类
      </button>
    </form>
  )
}

function CategoryItem({
  category,
  controller,
}: {
  category: PromptCategoryView
  controller: PromptController
}) {
  const active = controller.filterApi.filters.category === category.code
  return (
    <li
      className={styles.categoryRow}
      data-testid="prompt-category-item"
      data-code={category.code}
      data-enabled={String(category.enabled)}
    >
      <button
        type="button"
        className={active ? styles.categoryActive : styles.button}
        data-testid="prompt-category-filter"
        data-code={category.code}
        aria-pressed={active}
        onClick={() => controller.filterApi.setCategory(active ? undefined : category.code)}
      >
        {category.sourceKind === 'system' && '系统 · '}
        {category.name}
        <small>{category.code}</small>
      </button>
      <span className={styles.statusTag} data-testid="prompt-category-status">
        {category.enabled ? '启用' : '停用'}
      </span>
      {controller.canWrite && (controller.canManage || category.sourceKind !== 'system') ? (
        <button
          type="button"
          className={styles.smallButton}
          data-testid="prompt-category-toggle"
          data-code={category.code}
          disabled={controller.categories.busy}
          onClick={() => void controller.toggleCategory(category)}
        >
          {category.enabled ? '停用' : '启用'}
        </button>
      ) : null}
    </li>
  )
}

export function PromptCategoryBar({ controller }: { controller: PromptController }) {
  const allActive = controller.filterApi.filters.category === undefined
  return (
    <div className={styles.block} id="prompt-categories" tabIndex={-1} data-testid="prompt-category-bar">
      <div className={styles.blockHead}>
        <h3>提示词分类</h3>
        <span className={styles.countBadge}>{controller.categories.categories.length} 个分类</span>
      </div>
      <CategoryCreateForm controller={controller} />
      <ul className={styles.categoryList} data-testid="prompt-category-list">
        <li>
          <button
            type="button"
            className={allActive ? styles.categoryActive : styles.button}
            data-testid="prompt-category-all"
            aria-pressed={allActive}
            onClick={() => controller.filterApi.setCategory(undefined)}
          >
            全部分类
          </button>
        </li>
        {controller.categories.categories.map((category) => (
          <CategoryItem key={category.id} category={category} controller={controller} />
        ))}
      </ul>
    </div>
  )
}
