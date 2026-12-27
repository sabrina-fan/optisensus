'use client'

import { useCallback, useEffect, useState } from 'react'
import type {
  PromptCategoryView,
  PromptEntryInput,
  PromptEntryUpdateInput,
  PromptEntryView,
} from '../../../lib/prompt-library-client.ts'
import { usePromptCategories } from './use-prompt-categories.ts'
import { usePromptEntries } from './use-prompt-entries.ts'
import { usePromptFilters } from './use-prompt-filters.ts'
import { usePromptReferences } from './use-prompt-references.ts'
import { promptPageWindow, type PromptNotice, type PromptNoticeHandler } from './prompt-panel-utils.ts'

function usePromptSelection(entries: ReturnType<typeof usePromptEntries>) {
  const [selectedPromptId, setSelectedPromptId] = useState<string | undefined>()
  const [heldPrompt, setHeldPrompt] = useState<PromptEntryView | undefined>()
  const [editing, setEditing] = useState<PromptEntryView | undefined>()
  const visible = entries.result.items.find((item) => item.id === selectedPromptId)
  const selectedPrompt = visible ?? (heldPrompt?.id === selectedPromptId ? heldPrompt : undefined)
  useEffect(() => {
    if (visible) setHeldPrompt(visible)
  }, [visible])
  const selectPrompt = (entry: PromptEntryView) => {
    setSelectedPromptId(entry.id)
    setHeldPrompt(entry)
  }
  const clearSelectedPrompt = () => {
    setSelectedPromptId(undefined)
    setHeldPrompt(undefined)
  }
  return {
    editing,
    setEditing,
    selectedPrompt,
    selectedPromptId,
    selectPrompt,
    clearSelectedPrompt,
  }
}

type PromptSelection = ReturnType<typeof usePromptSelection>

function createPromptActions(
  entries: ReturnType<typeof usePromptEntries>,
  categories: ReturnType<typeof usePromptCategories>,
  references: ReturnType<typeof usePromptReferences>,
  selection: PromptSelection,
) {
  async function createPrompt(input: PromptEntryInput): Promise<PromptEntryView | undefined> {
    const created = await entries.create(input)
    if (created) selection.selectPrompt(created)
    return created
  }
  async function updatePrompt(
    target: PromptEntryView,
    input: PromptEntryUpdateInput,
  ): Promise<PromptEntryView | undefined> {
    const updated = await entries.update(target.id, input)
    if (updated) {
      selection.setEditing(undefined)
      selection.selectPrompt(updated)
    }
    return updated
  }
  async function removePrompt(entry: PromptEntryView): Promise<void> {
    const removed = await entries.remove(entry)
    if (!removed) return
    if (selection.editing?.id === entry.id) selection.setEditing(undefined)
    if (selection.selectedPromptId === entry.id) selection.clearSelectedPrompt()
  }
  async function createCategory(
    code: string,
    name: string,
    system: boolean,
  ): Promise<PromptCategoryView | undefined> {
    const created = await categories.create(code, name, system)
    if (created) await entries.reload()
    return created
  }
  async function toggleCategory(category: PromptCategoryView): Promise<void> {
    await categories.toggle(category)
    await entries.reload()
  }
  async function createReference(parameters: Record<string, unknown>): Promise<void> {
    if (!selection.selectedPrompt) return
    await references.create(selection.selectedPrompt.id, parameters)
  }
  return {
    createCategory,
    createPrompt,
    updatePrompt,
    removePrompt,
    toggleCategory,
    createReference,
  }
}

export function usePromptController(workspaceId: string, canWrite: boolean, canManage: boolean) {
  const [notice, setNotice] = useState<PromptNotice | undefined>()
  const notify = useCallback<PromptNoticeHandler>((tone, text) => setNotice({ tone, text }), [])
  const categories = usePromptCategories(workspaceId, notify)
  const filterApi = usePromptFilters()
  const { page, setPage } = filterApi
  const entries = usePromptEntries(workspaceId, filterApi.filters, page, notify)
  const references = usePromptReferences(workspaceId, notify)
  useEffect(() => {
    if (entries.loading) return
    const pageWindow = promptPageWindow(page, entries.result.total, entries.result.pageSize)
    if (pageWindow.page !== page) setPage(pageWindow.page)
  }, [entries.loading, entries.result.pageSize, entries.result.total, page, setPage])
  const selection = usePromptSelection(entries)
  const actions = createPromptActions(entries, categories, references, selection)
  return {
    workspaceId,
    canManage,
    canWrite,
    notice,
    categories,
    entries,
    references,
    filterApi,
    ...selection,
    ...actions,
  }
}

export type PromptController = ReturnType<typeof usePromptController>
