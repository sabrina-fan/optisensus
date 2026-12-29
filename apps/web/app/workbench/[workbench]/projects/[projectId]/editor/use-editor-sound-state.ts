'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSoundState, soundErrorText } from '../../../../../../lib/sound-client.ts'
import {
  createExternalDraft,
  draftFromPlan,
  removeExternalDraft,
  toggleMutedShot,
  updateExternalDraft,
} from '../../../../../../lib/sound-model.ts'
import type {
  SoundAudioOption,
  SoundDraft,
  SoundExternalDraft,
} from '../../../../../../lib/sound-draft-types.ts'
import type {
  SoundComparison,
  SoundExportRecord,
  SoundProfile,
  SoundState,
} from '../../../../../../lib/sound-types.ts'

export function errorTextOf(cause: unknown, fallback: string): string {
  return soundErrorText(cause, fallback)
}

export function useSoundDocuments(base: string, editorRevision: number) {
  const [sound, setSound] = useState<SoundState | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const resetSequence = useRef(0)
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    fetchSoundState(base)
      .then((loaded) => {
        if (cancelled) return
        setSound(loaded)
        resetSequence.current += 1
        setResetKey(resetSequence.current)
      })
      .catch((cause: unknown) => {
        if (!cancelled) setLoadError(errorTextOf(cause, '动作音效与配乐加载失败'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [base, editorRevision])
  return {
    sound,
    setSound,
    loading,
    loadError,
    resetKey,
    bumpReset: () => setResetKey((value) => value + 1),
  }
}

export function useSoundActivity() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  return { busy, setBusy, error, setError, notice, setNotice }
}

export function defaultCompareIds(exports: readonly SoundExportRecord[]): { left: string; right: string } {
  if (exports.length === 0) return { left: '', right: '' }
  const last = exports[exports.length - 1]!.id
  if (exports.length === 1) return { left: last, right: last }
  return { left: exports[exports.length - 2]!.id, right: last }
}

function latestExportId(exports: readonly SoundExportRecord[]): string {
  return exports.length === 0 ? '' : exports[exports.length - 1]!.id
}

export function mergeVerification(
  state: SoundState,
  exportId: string,
  verification: SoundExportRecord['result']['verification'],
): SoundState {
  const patch = (record: SoundExportRecord) =>
    record.id === exportId ? { ...record, result: { ...record.result, verification } } : record
  return {
    ...state,
    exports: state.exports.map(patch),
    active: state.active ? { ...state.active, exports: state.active.exports.map(patch) } : state.active,
  }
}

export function withExport(state: SoundState, exported: SoundExportRecord): SoundState {
  const active =
    state.active && state.active.revision === exported.revision
      ? { ...state.active, exports: [...state.active.exports, exported] }
      : state.active
  return { ...state, exports: [...state.exports, exported], active }
}

function useSoundRestore(draft: SoundDraft, reset: (next: SoundDraft) => void) {
  const [undo, setUndo] = useState<{ before: SoundDraft; after: SoundDraft } | null>(null)
  const canUndo = undo !== null && undo.after === draft
  function restore() {
    if (canUndo) {
      reset(undo.before)
      setUndo(null)
      return
    }
    const after: SoundDraft = {
      ...draftFromPlan(null),
      externalSounds: draft.externalSounds.filter((item) => item.actionId === 'music'),
    }
    setUndo({ before: draft, after })
    reset(after)
  }
  return { restore, canUndo }
}

export function useSoundDraft() {
  const [draft, setDraft] = useState<SoundDraft>(() => draftFromPlan(null))
  const externalSequence = useRef(1)
  const reset = useCallback((next: SoundDraft) => setDraft(next), [])
  const setProfile = useCallback((profile: SoundProfile) => {
    setDraft((current) => ({ ...current, profile }))
  }, [])
  const toggleShot = useCallback((index: number) => {
    setDraft((current) => ({ ...current, mutedShots: toggleMutedShot(current.mutedShots, index) }))
  }, [])
  const addExternal = useCallback(
    (
      asset: SoundAudioOption,
      input: { actionId: string; source: string; license: string; author: string },
    ) => {
      const key = `external-${externalSequence.current}`
      externalSequence.current += 1
      const entry = createExternalDraft(key, input.actionId, asset, input)
      setDraft((current) => ({ ...current, externalSounds: [...current.externalSounds, entry] }))
    },
    [],
  )
  const updateExternal = useCallback(
    (key: string, patch: Partial<Pick<SoundExternalDraft, 'source' | 'license' | 'author'>>) => {
      setDraft((current) => ({
        ...current,
        externalSounds: updateExternalDraft(current.externalSounds, key, patch),
      }))
    },
    [],
  )
  const removeExternal = useCallback((key: string) => {
    setDraft((current) => ({
      ...current,
      externalSounds: removeExternalDraft(current.externalSounds, key),
    }))
  }, [])
  const restoration = useSoundRestore(draft, reset)
  return { draft, reset, setProfile, toggleShot, addExternal, updateExternal, removeExternal, restoration }
}

export function useSoundSelection() {
  const [selectedExportId, setSelectedExportId] = useState('')
  const [leftExportId, setLeftExportId] = useState('')
  const [rightExportId, setRightExportId] = useState('')
  const compareTouched = useRef(false)
  const [comparison, setComparison] = useState<SoundComparison | null>(null)
  const reset = useCallback((exports: readonly SoundExportRecord[]) => {
    const defaults = defaultCompareIds(exports)
    setSelectedExportId(latestExportId(exports))
    setLeftExportId(defaults.left)
    setRightExportId(defaults.right)
    compareTouched.current = false
    setComparison(null)
  }, [])
  const selectCompareLeft = useCallback((id: string) => {
    compareTouched.current = true
    setLeftExportId(id)
    setComparison(null)
  }, [])
  const selectCompareRight = useCallback((id: string) => {
    compareTouched.current = true
    setRightExportId(id)
    setComparison(null)
  }, [])
  return {
    selectedExportId,
    setSelectedExportId,
    leftExportId,
    setLeftExportId,
    rightExportId,
    setRightExportId,
    compareTouched,
    comparison,
    setComparison,
    selectCompareLeft,
    selectCompareRight,
    reset,
  }
}

export type DocumentsApi = ReturnType<typeof useSoundDocuments>
export type ActivityApi = ReturnType<typeof useSoundActivity>
export type SelectionApi = ReturnType<typeof useSoundSelection>
