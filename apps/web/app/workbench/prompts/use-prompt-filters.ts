'use client'

import { useState } from 'react'
import type { PromptFilters } from './use-prompt-entries.ts'

const emptyFilters: PromptFilters = { keyword: '', category: undefined, tags: [] }

export function usePromptFilters() {
  const [filters, setFilters] = useState<PromptFilters>(emptyFilters)
  const [keywordDraft, setKeywordDraft] = useState('')
  const setKeyword = (keyword: string) => {
    setKeywordDraft(keyword)
    setFilters((previous) => ({ ...previous, keyword }))
  }
  const setCategory = (category: string | undefined) => {
    setFilters((previous) => ({ ...previous, category }))
  }
  const toggleTag = (tag: string) => {
    setFilters((previous) => ({
      ...previous,
      tags: previous.tags.includes(tag)
        ? previous.tags.filter((item) => item !== tag)
        : [...previous.tags, tag],
    }))
  }
  const clear = () => {
    setKeywordDraft('')
    setFilters(emptyFilters)
  }
  return { filters, keywordDraft, setKeywordDraft, setKeyword, setCategory, toggleTag, clear }
}
