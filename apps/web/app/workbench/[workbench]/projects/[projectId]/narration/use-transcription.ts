import { usePunctuationPreview, type PunctuationPreviewState } from './use-punctuation-preview.ts'
import {
  useSpeechTranscriptionModel,
  type SpeechTranscriptionModelState,
} from './use-speech-transcription-model.ts'
import { useTranscriptionRun, type TranscriptionRunState } from './use-transcription-run.ts'
import { useTranscriptionState, type TranscriptionStateValue } from './use-transcription-state.ts'
import { useTranscriptionUpload, type TranscriptionUploadState } from './use-transcription-upload.ts'

export type NarrationTranscriptionState = {
  taskId: string
  model: SpeechTranscriptionModelState
  state: TranscriptionStateValue
  upload: TranscriptionUploadState
  run: TranscriptionRunState
  preview: PunctuationPreviewState
}

export function useTranscription(input: {
  workspaceId: string
  projectId: string
  currentTaskId: string
  roundKey?: string | null
  script: string
  canWrite: boolean
  onScriptChange: (value: string) => void
  onSucceeded: () => void
}): NarrationTranscriptionState {
  const model = useSpeechTranscriptionModel(input.workspaceId)
  const state = useTranscriptionState(
    {
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      taskId: input.currentTaskId,
      canWrite: input.canWrite,
    },
    input.onSucceeded,
  )
  const upload = useTranscriptionUpload({
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    taskId: input.currentTaskId,
    canWrite: input.canWrite,
    onUploaded: state.applyBenchmark,
  })
  const run = useTranscriptionRun({
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    taskId: input.currentTaskId,
    roundKey: input.roundKey ?? null,
    canWrite: input.canWrite,
    model,
    applyTranscription: state.applyTranscription,
    onSucceeded: input.onSucceeded,
  })
  const preview = usePunctuationPreview({
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    taskId: input.currentTaskId,
    roundKey: input.roundKey ?? null,
    canWrite: input.canWrite,
    script: input.script,
    onScriptChange: input.onScriptChange,
  })
  return { taskId: input.currentTaskId, model, state, upload, run, preview }
}
