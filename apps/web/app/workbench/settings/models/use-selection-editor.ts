'use client'

import { useEffect, useState, type FormEvent } from 'react'
import type { ModelCapability, ModelWorkbenchSelection } from '../../../../lib/model-settings-model.ts'
import {
  createSelectionDraft,
  draftForProfile,
  draftWithValues,
  reconcileSelectionDraft,
  resolveDraftValues,
  resolveEditorState,
  type SelectionChoice,
} from './model-selection-state.ts'
import { useMountedRef } from './use-model-request.ts'

export function useSelectionEditor({
  purposes,
  capabilities,
  selections,
  onSave,
}: {
  purposes: readonly string[]
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
  onSave: (choice: SelectionChoice) => Promise<boolean>
}) {
  const mounted = useMountedRef()
  const [draft, setDraft] = useState(() => createSelectionDraft(purposes, capabilities, selections))
  const resolved = resolveEditorState(purposes, capabilities, selections, draft.purpose, draft.profileKey)
  const values = resolveDraftValues(draft, resolved)

  useEffect(() => {
    setDraft((current) => reconcileSelectionDraft(current, purposes, capabilities, selections))
  }, [capabilities, selections, purposes, draft.dirty])

  function handlePurposeChange(nextPurpose: string): void {
    setDraft(createSelectionDraft(purposes, capabilities, selections, true, nextPurpose))
  }

  function handleProfileChange(nextKey: string): void {
    setDraft((current) => draftForProfile(current, nextKey, resolved))
  }

  function setValues(
    updater: (previous: Record<string, string | boolean>) => Record<string, string | boolean>,
  ): void {
    setDraft((current) => draftWithValues(current, resolved, updater))
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    void onSave({
      purpose: resolved.effectivePurpose,
      selectedCap: resolved.selectedCap,
      values,
    }).then((saved) => {
      if (!saved || !mounted.current) return
      setDraft((current) => (current.dirty ? { ...current, dirty: false } : current))
    })
  }

  return { resolved, values, setValues, handlePurposeChange, handleProfileChange, submit }
}
