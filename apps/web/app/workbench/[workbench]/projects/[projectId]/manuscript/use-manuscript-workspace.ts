'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ManuscriptApiError,
  initializeManuscript,
  requestManuscriptAnalysis,
  saveManuscriptRevision,
} from '../../../../../../lib/manuscript-client.ts'
import { analyzeBodyOf, submitBodyOf } from '../../../../../../lib/manuscript-model.ts'
import { parseManuscriptFile, pasteManuscript } from '../../../../../../lib/manuscript-parse.ts'
import type { ManuscriptSourceDraft, ManuscriptState } from '../../../../../../lib/manuscript-types.ts'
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

type CurrentCheck = () => boolean

async function runImportFile(file: File, context: ActionContext, current: CurrentCheck): Promise<void> {
  const { draft, status } = context
  status.setBusy(true)
  status.setError(null)
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!current()) return
    const result = await parseManuscriptFile(bytes, file.name, file.size)
    if (!current()) return
    if (!result.ok) {
      draft.setImportError(result.error.message)
      return
    }
    draft.applySource(result.source)
    status.clearFeedback()
  } catch (cause) {
    if (!current()) return
    draft.setImportError(errorMessageOf(cause, '文案读取失败，请重试或粘贴文案。'))
  } finally {
    if (current()) status.setBusy(false)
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

function importActionsOf(
  draft: ManuscriptDraftStore,
  status: ManuscriptStatusStore,
  canMutate: () => boolean,
  runExclusive: (action: (current: CurrentCheck) => Promise<void>) => Promise<void>,
) {
  const context = { draft, status }
  return {
    importFile: async (file: File): Promise<void> => {
      await runExclusive((current) => runImportFile(file, context, current))
    },
    usePaste: (raw: string): void => {
      if (canMutate()) runPaste(raw, context)
    },
  }
}

type AnalyzeContext = {
  base: string
  documents: ManuscriptDocuments
  draft: ManuscriptDraftStore
  status: ManuscriptStatusStore
}

async function runAnalyze(context: AnalyzeContext, current: CurrentCheck): Promise<void> {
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
    if (!current()) return
    draft.applyAnalysis(analysis)
    const issueCount = analysis.punctuation.issues.length
    const outcome = analysis.mode === 'mismatch' ? '未能对齐原稿，已保留识别字幕，请人工核对' : '自动匹配完成'
    status.setNotice(`${outcome}：${analysis.cues.length} 条字幕，标点问题 ${issueCount} 处。`)
  } catch (cause) {
    if (!current()) return
    status.setError(errorMessageOf(cause, '原稿自动匹配失败'))
  } finally {
    if (current()) status.setBusy(false)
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

type SavedRevision = { state: ManuscriptState; wasInitialized: boolean }

async function persistManuscriptBody(
  base: string,
  documents: ManuscriptDocuments,
  body: SaveBody,
): Promise<SavedRevision> {
  const wasInitialized = documents.manuscript?.initialized === true
  const expectedRevision = documents.manuscript?.currentRevision ?? null
  if (wasInitialized && expectedRevision !== null) {
    const state = await saveManuscriptRevision(base, { ...body, expectedRevision })
    return { state, wasInitialized }
  }
  const state = await initializeManuscript(base, body)
  return { state, wasInitialized }
}

function savedNoticeOf(wasInitialized: boolean, state: ManuscriptState): string {
  return wasInitialized
    ? `已另存为修订 ${state.currentRevision ?? ''}，旧修订仍保留。`
    : '原稿已保存为初版修订 0。'
}

async function persistRevision(
  base: string,
  documents: ManuscriptDocuments,
  body: SaveBody,
  status: ManuscriptStatusStore,
  current: CurrentCheck,
): Promise<void> {
  status.setBusy(true)
  status.setError(null)
  status.setConflict(null)
  status.setNotice(null)
  try {
    const saved = await persistManuscriptBody(base, documents, body)
    if (!current()) return
    documents.applyState(saved.state)
    status.setNotice(savedNoticeOf(saved.wasInitialized, saved.state))
  } catch (cause) {
    if (!current()) return
    const message = errorMessageOf(cause, '原稿修订保存失败')
    status.setError(message)
    if (isStaleError(cause)) status.setConflict(message)
  } finally {
    if (current()) status.setBusy(false)
  }
}

async function runSave(context: SaveContext, current: CurrentCheck): Promise<void> {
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
  await persistRevision(base, documents, body, status, current)
}

async function runReload(
  documents: ManuscriptDocuments,
  status: ManuscriptStatusStore,
  current: CurrentCheck,
): Promise<void> {
  status.setBusy(true)
  const failure = await documents.reloadAll()
  if (!current()) return
  if (failure) {
    status.setError(failure)
  } else {
    status.setError(null)
    status.setConflict(null)
    status.setNotice('已重新加载最新修订。')
  }
  status.setBusy(false)
}

type ManuscriptActionControl = {
  canMutate: () => boolean
  runExclusive: (action: (isCurrent: CurrentCheck) => Promise<void>) => Promise<void>
}

function useManuscriptActionControl(
  identity: string,
  status: ManuscriptStatusStore,
): ManuscriptActionControl {
  const identityRef = useRef(identity)
  identityRef.current = identity
  const previousIdentity = useRef(identity)
  const mounted = useRef(true)
  const inFlight = useRef(new Set<string>())
  const { setBusy: setStatusBusy, setError: setStatusError, setNotice: setStatusNotice, setConflict } = status
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (previousIdentity.current === identity) return
    previousIdentity.current = identity
    inFlight.current.clear()
    setStatusBusy(false)
    setStatusError(null)
    setStatusNotice(null)
    setConflict(null)
  }, [identity, setConflict, setStatusBusy, setStatusError, setStatusNotice])
  const current = (): boolean => mounted.current && identityRef.current === identity
  const runExclusive = async (action: (isCurrent: CurrentCheck) => Promise<void>): Promise<void> => {
    if (!current() || inFlight.current.has(identity)) return
    inFlight.current.add(identity)
    try {
      await action(current)
    } finally {
      inFlight.current.delete(identity)
    }
  }
  const canMutate = (): boolean => current() && !inFlight.current.has(identity)
  return { canMutate, runExclusive }
}

function manuscriptActionsOf(
  base: string,
  documents: ManuscriptDocuments,
  draftStore: ManuscriptDraftStore,
  status: ManuscriptStatusStore,
  control: ManuscriptActionControl,
) {
  const { importFile, usePaste } = importActionsOf(
    draftStore,
    status,
    control.canMutate,
    control.runExclusive,
  )
  const analyzeContext: AnalyzeContext = { base, documents, draft: draftStore, status }
  const analyze = async (): Promise<void> => {
    await control.runExclusive((isCurrent) => runAnalyze(analyzeContext, isCurrent))
  }
  const save = async (): Promise<void> => {
    await control.runExclusive((isCurrent) => runSave(analyzeContext, isCurrent))
  }
  const reload = async (): Promise<void> => {
    await control.runExclusive((isCurrent) => runReload(documents, status, isCurrent))
  }
  return { analyze, importFile, reload, save, usePaste }
}

export function useManuscriptWorkspace(base: string, editorBase: string, assetsBase: string) {
  const documents = useManuscriptDocuments(base, editorBase, assetsBase)
  const draftStore = useManuscriptDraft(documents)
  const status = useManuscriptStatus()
  const identity = `${base}\0${editorBase}\0${assetsBase}`
  const actionControl = useManuscriptActionControl(identity, status)
  const actions = manuscriptActionsOf(base, documents, draftStore, status, actionControl)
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
    importFile: actions.importFile,
    usePaste: actions.usePaste,
    analyze: actions.analyze,
    save: actions.save,
    reload: actions.reload,
    updateCue: draftStore.updateCue,
    restoreCue: draftStore.restoreCue,
    addInsertion: draftStore.addInsertion,
    updateInsertion: draftStore.updateInsertion,
    removeInsertion: draftStore.removeInsertion,
  }
}

export type ManuscriptWorkspaceState = ReturnType<typeof useManuscriptWorkspace>
