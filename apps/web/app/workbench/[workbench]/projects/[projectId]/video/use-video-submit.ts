'use client'

import {
  preflightVideoGeneration,
  confirmVideoGeneration,
  videoPath,
  submitVideoGeneration,
  videoClientErrorOf,
  videoFailureInfoOf,
} from '../../../../../../lib/video-generation-client.ts'
import { useIcGenerationPrompt } from '../../../../../../lib/use-ic-generation-prompt.ts'
import { videoPrompt, validateVideoDraft } from '../../../../../../lib/video-generation-model.ts'
import {
  applyVideoSubmitFailure,
  createSubmittingTask,
  newVideoIdempotencyKey,
  needsOriginalOrder,
} from '../../../../../../lib/video-generation-tasks.ts'
import { applySubmissionOutcome, nowIso, submitErrorNotice } from './video-workspace-outcomes.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoFormState } from './use-video-form.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'

export type VideoSubmitAction = {
  submit: () => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'submit' | 'wire'>
}

async function verifyVideo(
  { workspaceId, projectId, workbench }: VideoSession,
  body: Parameters<typeof preflightVideoGeneration>[2],
  version: number,
  verify: () => Promise<void>,
) {
  await verify()
  const plan = await preflightVideoGeneration(workspaceId, projectId, body, workbench)
  if (
    plan.profileKey !== body.profileKey ||
    plan.configVersion !== version ||
    plan.parameters.prompt !== body.parameters.prompt
  )
    throw new Error('预检模型版本或提示词不匹配，请刷新')
  await verify()
}
function wirePreview(
  draft: VideoCatalog['draft'],
  selectedPolicy: VideoCatalog['selectedPolicy'],
  system: ReturnType<typeof useIcGenerationPrompt>,
) {
  const hasPrompt = selectedPolicy?.profile.parameters.prompt?.type === 'string'
  return {
    ready: system.value !== undefined,
    error: system.error,
    preview: hasPrompt && draft && system.value ? videoPrompt(draft, system.value) : '',
  }
}

function rejectUnreadySubmit(
  system: ReturnType<typeof useIcGenerationPrompt>,
  form: VideoFormState,
  session: VideoSession,
) {
  if (system.value !== undefined) return false
  const message = system.error ?? '正在读取系统提示词，请稍候'
  form.setFormErrors([message])
  session.setNotice({ tone: 'error', text: message })
  return true
}

export function useVideoSubmit(
  session: VideoSession,
  catalog: VideoCatalog,
  form: VideoFormState,
  store: VideoTaskStore,
): VideoSubmitAction {
  const { workspaceId, projectId, setBusyKey, setNotice } = session
  const { draft, selectedPolicy, assets, reloadAssets } = catalog
  const ic = useIcGenerationPrompt(session.workbench === 'ic' ? workspaceId : '', 'video')
  const system = session.workbench === 'ic' ? ic : { ...ic, value: '', verify: async () => {} }
  const wire = wirePreview(draft, selectedPolicy, system)
  const { setFormErrors } = form
  const { addTask, replaceTask } = store
  const submit = async (): Promise<void> => {
    if (draft === null || selectedPolicy === undefined) return
    if (blocked(store, session) || rejectUnreadySubmit(system, form, session)) return
    const idempotencyKey = newVideoIdempotencyKey()
    const validation = validateVideoDraft(selectedPolicy, draft, assets, idempotencyKey, system.value)
    if (!validation.ok) {
      setFormErrors(validation.errors)
      setNotice(null)
      return
    }
    setFormErrors([])
    setNotice(null)
    session.inFlightRef.current.add('submit')
    setBusyKey('submit')
    let taskId: string | null = null
    try {
      const { modelId, configVersion } = selectedPolicy.profile
      const body = { ...validation.body, expectedModel: { modelId, configVersion } }
      const path = videoPath(workspaceId, projectId, session.workbench)
      await verifyVideo(session, body, configVersion, system.verify)
      const confirmation = await confirmVideoGeneration(path, body)
      await system.verify()
      const task = createSubmittingTask({
        provider: selectedPolicy.profile.provider,
        request: body,
        profileDisplayName: selectedPolicy.profile.displayName,
        now: nowIso(),
      })
      addTask(task)
      taskId = task.id
      const result = await submitVideoGeneration(path, task.request, confirmation)
      applySubmissionOutcome({ replaceTask, setNotice, reloadAssets }, task.id, result)
    } catch (caught) {
      if (taskId !== null) {
        fail(store, session, taskId, caught)
      } else {
        const message = videoClientErrorOf(caught, '视频生成预检失败，请稍后重试').message
        setFormErrors([message])
        setNotice({ tone: 'error', text: message })
      }
    } finally {
      session.inFlightRef.current.delete('submit')
      setBusyKey(null)
    }
  }
  return { submit, publicState: { submit, wire } }
}

function fail({ replaceTask }: VideoTaskStore, { setNotice }: VideoSession, taskId: string, caught: unknown) {
  const failure = videoFailureInfoOf(caught)
  replaceTask(taskId, (task) => applyVideoSubmitFailure(task, failure, nowIso()))
  setNotice(submitErrorNotice(failure))
}

function blocked(store: VideoTaskStore, session: VideoSession) {
  return (
    !session.canWrite ||
    session.busyKey !== null ||
    !store.tasksLoaded ||
    store.tasksRef.current.some(needsOriginalOrder) ||
    session.inFlightRef.current.has('submit')
  )
}
