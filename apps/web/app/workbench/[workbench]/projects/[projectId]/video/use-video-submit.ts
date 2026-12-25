'use client'

import {
  preflightVideoGeneration,
  submitVideoGeneration,
  videoClientErrorOf,
  videoFailureInfoOf,
} from '../../../../../../lib/video-generation-client.ts'
import { validateVideoDraft } from '../../../../../../lib/video-generation-model.ts'
import {
  applyVideoSubmitFailure,
  createSubmittingTask,
  newVideoIdempotencyKey,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoSubmitResult } from '../../../../../../lib/video-generation-types.ts'
import { applySubmissionOutcome, nowIso, submitErrorNotice } from './video-workspace-outcomes.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoFormState } from './use-video-form.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'

export type VideoSubmitAction = {
  submit: () => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'submit'>
}

export function useVideoSubmit(
  session: VideoSession,
  catalog: VideoCatalog,
  form: VideoFormState,
  store: VideoTaskStore,
): VideoSubmitAction {
  const { workspaceId, projectId, canWrite, busyKey, setBusyKey, setNotice } = session
  const { draft, selectedPolicy, assets, reloadAssets } = catalog
  const { setFormErrors } = form
  const { tasksRef, persistTasks, replaceTask } = store
  const finish = (taskId: string, result: VideoSubmitResult) =>
    applySubmissionOutcome({ replaceTask, setNotice, reloadAssets }, taskId, result)
  const fail = (taskId: string, caught: unknown) => {
    const failure = videoFailureInfoOf(caught)
    replaceTask(taskId, (task) => applyVideoSubmitFailure(task, failure, nowIso()))
    setNotice(submitErrorNotice(failure))
  }
  const submit = async (): Promise<void> => {
    if (!canWrite || draft === null || selectedPolicy === undefined || busyKey !== null) return
    const idempotencyKey = newVideoIdempotencyKey()
    const validation = validateVideoDraft(selectedPolicy, draft, assets, idempotencyKey)
    if (!validation.ok) {
      setFormErrors(validation.errors)
      setNotice(null)
      return
    }
    setFormErrors([])
    setNotice(null)
    setBusyKey('submit')
    let taskId: string | null = null
    try {
      await preflightVideoGeneration(workspaceId, projectId, validation.body)
      const task = createSubmittingTask({
        request: validation.body,
        profileDisplayName: selectedPolicy.profile.displayName,
        now: nowIso(),
      })
      taskId = task.id
      persistTasks([task, ...tasksRef.current])
      const result = await submitVideoGeneration(workspaceId, projectId, task.request)
      finish(task.id, result)
    } catch (caught) {
      if (taskId !== null) {
        fail(taskId, caught)
      } else {
        const message = videoClientErrorOf(caught, '视频生成预检失败，请稍后重试').message
        setFormErrors([message])
        setNotice({ tone: 'error', text: message })
      }
    } finally {
      setBusyKey(null)
    }
  }
  return { submit, publicState: { submit } }
}
