'use client'

import {
  preflightVideoGeneration,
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
  type VideoFailureInfo,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoNotice, VideoSubmitResult } from '../../../../../../lib/video-generation-types.ts'
import { applySubmissionOutcome, nowIso, submitErrorNotice } from './video-workspace-outcomes.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoFormState } from './use-video-form.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'
import {
  assertPreflightMatches,
  awaitWithSignal,
  quoteAndConfirmVideo,
  throwIfAborted,
} from './video-request-control.ts'

type SubmitOutcome =
  | { kind: 'idle' }
  | { kind: 'validation'; errors: string[]; notice: VideoNotice | null }
  | { kind: 'failed'; taskId: string | null; token: number | null; failure: VideoFailureInfo }
  | { kind: 'submitted'; taskId: string; token: number; result: VideoSubmitResult }

type VideoSubmitAction = {
  submit: () => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'submit' | 'wire'>
}

type SystemPrompt = {
  value: string | undefined
  error: string | undefined
  verify: () => Promise<void>
}

type SubmitContext = {
  session: VideoSession
  addTask: VideoTaskStore['addTask']
  replaceTask: VideoTaskStore['replaceTask']
  tasksRef: VideoTaskStore['tasksRef']
  tasksLoaded: boolean
  assets: VideoCatalog['assets']
  reloadAssets: VideoCatalog['reloadAssets']
  setFormErrors: VideoFormState['setFormErrors']
  system: SystemPrompt
}

type SubmissionBody = Parameters<typeof preflightVideoGeneration>[2]

type PreparedSubmission = {
  path: string
  body: SubmissionBody
  provider: string
  profileDisplayName: string
  configVersion: number
  modelId: string
}

type PreparedOutcome =
  | { kind: 'ready'; prepared: PreparedSubmission }
  | { kind: 'validation'; errors: string[]; notice: VideoNotice | null }

async function verifyVideo(
  { workspaceId, projectId, workbench }: VideoSession,
  body: SubmissionBody,
  version: number,
  verify: () => Promise<void>,
  signal: AbortSignal,
) {
  await awaitWithSignal(verify(), signal)
  throwIfAborted(signal)
  const plan = await awaitWithSignal(
    preflightVideoGeneration(workspaceId, projectId, body, workbench),
    signal,
  )
  throwIfAborted(signal)
  assertPreflightMatches(plan, body, version)
  await awaitWithSignal(verify(), signal)
  throwIfAborted(signal)
}

function wirePreview(
  draft: VideoCatalog['draft'],
  selectedPolicy: VideoCatalog['selectedPolicy'],
  system: SystemPrompt,
) {
  const hasPrompt = selectedPolicy?.profile.parameters.prompt?.type === 'string'
  return {
    ready: system.value !== undefined,
    error: system.error,
    preview: hasPrompt && draft && system.value ? videoPrompt(draft, system.value) : '',
  }
}

function submissionAllowed(input: SubmitContext): boolean {
  return (
    input.session.canWriteCurrent() &&
    input.session.isCurrent(input.session.actionScope) &&
    input.tasksLoaded &&
    !input.tasksRef.current.some(needsOriginalOrder)
  )
}

function prepareSubmission(
  input: SubmitContext,
  draft: NonNullable<VideoCatalog['draft']>,
  selectedPolicy: NonNullable<VideoCatalog['selectedPolicy']>,
): PreparedOutcome {
  if (input.system.value === undefined) {
    const message = input.system.error ?? '正在读取系统提示词，请稍候'
    return { kind: 'validation', errors: [message], notice: { tone: 'error', text: message } }
  }
  const idempotencyKey = newVideoIdempotencyKey()
  const validation = validateVideoDraft(
    selectedPolicy,
    draft,
    input.assets,
    idempotencyKey,
    input.system.value,
  )
  if (!validation.ok) return { kind: 'validation', errors: validation.errors, notice: null }
  const { modelId, configVersion } = selectedPolicy.profile
  return {
    kind: 'ready',
    prepared: {
      path: videoPath(input.session.workspaceId, input.session.projectId, input.session.workbench),
      body: { ...validation.body, expectedModel: { modelId, configVersion } },
      provider: selectedPolicy.profile.provider,
      profileDisplayName: selectedPolicy.profile.displayName,
      configVersion,
      modelId,
    },
  }
}

async function confirmSubmission(input: SubmitContext, prepared: PreparedSubmission, signal: AbortSignal) {
  await verifyVideo(input.session, prepared.body, prepared.configVersion, input.system.verify, signal)
  const confirmation = await quoteAndConfirmVideo(prepared.path, prepared.body, signal)
  await awaitWithSignal(input.system.verify(), signal)
  throwIfAborted(signal)
  return confirmation
}

function submissionFailure(
  caught: unknown,
  signal: AbortSignal,
  taskId: string | null,
  token: number | null,
): SubmitOutcome {
  if (signal.aborted) throw caught
  if (taskId !== null && token !== null)
    return { kind: 'failed', taskId, token, failure: videoFailureInfoOf(caught) }
  const clientError = videoClientErrorOf(caught, '视频生成预检失败，请稍后重试')
  return {
    kind: 'failed',
    taskId: null,
    token: null,
    failure: { code: clientError.code, message: clientError.message, status: clientError.status },
  }
}

async function dispatchSubmission(
  input: SubmitContext,
  prepared: PreparedSubmission,
  confirmation: string,
  signal: AbortSignal,
): Promise<SubmitOutcome> {
  const task = createSubmittingTask({
    provider: prepared.provider,
    request: prepared.body,
    profileDisplayName: prepared.profileDisplayName,
    now: nowIso(),
  })
  const writeToken = input.addTask(task)
  if (writeToken < 0) return { kind: 'idle' }
  try {
    const result = await awaitWithSignal(
      submitVideoGeneration(prepared.path, task.request, confirmation),
      signal,
    )
    throwIfAborted(signal)
    if (!input.session.isCurrent(input.session.actionScope)) return { kind: 'idle' }
    return { kind: 'submitted', taskId: task.id, token: writeToken, result }
  } catch (caught) {
    return submissionFailure(caught, signal, task.id, writeToken)
  }
}

async function executeSubmission(
  input: SubmitContext,
  draft: NonNullable<VideoCatalog['draft']>,
  selectedPolicy: NonNullable<VideoCatalog['selectedPolicy']>,
  signal: AbortSignal,
): Promise<SubmitOutcome> {
  if (!submissionAllowed(input)) return { kind: 'idle' }
  const prepared = prepareSubmission(input, draft, selectedPolicy)
  if (prepared.kind !== 'ready') return prepared
  input.setFormErrors([])
  input.session.setNotice(null)
  const approval = input.session.approvalSignal(signal)
  try {
    const confirmation = await confirmSubmission(input, prepared.prepared, approval)
    throwIfAborted(approval)
    if (!input.session.isCurrent(input.session.actionScope)) return { kind: 'idle' }
    return await dispatchSubmission(input, prepared.prepared, confirmation, signal)
  } catch (caught) {
    if (approval.aborted) return { kind: 'idle' }
    return submissionFailure(caught, signal, null, null)
  }
}

function presentSubmissionOutcome(outcome: SubmitOutcome, signal: AbortSignal, input: SubmitContext): void {
  if (signal.aborted || outcome.kind === 'idle') return
  if (outcome.kind === 'validation') {
    input.setFormErrors(outcome.errors)
    input.session.setNotice(outcome.notice)
    return
  }
  if (outcome.kind === 'failed') {
    if (outcome.taskId !== null && outcome.token !== null) {
      const applied = input.replaceTask(
        outcome.taskId,
        (task) => applyVideoSubmitFailure(task, outcome.failure, nowIso()),
        outcome.token,
      )
      if (applied) input.session.setNotice(submitErrorNotice(outcome.failure))
      return
    }
    input.setFormErrors([outcome.failure.message])
    input.session.setNotice({ tone: 'error', text: outcome.failure.message })
    return
  }
  applySubmissionOutcome(
    {
      replaceTask: input.replaceTask,
      setNotice: input.session.setNotice,
      reloadAssets: input.reloadAssets,
    },
    outcome.taskId,
    outcome.result,
    outcome.token,
  )
}

export function useVideoSubmit(
  session: VideoSession,
  catalog: VideoCatalog,
  form: VideoFormState,
  store: VideoTaskStore,
): VideoSubmitAction {
  const { draft, selectedPolicy, assets, reloadAssets } = catalog
  const ic = useIcGenerationPrompt(session.workbench === 'ic' ? session.workspaceId : '', 'video')
  const system = session.workbench === 'ic' ? ic : { ...ic, value: '', verify: async () => {} }
  const wire = wirePreview(draft, selectedPolicy, system)
  if (session.suspended) wire.ready = false
  const input: SubmitContext = {
    session,
    addTask: store.addTask,
    replaceTask: store.replaceTask,
    tasksRef: store.tasksRef,
    tasksLoaded: store.tasksLoaded,
    assets,
    reloadAssets,
    setFormErrors: form.setFormErrors,
    system,
  }
  const submit = async (): Promise<void> => {
    if (draft === null || selectedPolicy === undefined) return
    await session.run({
      activity: 'submit',
      failureOf: videoFailureInfoOf,
      execute: (signal) => executeSubmission(input, draft, selectedPolicy, signal),
      onSuccess: (outcome, signal) => presentSubmissionOutcome(outcome, signal, input),
    })
  }
  return { submit, publicState: { submit, wire } }
}
