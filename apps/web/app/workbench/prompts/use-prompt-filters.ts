'use client'

import { useCallback, useState } from 'react'
import type { PromptFilters } from './use-prompt-entries.ts'

const emptyFilters: PromptFilters = { keyword: '', category: undefined, tags: [] }

export function usePromptFilters() {
  const [filters, setFilters] = useState<PromptFilters>(emptyFilters)
  const [keywordDraft, setKeywordDraft] = useState('')
  const [page, setPageState] = useState(1)
  const setPage = useCallback((next: number) => {
    setPageState((current) => {
      const resolved = Number.isSafeInteger(next) && next >= 1 ? next : 1
      return resolved === current ? current : resolved
    })
  }, [])
  const resetPage = () => setPage(1)
  const setKeyword = (keyword: string) => {
    setKeywordDraft(keyword)
    setFilters((previous) => ({ ...previous, keyword }))
    resetPage()
  }
  const setCategory = (category: string | undefined) => {
    setFilters((previous) => ({ ...previous, category }))
    resetPage()
  }
  const toggleTag = (tag: string) => {
    setFilters((previous) => ({
      ...previous,
      tags: previous.tags.includes(tag)
        ? previous.tags.filter((item) => item !== tag)
        : [...previous.tags, tag],
    }))
    resetPage()
  }
  const clear = () => {
    setKeywordDraft('')
    setFilters(emptyFilters)
    resetPage()
  }
  return { filters, keywordDraft, setKeywordDraft, setKeyword, setCategory, toggleTag, clear, page, setPage }
}
