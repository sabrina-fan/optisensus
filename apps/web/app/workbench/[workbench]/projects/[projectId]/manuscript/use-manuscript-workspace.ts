'use client'

import { useState } from 'react'
import {
  ManuscriptApiError,
  initializeManuscript,
  requestManuscriptAnalysis,
  saveManuscriptRevision,
} from '../../../../../../lib/manuscript-client.ts'
import { analyzeBodyOf, submitBodyOf } from '../../../../../../lib/manuscript-model.ts'
import { parseManuscriptFile, pasteManuscript } from '../../../../../../lib/manuscript-parse.ts'
import type { ManuscriptSourceDraft } from '../../../../../../lib/manuscript-types.ts'
import { useManuscriptDocuments, type ManuscriptDocuments } from './use-manuscript-documents.ts'
import { useManuscriptDraft, type ManuscriptDraftStore } from './use-manuscript-draft.ts'

type ManuscriptStatus = {
  busy: boolean
  error: string | null
  notice: string | null
  conflict: string | null
}

type ManuscriptStatusStore = ManuscriptStatus & {
  setBusy: (value: boolean) => void
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
  setConflict: (value: string | null) => void
  clearFeedback: () => void
}

function errorMessageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

function isStaleError(error: unknown): error is ManuscriptApiError {
  return error instanceof ManuscriptApiError && error.code === 'MANUSCRIPT_REVISION_STALE'
}

function useManuscriptStatus(): ManuscriptStatusStore {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const clearFeedback = () => {
    setError(null)
    setNotice(null)
    setConflict(null)
  }
  return { busy, error, notice, conflict, setBusy, setError, setNotice, setConflict, clearFeedback }
}

type ActionContext = {
  draft: ManuscriptDraftStore
  status: ManuscriptStatusStore
}

async function runImportFile(file: File, context: ActionContext): Promise<void> {
  const { draft, status } = context
  status.setBusy(true)
  status.setError(null)
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const result = await parseManuscriptFile(bytes, file.name, file.size)
    if (!result.ok) {
      draft.setImportError(result.error.message)
      return
    }
    draft.applySource(result.source)
    status.clearFeedback()
  } catch (cause) {
    draft.setImportError(errorMessageOf(cause, '文案读取失败，请重试或粘贴文案。'))
  } finally {
    status.setBusy(false)
  }
}

function runPaste(raw: string, context: ActionContext): void {
  const result = pasteManuscript(raw)
  if (!result.ok) {
    context.draft.setImportError(result.error.message)
    return
  }
  context.draft.applySource(result.source)
  context.status.clearFeedback()
}

function importActionsOf(draft: ManuscriptDraftStore, status: ManuscriptStatusStore) {
  const context = { draft, status }
  return {
    importFile: async (file: File): Promise<void> => {
      await runImportFile(file, context)
    },
    usePaste: (raw: string): void => runPaste(raw, context),
  }
}

type AnalyzeContext = {
  base: string
  documents: ManuscriptDocuments
  draft: ManuscriptDraftStore
  status: ManuscriptStatusStore
}

async function runAnalyze(context: AnalyzeContext): Promise<void> {
  const { base, documents, draft, status } = context
  if (!draft.draft.source) {
    status.setError('请先导入或粘贴文案。')
    return
  }
  const seed = documents.editorSeed
  if (!seed) {
    status.setError('请先在工程剪辑完成时间线初始化并添加字幕。')
    return
  }
  status.setBusy(true)
  status.setError(null)
  status.setNotice(null)
  status.setConflict(null)
  try {
    const analysis = await requestManuscriptAnalysis(
      base,
      analyzeBodyOf({
        text: draft.draft.source.text,
        timeline: { fps: seed.fps, frameCount: seed.frameCount },
        cues: seed.cues,
      }),
    )
    draft.applyAnalysis(analysis)
    const issueCount = analysis.punctuation.issues.length
    const outcome = analysis.mode === 'mismatch' ? '未能对齐原稿，已保留识别字幕，请人工核对' : '自动匹配完成'
    status.setNotice(`${outcome}：${analysis.cues.length} 条字幕，标点问题 ${issueCount} 处。`)
  } catch (cause) {
    status.setError(errorMessageOf(cause, '原稿自动匹配失败'))
  } finally {
    status.setBusy(false)
  }
}

type SaveInputs = {
  source: ManuscriptSourceDraft
  timeline: { fps: number; frameCount: number }
}

function saveInputsOf(store: ManuscriptDraftStore): SaveInputs | string {
  const source = store.draft.source
  if (!source) return '请先导入或粘贴文案。'
  if (!store.draft.analyzed) return '请先完成自动匹配与标点核对。'
  const timeline = store.timeline
  if (!timeline) return '缺少时间线：请先在工程剪辑完成时间线初始化。'
  return { source, timeline }
}

type SaveContext = AnalyzeContext

type SaveBody = ReturnType<typeof submitBodyOf>

async function persistRevision(
  base: string,
  documents: ManuscriptDocuments,
  body: SaveBody,
  status: ManuscriptStatusStore,
): Promise<void> {
  status.setBusy(true)
  status.setError(null)
  status.setConflict(null)
  status.setNotice(null)
  try {
    const wasInitialized = documents.manuscript?.initialized === true
    const expectedRevision = documents.manuscript?.currentRevision ?? null
    const state =
      wasInitialized && expectedRevision !== null
        ? await saveManuscriptRevision(base, { ...body, expectedRevision })
        : await initializeManuscript(base, body)
    documents.applyState(state)
    status.setNotice(
      wasInitialized
        ? `已另存为修订 ${state.currentRevision ?? ''}，旧修订仍保留。`
        : '原稿已保存为初版修订 0。',
    )
  } catch (cause) {
    const message = errorMessageOf(cause, '原稿修订保存失败')
    status.setError(message)
    if (isStaleError(cause)) status.setConflict(message)
  } finally {
    status.setBusy(false)
  }
}

async function runSave(context: SaveContext): Promise<void> {
  const { base, documents, draft, status } = context
  const inputs = saveInputsOf(draft)
  if (typeof inputs === 'string') {
    status.setError(inputs)
    return
  }
  const plan = draft.planPreview
  if (!plan) {
    status.setError('缺少时间线：请先在工程剪辑完成时间线初始化。')
    return
  }
  if (plan.error) {
    status.setError(plan.error)
    return
  }
  const body = submitBodyOf({
    source: inputs.source,
    timeline: inputs.timeline,
    cues: draft.draft.cues,
    insertions: plan.insertions.map((item) => item.input),
  })
  await persistRevision(base, documents, body, status)
}

async function runReload(documents: ManuscriptDocuments, status: ManuscriptStatusStore): Promise<void> {
  status.setBusy(true)
  const failure = await documents.reloadAll()
  if (failure) {
    status.setError(failure)
  } else {
    status.setError(null)
    status.setConflict(null)
    status.setNotice('已重新加载最新修订。')
  }
  status.setBusy(false)
}

export function useManuscriptWorkspace(base: string, editorBase: string, assetsBase: string) {
  const documents = useManuscriptDocuments(base, editorBase, assetsBase)
  const draftStore = useManuscriptDraft(documents)
  const status = useManuscriptStatus()
  const { importFile, usePaste } = importActionsOf(draftStore, status)
  const analyzeContext: AnalyzeContext = { base, documents, draft: draftStore, status }
  const analyze = async (): Promise<void> => {
    await runAnalyze(analyzeContext)
  }
  const save = async (): Promise<void> => {
    await runSave(analyzeContext)
  }
  const reload = async (): Promise<void> => {
    await runReload(documents, status)
  }
  return {
    documents,
    draft: draftStore.draft,
    assetOptions: draftStore.assetOptions,
    timeline: draftStore.timeline,
    planPreview: draftStore.planPreview,
    busy: status.busy,
    error: status.error,
    notice: status.notice,
    conflict: status.conflict,
    importFile,
    usePaste,
    analyze,
    save,
    reload,
    updateCue: draftStore.updateCue,
    restoreCue: draftStore.restoreCue,
    addInsertion: draftStore.addInsertion,
    updateInsertion: draftStore.updateInsertion,
    removeInsertion: draftStore.removeInsertion,
  }
}

export type ManuscriptWorkspaceState = ReturnType<typeof useManuscriptWorkspace>
