'use client'

import type { FormEvent } from 'react'
import type { PromptController } from './use-prompt-controller.ts'
import styles from './PromptPanel.module.css'

function TagFilterRow({ controller }: { controller: PromptController }) {
  const { tags } = controller.entries.result
  if (tags.length === 0) return null
  const selected = controller.filterApi.filters.tags
  return (
    <div className={styles.tagRow} data-testid="prompt-tag-facet">
      {tags.map((tag) => {
        const active = selected.includes(tag)
        return (
          <button
            key={tag}
            type="button"
            className={active ? styles.tagActive : styles.tagButton}
            data-testid="prompt-tag-option"
            data-tag={tag}
            aria-pressed={active}
            onClick={() => controller.filterApi.toggleTag(tag)}
          >
            #{tag}
          </button>
        )
      })}
    </div>
  )
}

export function PromptSearchBar({ controller }: { controller: PromptController }) {
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    controller.filterApi.setKeyword(controller.filterApi.keywordDraft.trim())
  }
  return (
    <div className={styles.block} data-testid="prompt-search-bar">
      <form className={styles.inlineForm} data-testid="prompt-search-form" onSubmit={submit}>
        <input
          className={styles.input}
          aria-label="搜索标题或正文"
          data-testid="prompt-search-keyword"
          placeholder="搜索标题或正文"
          value={controller.filterApi.keywordDraft}
          onChange={(event) => controller.filterApi.setKeywordDraft(event.target.value)}
        />
        <button type="submit" className={styles.primaryButton} data-testid="prompt-search-submit">
          搜索
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="prompt-search-clear"
          onClick={() => controller.filterApi.clear()}
        >
          清空筛选
        </button>
      </form>
      <TagFilterRow controller={controller} />
    </div>
  )
}
