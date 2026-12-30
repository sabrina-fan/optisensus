'use client'

import {
  verifyEditRetry,
  prepareImageEdit,
  type EditTarget,
  type ImageEdit,
} from '../../../lib/image-creation-edit.ts'
import { useRef, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import {
  lookupImageTask,
  collectImageGeneration,
  submitImageGeneration,
} from '../../../lib/image-creation-client.ts'
import { useIcGenerationPrompt } from '../../../lib/use-ic-generation-prompt.ts'
import { imagePrompt, validateImageCreation } from '../../../lib/image-creation-model.ts'
import type {
  ImageCreationAsset,
  ImageCreationDraft,
  ImageCreationRequest,
  ImageCreationTask,
} from '../../../lib/image-creation-types.ts'
import type { ImageProfile } from '../../../lib/image-creation-capabilities.ts'
import { reserveImagePart } from '../../../lib/image-creation-storage.ts'
import { generateSplit, singleImageRequest, splitProfile, verifyImageOrder } from './image-split.ts'
import { nextLocalId, succeededMessage, upsertImageTask } from './image-creation-ui-helpers.ts'
import type { ImageActionStatus } from './image-creation-ui-types.ts'

type StoreTask = (task: ImageCreationTask) => void
type SetAction = (status: ImageActionStatus) => void

type ImageGenerationBindings = {
  storageScope: string
  workspaceId: string
  projectId: string
  canWrite: boolean
  draft: ImageCreationDraft
  capabilities: readonly ImageProfile[]
  assets: readonly ImageCreationAsset[]
  storeTask: StoreTask
  system: ReturnType<typeof useIcGenerationPrompt>
  setAction: SetAction
  reloadAssets: () => Promise<void>
}

type SubmitSpec = {
  taskId: string
  idempotencyKey: string
  snapshot: ImageCreationRequest
  previousKey?: string
  createdAt?: string
}

function idleWorking(message: string): ImageActionStatus {
  return { state: 'working', code: '', message }
}

function actionForTask(task: ImageCreationTask): ImageActionStatus {
  if (task.status === 'succeeded') {
    return { state: 'success', code: '', message: succeededMessage(task) }
  }
  if (task.status === 'pending') {
    return {
      state: 'pending',
      code: 'IMAGE_PENDING',
      message: '任务已受理，正在异步生成；请查询结果核对实际张数与归档',
    }
  }
  return {
    state: 'error',
    code: task.error?.code ?? 'IMAGE_GENERATION_FAILED',
    message: task.error?.message ?? '图片生成失败，请重试',
  }
}

function rejectedCollectTask(task: ImageCreationTask, error: NonNullable<ImageCreationTask['error']>) {
  return {
    ...task,
    status: 'failed' as const,
    updatedAt: new Date().toISOString(),
    error,
  }
}

function reserveSubmission(bindings: ImageGenerationBindings, spec: SubmitSpec) {
  const configured = !spec.previousKey && bindings.system.value
  if (spec.snapshot.configVersion !== undefined || configured) {
    const createdAt = spec.createdAt ?? new Date().toISOString()
    const reservation: ImageCreationTask = {
      id: spec.taskId,
      idempotencyKey: spec.idempotencyKey,
      snapshot: spec.snapshot,
      createdAt,
      updatedAt: createdAt,
      status: 'uncertain',
      registered: [],
    }
    if (spec.snapshot.split || spec.snapshot.lookupOnly || configured)
      reserveImagePart(
        bindings.storageScope,
        bindings.projectId,
        reservation,
        spec.snapshot.lookupOnly ? undefined : spec.previousKey,
      )
    bindings.storeTask(reservation)
  }
}
async function runSubmit(
  bindings: ImageGenerationBindings,
  spec: SubmitSpec,
  message: string,
): Promise<ImageCreationTask> {
  bindings.setAction(idleWorking(message))
  if (!spec.previousKey) await bindings.system.verify()
  if (spec.snapshot.lookupOnly)
    await verifyImageOrder(bindings.workspaceId, bindings.projectId, spec.snapshot)
  reserveSubmission(bindings, spec)
  const result = await submitImageGeneration({
    workspaceId: bindings.workspaceId,
    projectId: bindings.projectId,
    taskId: spec.taskId,
    idempotencyKey: spec.idempotencyKey,
    snapshot: spec.snapshot,
    ...(spec.createdAt === undefined ? {} : { createdAt: spec.createdAt }),
  })
  bindings.storeTask(result.task)
  if (spec.snapshot.split && !spec.previousKey) return result.task
  bindings.setAction(actionForTask(result.task))
  if (result.task.status === 'succeeded') void bindings.reloadAssets()
  return result.task
}

function blockedStatus(code: string, message: string): ImageActionStatus {
  return { state: 'blocked', code, message }
}

export function createStoreTask(
  setTasks: Dispatch<SetStateAction<ImageCreationTask[]>>,
  setSelectedTaskId: (id: string) => void,
): StoreTask {
  return (task) => {
    setTasks((current) => upsertImageTask(current, task))
    setSelectedTaskId(task.id)
  }
}

function startGenerate(
  bound: ImageGenerationBindings,
  confirm: (request: ImageCreationRequest, version: number) => void,
): Promise<void> | undefined {
  if (bound.canWrite !== true || bound.projectId === '') {
    bound.setAction(blockedStatus('IMAGE_READONLY', '当前账号不可写入该项目，无法派发生成'))
    return undefined
  }
  if (bound.system.value === undefined) {
    bound.setAction(
      blockedStatus('IMAGE_SYSTEM_PROMPT_UNAVAILABLE', bound.system.error ?? '正在读取系统提示词，请稍候'),
    )
    return undefined
  }
  const validation = validateImageCreation(bound.draft, bound.capabilities, bound.assets, bound.system.value)
  if (!validation.ok) {
    bound.setAction(blockedStatus(validation.error.code, validation.error.message))
    return undefined
  }
  const single = splitProfile(bound.capabilities, validation.request.profileKey, validation.request.count)
  if (single) {
    confirm({ ...validation.request, modelId: single.modelId }, single.configVersion)
    return undefined
  }
  const taskId = nextLocalId('task')
  const idempotencyKey = nextLocalId('idem')
  return runSubmit(
    bound,
    { taskId, idempotencyKey, snapshot: singleImageRequest(bound.capabilities, validation.request) },
    '正在经统一模型网关生成图片…',
  )
    .then(() => undefined)
    .catch((e: Error) => bound.setAction(blockedStatus('IMAGE_REQUEST_BLOCKED', e.message)))
}

async function collectTask(bound: ImageGenerationBindings, task: ImageCreationTask): Promise<void> {
  if (bound.canWrite !== true || bound.projectId === '' || !task.invocationId) return
  bound.setAction(idleWorking('正在按请求张数与类型核对实际结果并归档…'))
  const result = await collectImageGeneration({
    workspaceId: bound.workspaceId,
    projectId: bound.projectId,
    task,
  })
  if (!result.ok) {
    const next =
      result.kind === 'rejected' && task.snapshot.configVersion === undefined
        ? rejectedCollectTask(task, result.error)
        : { ...task, updatedAt: new Date().toISOString(), error: result.error }
    bound.storeTask(next)
    bound.setAction({ state: 'error', code: result.error.code, message: result.error.message })
    return
  }
  bound.storeTask(result.task)
  bound.setAction(actionForTask(result.task))
  if (result.task.status === 'succeeded') void bound.reloadAssets()
}

async function lookup(bound: ImageGenerationBindings, task: ImageCreationTask, active: () => boolean) {
  if (!bound.canWrite || !bound.projectId || task.status !== 'uncertain') return
  bound.setAction(idleWorking('正在查询原单…'))
  try {
    const result = await lookupImageTask(bound.workspaceId, bound.projectId, task)
    if (!active()) return
    bound.storeTask(result)
    bound.setAction(actionForTask(result))
    if (result.status === 'succeeded') void bound.reloadAssets()
  } catch (e) {
    if (!active()) return
    bound.setAction(
      blockedStatus('IMAGE_LOOKUP_FAILED', e instanceof Error ? e.message : '查单失败，未提交生成'),
    )
  }
}

async function verifyResume(bound: ImageGenerationBindings, snapshot: ImageCreationRequest, retry: boolean) {
  if (snapshot.lookupOnly || snapshot.configVersion === undefined) return
  bound.setAction(idleWorking('正在复核模型与参考图版本…'))
  const verify = snapshot.split ? verifyImageOrder : verifyEditRetry
  await verify(bound.workspaceId, bound.projectId, snapshot, !retry)
}

async function resume(bound: ImageGenerationBindings, task: ImageCreationTask, retry: boolean) {
  if (!bound.canWrite || !bound.projectId || task.status !== (retry ? 'failed' : 'uncertain')) return
  const { snapshot } = task
  if (snapshot.lookupOnly && !retry) return
  try {
    await verifyResume(bound, snapshot, retry)
    await runSubmit(
      bound,
      resumeSpec(task, retry),
      retry ? '正在使用新幂等键重试生成…' : '正在按原键重发，未受理的请求可能首次计费…',
    )
  } catch (e) {
    bound.setAction(blockedStatus('IMAGE_EDIT_INVALID', e instanceof Error ? e.message : '无法复核版本'))
  }
}

function resumeSpec(task: ImageCreationTask, retry: boolean): SubmitSpec {
  const replace = !retry || task.snapshot.split !== undefined
  return {
    snapshot: task.snapshot,
    taskId: replace ? task.id : nextLocalId('task'),
    idempotencyKey: retry ? nextLocalId('idem') : task.idempotencyKey,
    previousKey: task.idempotencyKey,
    ...(replace ? { createdAt: task.createdAt } : {}),
  }
}

function useSplit(bound: ImageGenerationBindings) {
  const [plan, setPlan] = useState<{ request: ImageCreationRequest; version: number }>()
  const live = useRef('')
  const active = () => live.current === JSON.stringify([bound.workspaceId, bound.projectId])
  const running = useRef(false)
  useEffect(() => {
    live.current = JSON.stringify([bound.workspaceId, bound.projectId])
    return () => {
      live.current = ''
    }
  }, [bound.workspaceId, bound.projectId])
  useEffect(() => {
    setPlan(undefined)
  }, [bound.draft, bound.workspaceId, bound.projectId, bound.capabilities, bound.system.value])
  async function confirm() {
    if (!plan || running.current || !bound.canWrite) return
    running.current = true
    setPlan(undefined)
    bound.setAction(idleWorking('正在复核授权与版本…'))
    try {
      const status = await generateSplit({
        ...bound,
        ...plan,
        active,
        submit: (snapshot, message) =>
          runSubmit(
            bound,
            { taskId: nextLocalId('task'), idempotencyKey: nextLocalId('idem'), snapshot },
            message,
          ),
      })
      if (active()) {
        bound.setAction(status)
        void bound.reloadAssets()
      }
    } finally {
      running.current = false
    }
  }
  return {
    handleRecover: (task: ImageCreationTask, mode: 'lookup' | 'resubmit') =>
      mode === 'resubmit' ? void resume(bound, task, false) : void lookup(bound, task, active),
    splitPlan: plan,
    confirmSplit: confirm,
    cancelSplit: () => setPlan(undefined),
    handleGenerate: () => {
      if (running.current) return
      running.current = true
      const pending = startGenerate(bound, (request, version) => setPlan({ request, version }))
      if (pending === undefined) {
        running.current = false
        return
      }
      void pending.finally(() => {
        running.current = false
      })
    },
  }
}

export function useImageGenerationActions(bindings: Omit<ImageGenerationBindings, 'setAction' | 'system'>) {
  const [action, setAction] = useState<ImageActionStatus>({ state: 'idle', code: '', message: '' })
  const system = useIcGenerationPrompt(bindings.workspaceId, 'image')
  const bound: ImageGenerationBindings = { ...bindings, setAction, system }
  const split = useSplit(bound)
  return {
    action,
    system,
    preview: system.value ? imagePrompt(bindings.draft, system.value) : '',
    async handleEdit(target: EditTarget, edit: ImageEdit) {
      if (!bound.canWrite || target.projectId !== bound.projectId || target.workspaceId !== bound.workspaceId)
        throw new Error('项目不可写')
      setAction(idleWorking('正在登记标记图…'))
      try {
        await system.verify()
        const snapshot = await prepareImageEdit(target, edit, system.value)
        await runSubmit(
          bound,
          {
            taskId: nextLocalId('task'),
            idempotencyKey: nextLocalId('idem'),
            snapshot: singleImageRequest(bound.capabilities, snapshot),
          },
          '正在重绘…',
        )
      } catch (e) {
        setAction(blockedStatus('IMAGE_EDIT_FAILED', e instanceof Error ? e.message : '重绘失败'))
        throw e
      }
    },
    ...split,
    handleCollect: (task: ImageCreationTask) => collectTask(bound, task),
    handleRetry: (task: ImageCreationTask) => void resume(bound, task, true),
  }
}
