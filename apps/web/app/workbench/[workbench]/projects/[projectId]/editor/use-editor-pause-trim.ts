'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createEditorPauseTrimAnalysis,
  fetchEditorPauseTrimAnalysis,
} from '../../../../../../lib/editor-client.ts'
import { pauseTrimDraftFromSnapshot, pauseTrimRequestOf } from '../../../../../../lib/editor-model.ts'
import type {
  EditorPauseTrimAnalysisView,
  EditorPauseTrimDraft,
  EditorSnapshot,
} from '../../../../../../lib/editor-types.ts'

function errorMessageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

function toggleableCut(analysis: EditorPauseTrimAnalysisView | null, id: string): boolean {
  const cut = analysis?.cutPoints.find((entry) => entry.id === id)
  return cut?.status === 'pending' && cut.reasons.length === 0
}

function usePauseState(snapshot: EditorSnapshot | null) {
  const [draft, setDraft] = useState<EditorPauseTrimDraft>(() => pauseTrimDraftFromSnapshot(snapshot))
  const [analysis, setAnalysis] = useState<EditorPauseTrimAnalysisView | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sequence = useRef(0)
  return { draft, analysis, loading, error, sequence, setDraft, setAnalysis, setLoading, setError }
}

type PauseState = ReturnType<typeof usePauseState>

function usePauseAnalysisSync(
  base: string,
  snapshot: EditorSnapshot | null,
  epoch: number,
  state: PauseState,
): void {
  const { setDraft, setAnalysis, setLoading, setError, sequence } = state
  useEffect(() => {
    const request = ++sequence.current
    const next = pauseTrimDraftFromSnapshot(snapshot)
    setDraft(next)
    setError(null)
    if (!next.enabled || next.analysisId === undefined) {
      setAnalysis(null)
      setLoading(false)
      return
    }
    setLoading(true)
    fetchEditorPauseTrimAnalysis(base, next.analysisId)
      .then((loaded) => {
        if (sequence.current !== request) return
        setAnalysis(loaded)
        setLoading(false)
      })
      .catch((cause: unknown) => {
        if (sequence.current !== request) return
        setAnalysis(null)
        setError(errorMessageOf(cause, '停顿分析加载失败，请重新开启停顿剪辑。'))
        setLoading(false)
      })
  }, [base, snapshot, epoch, setDraft, setAnalysis, setLoading, setError, sequence])
}

function usePauseToggle(base: string, state: PauseState) {
  const { setDraft, setAnalysis, setLoading, setError, sequence } = state
  return useCallback(
    async (enabled: boolean, redoOf?: string): Promise<void> => {
      if (!enabled) {
        sequence.current += 1
        setAnalysis(null)
        setLoading(false)
        setError(null)
        setDraft({ enabled: false, confirmedCutPointIds: [], touched: true })
        return
      }
      const request = ++sequence.current
      setError(null)
      setLoading(true)
      if (!redoOf) {
        setAnalysis(null)
        setDraft({ enabled: true, confirmedCutPointIds: [], touched: true })
      }
      try {
        const created = await createEditorPauseTrimAnalysis(base, redoOf)
        if (sequence.current !== request) return
        setAnalysis(created)
        setDraft((current) =>
          current.enabled
            ? { ...current, analysisId: created.analysisId, confirmedCutPointIds: [], touched: true }
            : current,
        )
        setLoading(false)
      } catch (cause) {
        if (sequence.current !== request) return
        setLoading(false)
        if (redoOf) {
          setError(errorMessageOf(cause, '重新分析失败，已保留原分析。'))
          return
        }
        setError(errorMessageOf(cause, '停顿分析失败，未开启停顿剪辑。'))
        setDraft((current) => ({
          enabled: false,
          confirmedCutPointIds: [],
          touched: current.touched,
        }))
      }
    },
    [base, setDraft, setAnalysis, setLoading, setError, sequence],
  )
}

function usePauseCutToggle(analysis: EditorPauseTrimAnalysisView | null, state: PauseState) {
  const { setDraft } = state
  return useCallback(
    (id: string, checked: boolean): void => {
      if (checked && !toggleableCut(analysis, id)) return
      setDraft((current) => {
        if (!current.enabled) return current
        const remaining = current.confirmedCutPointIds.filter((entry) => entry !== id)
        return {
          ...current,
          confirmedCutPointIds: checked ? [...remaining, id] : remaining,
        }
      })
    },
    [analysis, setDraft],
  )
}

export function useEditorPauseTrim(base: string, snapshot: EditorSnapshot | null, epoch: number) {
  const state = usePauseState(snapshot)
  usePauseAnalysisSync(base, snapshot, epoch, state)
  const toggle = usePauseToggle(base, state)
  const toggleCut = usePauseCutToggle(state.analysis, state)
  return {
    draft: state.draft,
    analysis: state.analysis,
    loading: state.loading,
    error: state.error,
    request: pauseTrimRequestOf(state.draft),
    toggle,
    toggleCut,
  }
}

export type EditorPauseTrimState = ReturnType<typeof useEditorPauseTrim>
