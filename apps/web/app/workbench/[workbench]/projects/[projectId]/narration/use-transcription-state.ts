import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchTranscriptionState,
  issuePreviewReadGrant,
  transcriptionErrorMessage,
} from '../../../../../../lib/jm-transcription-client.ts'
import { isActiveTranscriptionStatus } from '../../../../../../lib/jm-transcription-form.ts'
import type {
  JmBenchmark,
  JmTranscriptionState,
  JmTranscriptionView,
} from '../../../../../../lib/jm-transcription-types.ts'
import { useLatestRequest } from './use-latest-request.ts'

export type TranscriptionStateValue = {
  benchmark: JmBenchmark | null
  transcription: JmTranscriptionView | null
  loading: boolean
  error: string | null
  previewUrl: string | null
  previewError: string | null
  applyBenchmark: (benchmark: JmBenchmark) => void
  applyTranscription: (view: JmTranscriptionView) => void
  reload: () => void
}

type TaskInput = { workspaceId: string; projectId: string; taskId: string }

type LoadedState = {
  benchmark: JmBenchmark | null
  transcription: JmTranscriptionView | null
  loading: boolean
  error: string | null
  reloadKey: number
  setBenchmark: (benchmark: JmBenchmark | null) => void
  setTranscription: (view: JmTranscriptionView | null) => void
  setError: (message: string | null) => void
  reload: () => void
}

function useLoadedState(input: TaskInput): LoadedState {
  const [benchmark, setBenchmark] = useState<JmBenchmark | null>(null)
  const [transcription, setTranscription] = useState<JmTranscriptionView | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const requests = useLatestRequest()
  useEffect(() => {
    if (!input.taskId) {
      requests.invalidate()
      setBenchmark(null)
      setTranscription(null)
      setLoading(false)
      setError(null)
      return
    }
    const ticket = requests.begin()
    setLoading(true)
    setError(null)
    fetchTranscriptionState(input.workspaceId, input.projectId, input.taskId)
      .then((state: JmTranscriptionState) => {
        if (!requests.isCurrent(ticket)) return
        setBenchmark(state.benchmark)
        setTranscription(state.transcription)
      })
      .catch((cause: unknown) => {
        if (requests.isCurrent(ticket)) setError(transcriptionErrorMessage(cause))
      })
      .finally(() => {
        if (requests.isCurrent(ticket)) setLoading(false)
      })
    return () => {
      requests.invalidate()
    }
  }, [input.workspaceId, input.projectId, input.taskId, reloadKey, requests])
  const reload = useCallback(() => setReloadKey((current) => current + 1), [])
  return {
    benchmark,
    transcription,
    loading,
    error,
    reloadKey,
    setBenchmark,
    setTranscription,
    setError,
    reload,
  }
}

type PollInput = TaskInput & { active: boolean; reloadKey: number }

function useActivePolling(
  input: PollInput,
  onSucceeded: (() => void) | undefined,
  apply: (state: JmTranscriptionState) => void,
  setError: (message: string | null) => void,
): void {
  const succeededRef = useRef(onSucceeded)
  const requests = useLatestRequest()
  useEffect(() => {
    succeededRef.current = onSucceeded
  }, [onSucceeded])
  useEffect(() => {
    if (!input.active || !input.taskId) return
    const ticket = requests.begin()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function tick(): Promise<void> {
      try {
        const state = await fetchTranscriptionState(input.workspaceId, input.projectId, input.taskId)
        if (!requests.isCurrent(ticket)) return
        apply(state)
        const current = state.transcription
        if (current && isActiveTranscriptionStatus(current.status)) {
          timer = setTimeout(() => {
            void tick()
          }, 700)
          return
        }
        if (current?.status === 'succeeded') succeededRef.current?.()
      } catch (cause) {
        if (requests.isCurrent(ticket)) setError(transcriptionErrorMessage(cause))
      }
    }
    timer = setTimeout(() => {
      void tick()
    }, 700)
    return () => {
      requests.invalidate()
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [
    input.workspaceId,
    input.projectId,
    input.taskId,
    input.active,
    input.reloadKey,
    apply,
    setError,
    requests,
  ])
}

function usePreviewGrant(
  input: TaskInput,
  canWrite: boolean,
  benchmark: JmBenchmark | null,
): { previewUrl: string | null; previewError: string | null } {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const hasBenchmark = benchmark !== null
  const sha256 = benchmark?.sha256 ?? ''
  const requests = useLatestRequest()
  useEffect(() => {
    setPreviewUrl(null)
    setPreviewError(null)
    if (!input.taskId || !canWrite || !hasBenchmark) {
      requests.invalidate()
      return
    }
    const ticket = requests.begin()
    issuePreviewReadGrant(input.workspaceId, input.projectId, input.taskId)
      .then((grant) => {
        if (requests.isCurrent(ticket)) setPreviewUrl(grant.url)
      })
      .catch((cause: unknown) => {
        if (requests.isCurrent(ticket)) setPreviewError(transcriptionErrorMessage(cause))
      })
    return () => {
      requests.invalidate()
    }
  }, [input.workspaceId, input.projectId, input.taskId, canWrite, hasBenchmark, sha256, requests])
  return { previewUrl, previewError }
}

export function useTranscriptionState(
  input: TaskInput & { canWrite: boolean },
  onSucceeded?: () => void,
): TranscriptionStateValue {
  const loaded = useLoadedState(input)
  const { setBenchmark, setTranscription, setError } = loaded
  const active = loaded.transcription !== null && isActiveTranscriptionStatus(loaded.transcription.status)
  const apply = useCallback(
    (state: JmTranscriptionState) => {
      setBenchmark(state.benchmark)
      setTranscription(state.transcription)
      setError(null)
    },
    [setBenchmark, setTranscription, setError],
  )
  const pollInput: PollInput = {
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    taskId: input.taskId,
    active,
    reloadKey: loaded.reloadKey,
  }
  useActivePolling(pollInput, onSucceeded, apply, setError)
  const preview = usePreviewGrant(input, input.canWrite, loaded.benchmark)
  return {
    benchmark: loaded.benchmark,
    transcription: loaded.transcription,
    loading: loaded.loading,
    error: loaded.error,
    previewUrl: preview.previewUrl,
    previewError: preview.previewError,
    applyBenchmark: setBenchmark,
    applyTranscription: setTranscription,
    reload: loaded.reload,
  }
}
