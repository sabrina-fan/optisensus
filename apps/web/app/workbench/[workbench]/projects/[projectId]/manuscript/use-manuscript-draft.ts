'use client'

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import {
  createInsertionDraft,
  draftCuesOf,
  draftPlanOf,
  insertionDraftsOfSnapshot,
  manuscriptAssetOptions,
  nextInsertionKey,
  restoreCueText,
  sourceDraftOfSnapshot,
  updateCueText,
  type DraftPlanResult,
} from '../../../../../../lib/manuscript-model.ts'
import type {
  AlignmentCorrection,
  AlignmentMode,
  InsertionDraft,
  ManuscriptAnalysis,
  ManuscriptAssetOption,
  ManuscriptDraftCue,
  ManuscriptRevisionDetail,
  ManuscriptSnapshot,
  ManuscriptSourceDraft,
  PunctuationReport,
} from '../../../../../../lib/manuscript-types.ts'
import type { ManuscriptDocuments } from './use-manuscript-documents.ts'

export type ManuscriptDraftState = {
  source: ManuscriptSourceDraft | null
  cues: ManuscriptDraftCue[]
  insertions: InsertionDraft[]
  mode: AlignmentMode | null
  similarity: number | null
  corrections: AlignmentCorrection[]
  punctuation: PunctuationReport | null
  analyzed: boolean
  importError: string | null
}

function emptyDraft(): ManuscriptDraftState {
  return {
    source: null,
    cues: [],
    insertions: [],
    mode: null,
    similarity: null,
    corrections: [],
    punctuation: null,
    analyzed: false,
    importError: null,
  }
}

function draftFromSnapshot(snapshot: ManuscriptSnapshot): ManuscriptDraftState {
  return {
    source: sourceDraftOfSnapshot(snapshot),
    cues: draftCuesOf(snapshot.cues),
    insertions: insertionDraftsOfSnapshot(snapshot),
    mode: snapshot.alignment.mode,
    similarity: snapshot.alignment.similarity,
    corrections: snapshot.alignment.corrections,
    punctuation: snapshot.punctuation,
    analyzed: true,
    importError: null,
  }
}

function timelineOfDocuments(
  active: ManuscriptRevisionDetail | null | undefined,
  seed: { fps: number; frameCount: number } | null,
): { fps: number; frameCount: number } | null {
  if (active) return { fps: active.snapshot.timeline.fps, frameCount: active.snapshot.timeline.frameCount }
  if (seed) return { fps: seed.fps, frameCount: seed.frameCount }
  return null
}

type DraftDispatch = Dispatch<SetStateAction<ManuscriptDraftState>>

function useDraftMutations(draftDispatch: DraftDispatch, assetOptions: readonly ManuscriptAssetOption[]) {
  const setDraft = draftDispatch
  const applySource = (source: ManuscriptSourceDraft) =>
    setDraft((previous) => ({ ...emptyDraft(), source, insertions: previous.insertions }))
  const setImportError = (message: string) => setDraft((previous) => ({ ...previous, importError: message }))
  const applyAnalysis = (analysis: ManuscriptAnalysis) =>
    setDraft((previous) => ({
      ...previous,
      cues: draftCuesOf(analysis.cues),
      mode: analysis.mode,
      similarity: analysis.similarity,
      corrections: analysis.corrections,
      punctuation: analysis.punctuation,
      analyzed: true,
      importError: null,
    }))
  const updateCue = (id: string, text: string) =>
    setDraft((previous) => ({ ...previous, cues: updateCueText(previous.cues, id, text) }))
  const restoreCue = (id: string) =>
    setDraft((previous) => ({ ...previous, cues: restoreCueText(previous.cues, id) }))
  const addInsertion = () =>
    setDraft((previous) => ({
      ...previous,
      insertions: [
        ...previous.insertions,
        createInsertionDraft(nextInsertionKey(previous.insertions), assetOptions[0]),
      ],
    }))
  const updateInsertion = (key: string, patch: Partial<InsertionDraft>) =>
    setDraft((previous) => ({
      ...previous,
      insertions: previous.insertions.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    }))
  const removeInsertion = (key: string) =>
    setDraft((previous) => ({
      ...previous,
      insertions: previous.insertions.filter((row) => row.key !== key),
    }))
  return {
    applySource,
    setImportError,
    applyAnalysis,
    updateCue,
    restoreCue,
    addInsertion,
    updateInsertion,
    removeInsertion,
  }
}

export function useManuscriptDraft(documents: ManuscriptDocuments) {
  const [draft, setDraft] = useState<ManuscriptDraftState>(emptyDraft)

  useEffect(() => {
    const active = documents.manuscript?.active
    setDraft(active ? draftFromSnapshot(active.snapshot) : emptyDraft())
  }, [documents.epoch, documents.manuscript])

  const assetOptions = useMemo(() => manuscriptAssetOptions(documents.assets), [documents.assets])
  const timeline = useMemo(
    () => timelineOfDocuments(documents.manuscript?.active, documents.editorSeed),
    [documents.manuscript, documents.editorSeed],
  )
  const planPreview: DraftPlanResult | null = useMemo(() => {
    if (!timeline) return null
    return draftPlanOf(timeline, draft.insertions, assetOptions, draft.cues)
  }, [timeline, draft.insertions, assetOptions, draft.cues])
  const mutations = useDraftMutations(setDraft, assetOptions)
  return { draft, assetOptions, timeline, planPreview, ...mutations }
}

export type ManuscriptDraftStore = ReturnType<typeof useManuscriptDraft>
