import {
  jmGenerationErrorInfo,
  remakeJmGeneration,
  replaceJmGeneration,
  submitJmGeneration,
} from './jm-generation-client.ts'
import type { JmGenerationMode, JmGenerationSubmitResult, JmRemakePreview } from './jm-generation-types.ts'
import type { JmTaskBudgetMutationResult } from './narration-budget-types.ts'
import { segmentIssue } from './narration-segment-budget.ts'
import type { JmTask } from './narration-types.ts'

export async function submitQuotedNarrationGeneration(
  { workspaceId, projectId }: { workspaceId: string; projectId: string },
  task: JmTask,
  segmentIndex: number,
  quote: JmTaskBudgetMutationResult | undefined,
  storage: Storage = sessionStorage,
): Promise<JmGenerationSubmitResult> {
  const row = quote?.budget.rows.find((item) => item.index === segmentIndex)
  if (!quote || quote.task.id !== task.id || quote.task.version !== task.version || !row)
    throw new Error('任务已变更，请刷新报价后再提交')
  const issue = segmentIssue(quote.budget, row)
  if (issue) throw new Error(issue)
  const slot = ['studio', task.id, task.version, segmentIndex].join('-')
  const keys = {
    get: () => storage.getItem(slot),
    set: (_key: string, value: string) => storage.setItem(slot, value),
    delete: () => storage.removeItem(slot),
  }
  return submitNarrationGeneration(
    { workspaceId, projectId, taskId: task.id, task, keys, generationVersion: 0 },
    'generate',
    segmentIndex,
    row.price_version,
  )
}

type GenerationTarget = {
  workspaceId: string
  projectId: string
  taskId: string
  task: Pick<JmTask, 'version' | 'round_key'> | null
  generationVersion: number
  keys: {
    get(key: string): string | null | undefined
    set(key: string, value: string): void
    delete(key: string): void
  }
}

type Mode = JmGenerationMode | 'remake'

function retrySlot(target: GenerationTarget, mode: Mode, segmentIndex: number): string {
  const { workspaceId, projectId, taskId, task } = target
  return [workspaceId, projectId, taskId, task?.round_key ?? '', mode, segmentIndex].join('\0')
}

function newKey(): string {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `web-gen:${id}`
}

async function trackedRequest(
  target: GenerationTarget,
  mode: Mode,
  segmentIndex: number,
  send: (idempotencyKey: string) => Promise<JmGenerationSubmitResult>,
) {
  if (!Number.isSafeInteger(segmentIndex) || segmentIndex < 1) throw new RangeError('段号须从 1 开始')
  const { keys } = target
  const slot = retrySlot(target, mode, segmentIndex)
  const key = keys.get(slot) ?? newKey()
  keys.set(slot, key)
  let release = true
  try {
    return await send(key)
  } catch (error) {
    release = jmGenerationErrorInfo(error).status !== 0
    throw error
  } finally {
    if (release && keys.get(slot) === key) keys.delete(slot)
  }
}

export function submitNarrationGeneration(
  target: GenerationTarget,
  mode: JmGenerationMode,
  segmentIndex: number,
  priceVersion?: string | number | null,
) {
  const { workspaceId, projectId, taskId, task, generationVersion } = target
  const request = mode === 'generate' ? submitJmGeneration : replaceJmGeneration
  const expectedPriceVersion = String(priceVersion ?? '')
  return trackedRequest(target, mode, segmentIndex, (idempotencyKey) =>
    request(workspaceId, projectId, taskId, {
      segmentIndex,
      expectedVersion: Math.max(generationVersion, task?.version ?? 0, 1),
      ...(expectedPriceVersion ? { expectedPriceVersion } : {}),
      idempotencyKey,
    }),
  )
}

export function remakeNarrationGeneration(target: GenerationTarget, preview: JmRemakePreview) {
  return trackedRequest(target, 'remake', preview.segmentIndex, (idempotencyKey) =>
    remakeJmGeneration(target.workspaceId, target.projectId, target.taskId, {
      segmentIndex: preview.segmentIndex,
      expectedVersion: preview.taskVersion,
      previewSignature: preview.previewSignature,
      idempotencyKey,
    }),
  )
}

export function cancelNarrationRemake(target: GenerationTarget, segmentIndex: number) {
  target.keys.delete(retrySlot(target, 'remake', segmentIndex))
}
