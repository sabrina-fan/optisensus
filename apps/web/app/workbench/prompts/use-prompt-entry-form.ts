'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { PromptEntryInput, PromptEntryView } from '../../../lib/prompt-library-client.ts'
import { parseTagInput, promptCategoryDraftOnCatalogRefresh } from './prompt-panel-utils.ts'
import type { PromptController } from './use-prompt-controller.ts'

function initialCategory(controller: PromptController, editing: PromptEntryView | undefined): string {
  if (editing) return editing.categoryCode
  const list = controller.categories.categories
  return list.find((category) => category.enabled)?.code ?? list[0]?.code ?? ''
}

export function usePromptEntryForm(controller: PromptController) {
  const { editing } = controller
  const [title, setTitle] = useState('')
  const [promptText, setPromptText] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [categoryCode, setCategoryCode] = useState('')
  useEffect(() => {
    setTitle(editing?.title ?? '')
    setPromptText(editing?.promptText ?? '')
    setTagsText(editing?.tags.join(', ') ?? '')
  }, [editing])
  const editingRef = useRef(editing)
  editingRef.current = editing
  useEffect(() => {
    if (!editing) return
    setCategoryCode(editing.categoryCode)
  }, [editing])
  useEffect(() => {
    const currentEditing = editingRef.current
    setCategoryCode((current) =>
      promptCategoryDraftOnCatalogRefresh(
        currentEditing !== undefined,
        current,
        initialCategory(controller, undefined),
      ),
    )
  }, [controller.categories.categories])
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const input: PromptEntryInput = {
      categoryCode,
      title: title.trim(),
      promptText,
      tags: parseTagInput(tagsText),
    }
    const saved = editing
      ? await controller.updatePrompt(editing, { expectedVersion: editing.version, ...input })
      : await controller.createPrompt(input)
    if (saved && !editing) {
      setTitle('')
      setPromptText('')
      setTagsText('')
    }
  }
  return {
    editing,
    title,
    setTitle,
    promptText,
    setPromptText,
    tagsText,
    setTagsText,
    categoryCode,
    setCategoryCode,
    submit,
    categories: controller.categories.categories,
  }
}

export type PromptEntryFormState = ReturnType<typeof usePromptEntryForm>
