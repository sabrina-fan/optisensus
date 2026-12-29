'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  chooseScriptPairing,
  fetchScriptPairingBoard,
  refreshScriptPairingDraft,
  removeScriptPairingScript,
  renameScriptPairingScript,
  saveScriptPairingCorrections,
  saveScriptPairingManuscript,
  scriptPairingErrorText,
  transcribeScriptPairingVideo,
} from '../../../../../../lib/script-pairing-client.ts'
import type {
  ScriptDraftCorrectionSentence,
  ScriptPairingBoard,
} from '../../../../../../lib/script-pairing-types.ts'
import { scriptPairingAssetsBase } from '../../../../../../lib/script-pairing-upload.ts'
import { usePairingOperation, type PairingOperation } from './use-pairing-operation.ts'
import { useScriptPairingModel, type ScriptPairingModelState } from './use-script-pairing-model.ts'
import { useScriptPairingUploads, type ScriptPairingUploadsState } from './use-script-pairing-uploads.ts'

type ScriptPairingChoiceInput =
  | { choice: 'auto' }
  | { choice: 'none' }
  | { choice: 'script'; scriptId: string }

export type ScriptPairingWorkspaceState = {
  board: ScriptPairingBoard | null
  loading: boolean
  loadError: string | null
  error: string | null
  notice: string | null
  busy: boolean
  uploads: ScriptPairingUploadsState
  model: ScriptPairingModelState
  refreshBoard: () => Promise<void>
  selectChoice: (videoId: string, value: string) => void
  saveManuscript: (videoId: string, text: string) => Promise<void>
  transcribe: (videoId: string, pairedScriptId?: string) => Promise<void>
  refreshDraft: (videoId: string) => Promise<void>
  saveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => Promise<void>
  renameScript: (scriptId: string, fileName: string) => Promise<void>
  removeScript: (scriptId: string) => Promise<void>
}

export function parseChoiceSelectValue(value: string): ScriptPairingChoiceInput | undefined {
  if (value === 'auto') return { choice: 'auto' }
  if (value === 'none') return { choice: 'none' }
  if (value.startsWith('script:')) {
    const scriptId = value.slice('script:'.length)
    return scriptId.length > 0 ? { choice: 'script', scriptId } : undefined
  }
  return undefined
}

type BoardData = {
  board: ScriptPairingBoard | null
  setBoard: (board: ScriptPairingBoard) => void
  loading: boolean
  loadError: string | null
}

function useScriptPairingBoard(base: string): BoardData {
  const [board, setBoardState] = useState<ScriptPairingBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const baseRef = useRef(base)
  baseRef.current = base
  const sequence = useRef(0)

  useEffect(() => {
    let active = true
    const mine = (sequence.current += 1)
    const current = (): boolean => active && sequence.current === mine
    setBoardState(null)
    setLoading(true)
    setLoadError(null)
    const load = async (): Promise<void> => {
      try {
        const next = await fetchScriptPairingBoard(base)
        if (current()) setBoardState(next)
      } catch (cause) {
        if (current()) setLoadError(scriptPairingErrorText(cause, '原片配稿加载失败'))
      } finally {
        if (current()) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [base])

  const setBoard = useCallback(
    (next: ScriptPairingBoard): void => {
      if (baseRef.current !== base) return
      sequence.current += 1
      setBoardState(next)
      setLoading(false)
      setLoadError(null)
    },
    [base],
  )
  return { board, setBoard, loading, loadError }
}

type BoardSetters = {
  board: (board: ScriptPairingBoard) => void
  error: (value: string | null) => void
  notice: (value: string | null) => void
}

async function performBoardAction({
  action,
  success,
  failure,
  setters,
  reload,
  current,
}: {
  action: () => Promise<ScriptPairingBoard>
  success: string
  failure: string
  setters: BoardSetters
  reload?: () => Promise<ScriptPairingBoard | undefined>
  current: () => boolean
}): Promise<void> {
  setters.error(null)
  setters.notice(null)
  try {
    const next = await action()
    if (!current()) return
    setters.board(next)
    setters.notice(success)
  } catch (cause) {
    if (!current()) return
    setters.error(scriptPairingErrorText(cause, failure))
    if (reload) {
      const next = await reload()
      if (next && current()) setters.board(next)
    }
  }
}

async function reloadBoardQuietly(base: string): Promise<ScriptPairingBoard | undefined> {
  try {
    return await fetchScriptPairingBoard(base)
  } catch {
    // 保留当前面板，错误信息已在操作处展示。
    return undefined
  }
}

type RunnerState = {
  error: string | null
  notice: string | null
  run: (
    action: () => Promise<ScriptPairingBoard>,
    success: string,
    reloadOnFailure?: boolean,
  ) => Promise<void>
  refreshBoard: () => Promise<void>
  notify: (text: string) => void
  reportError: (message: string) => void
}

function useScriptPairingRunner({
  base,
  setBoard,
  operation,
}: {
  base: string
  setBoard: (board: ScriptPairingBoard) => void
  operation: PairingOperation
}): RunnerState {
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const setters: BoardSetters = { board: setBoard, error: setError, notice: setNotice }

  useEffect(() => {
    setError(null)
    setNotice(null)
  }, [base])

  const run = async (
    action: () => Promise<ScriptPairingBoard>,
    success: string,
    reloadOnFailure = false,
  ): Promise<void> => {
    await operation.run((current) =>
      performBoardAction({
        action,
        success,
        failure: '操作失败',
        setters,
        current,
        ...(reloadOnFailure ? { reload: () => reloadBoardQuietly(base) } : {}),
      }),
    )
  }

  const refreshBoard = async (): Promise<void> => {
    await operation.run((current) =>
      performBoardAction({
        action: () => fetchScriptPairingBoard(base),
        success: '已刷新原片配稿。',
        failure: '刷新原片配稿失败',
        setters,
        current,
      }),
    )
  }

  const notify = (text: string): void => {
    setError(null)
    setNotice(text)
  }

  return { error, notice, run, refreshBoard, notify, reportError: setError }
}

function useScriptPairingActions({
  base,
  model,
  run,
  reportError,
}: {
  base: string
  model: ScriptPairingModelState
  run: RunnerState['run']
  reportError: (message: string) => void
}) {
  const selectChoice = (videoId: string, value: string): void => {
    const choice = parseChoiceSelectValue(value)
    if (!choice) {
      reportError('选择值无效')
      return
    }
    void run(() => chooseScriptPairing(base, videoId, choice), '已更新文案选择。')
  }

  const saveManuscript = (videoId: string, text: string): Promise<void> =>
    run(() => saveScriptPairingManuscript(base, videoId, text), '已保存手稿。')

  const transcribe = (videoId: string, pairedScriptId?: string): Promise<void> => {
    const built = model.buildModel()
    if (!built.ok) {
      reportError(built.message)
      return Promise.resolve()
    }
    return run(
      () => transcribeScriptPairingVideo(base, videoId, built.model, pairedScriptId),
      '已提交转写任务，请刷新底稿查看结果。',
      true,
    )
  }

  const refreshDraft = (videoId: string): Promise<void> =>
    run(() => refreshScriptPairingDraft(base, videoId), '底稿已刷新。', true)

  const saveCorrections = (videoId: string, sentences: ScriptDraftCorrectionSentence[]): Promise<void> =>
    run(() => saveScriptPairingCorrections(base, videoId, sentences), '校订已保存，底稿已重新打开。')

  const renameScript = (scriptId: string, fileName: string): Promise<void> =>
    run(() => renameScriptPairingScript(base, scriptId, fileName), '文案已改名并重新配对。')

  const removeScript = (scriptId: string): Promise<void> =>
    run(() => removeScriptPairingScript(base, scriptId), '文案已移除。')

  return {
    selectChoice,
    saveManuscript,
    transcribe,
    refreshDraft,
    saveCorrections,
    renameScript,
    removeScript,
  }
}

export function useScriptPairingWorkspace(
  workspaceId: string,
  projectId: string,
  canWrite: boolean,
): ScriptPairingWorkspaceState {
  const base = `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/script-pairings`
  const operation = usePairingOperation(`${workspaceId}\0${projectId}\0${base}`)
  const { board, setBoard, loading, loadError } = useScriptPairingBoard(base)
  const model = useScriptPairingModel(workspaceId, canWrite)
  const runner = useScriptPairingRunner({ base, setBoard, operation })
  const uploads = useScriptPairingUploads({
    base,
    assetsBase: scriptPairingAssetsBase(workspaceId, projectId),
    acceptBoard: setBoard,
    message: runner.notify,
    operation,
  })
  const actions = useScriptPairingActions({
    base,
    model,
    run: runner.run,
    reportError: runner.reportError,
  })
  return {
    board,
    loading,
    loadError,
    error: runner.error,
    notice: runner.notice,
    busy: operation.busy,
    uploads,
    model,
    refreshBoard: runner.refreshBoard,
    ...actions,
  }
}
