import { useEffect, useState } from 'react'
import {
  startTranscription,
  transcriptionErrorMessage,
} from '../../../../../../lib/jm-transcription-client.ts'
import type { SpeechTranscriptionModelState } from './use-speech-transcription-model.ts'
import type { JmTranscriptionView } from '../../../../../../lib/jm-transcription-types.ts'
import { runAuthoringTask } from './authoring-scope.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'

export type TranscriptionRunState = {
  starting: boolean
  error: string | null
  start: () => void
}

export function useTranscriptionRun(input: {
  workspaceId: string
  projectId: string
  taskId: string
  roundKey?: string | null
  canWrite: boolean
  model: SpeechTranscriptionModelState
  applyTranscription: (view: JmTranscriptionView) => void
  onSucceeded?: () => void
}): TranscriptionRunState {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const authoring = useAuthoringScope({
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    taskId: input.taskId || null,
    roundKey: input.roundKey ?? null,
  })
  useEffect(() => {
    setStarting(false)
    setError(null)
  }, [input.roundKey, input.taskId])

  const start = (): void => {
    if (!input.canWrite) {
      setError('当前账号为只读成员，不能发起语音转写')
      return
    }
    if (!input.taskId) {
      setError('请先保存口播任务草稿再提取文案')
      return
    }
    const payload = input.model.buildPayload()
    if (!payload.ok) {
      setError(payload.message)
      return
    }
    void runAuthoringTask({
      scope: authoring,
      key: 'transcription-start',
      exclusive: true,
      start: () => {
        setError(null)
        setStarting(true)
      },
      work: () => startTranscription(input.workspaceId, input.projectId, input.taskId, payload.value),
      success: (view) => {
        input.applyTranscription(view)
        if (view.status === 'succeeded') input.onSucceeded?.()
      },
      failure: (cause) => setError(transcriptionErrorMessage(cause)),
      finish: () => setStarting(false),
    })
  }

  return { starting, error, start }
}
