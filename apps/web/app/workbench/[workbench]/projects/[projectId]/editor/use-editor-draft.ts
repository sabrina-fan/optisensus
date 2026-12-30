'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createReplacementRow,
  createSubtitleRow,
  draftFromSnapshot,
} from '../../../../../../lib/editor-model.ts'
import type {
  DraftReplacementRow,
  DraftSubtitleRow,
  EditorDraft,
  EditorLayer,
  EditorSnapshot,
} from '../../../../../../lib/editor-types.ts'
import type { EditorAssetOption } from '../../../../../../lib/editor-model.ts'

function initialDraft(snapshot: EditorSnapshot | null): EditorDraft {
  return snapshot ? draftFromSnapshot(snapshot) : { replacements: [], subtitles: [] }
}

function replacementAt(row: DraftReplacementRow, fromFrame: number, frameCount: number) {
  return { ...row, fromFrame, toFrame: Math.min(frameCount, fromFrame + row.toFrame) }
}

export function useEditorDraft(snapshot: EditorSnapshot | null, epoch: number) {
  const [draft, setDraft] = useState<EditorDraft>(() => initialDraft(snapshot))
  const [selectedLayer, selectLayer] = useState<EditorLayer>()
  const sequence = useRef(1)
  useEffect(() => {
    setDraft(initialDraft(snapshot))
  }, [snapshot, epoch])

  const nextKey = useCallback((prefix: string): string => {
    const key = `${prefix}-${sequence.current}`
    sequence.current += 1
    return key
  }, [])

  const addReplacement = useCallback(
    (
      asset: EditorAssetOption | undefined,
      fps: number,
      frameCount: number,
      fromFrame = 0,
      layer?: Pick<EditorLayer, 'nodeId' | 'instance'>,
    ) => {
      const row = createReplacementRow(
        nextKey('draft-replacement'),
        asset,
        fps,
        frameCount,
        layer ?? selectedLayer ?? snapshot?.layers?.[0],
      )
      const placed = replacementAt(row, fromFrame, frameCount)
      setDraft((current) => ({ ...current, replacements: [...current.replacements, placed] }))
    },
    [nextKey, selectedLayer, snapshot],
  )

  const updateReplacement = useCallback((key: string, patch: Partial<DraftReplacementRow>) => {
    setDraft((current) => ({
      ...current,
      replacements: current.replacements.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    }))
  }, [])

  const removeReplacement = useCallback((key: string) => {
    setDraft((current) => ({
      ...current,
      replacements: current.replacements.filter((row) => row.key !== key),
    }))
  }, [])

  return {
    draft,
    selectedLayer,
    selectLayer,
    addReplacement,
    updateReplacement,
    removeReplacement,
    ...useSubtitleDraft(setDraft, nextKey),
  }
}

function useSubtitleDraft(
  setDraft: React.Dispatch<React.SetStateAction<EditorDraft>>,
  nextKey: (prefix: string) => string,
) {
  const addSubtitle = useCallback(
    (fps: number, frameCount: number) => {
      const row = createSubtitleRow(nextKey('draft-subtitle'), fps, frameCount)
      setDraft((current) => ({ ...current, subtitles: [...current.subtitles, row] }))
    },
    [nextKey, setDraft],
  )

  const updateSubtitle = useCallback(
    (key: string, patch: Partial<DraftSubtitleRow>) => {
      setDraft((current) => ({
        ...current,
        subtitles: current.subtitles.map((row) => (row.key === key ? { ...row, ...patch } : row)),
      }))
    },
    [setDraft],
  )

  const removeSubtitle = useCallback(
    (key: string) => {
      setDraft((current) => ({
        ...current,
        subtitles: current.subtitles.filter((row) => row.key !== key),
      }))
    },
    [setDraft],
  )

  return { addSubtitle, updateSubtitle, removeSubtitle }
}
