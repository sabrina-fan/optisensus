import { remakeJmGeneration, replaceJmGeneration, submitJmGeneration } from './jm-generation-client.ts'
import type { JmGenerationMode, JmGenerationSubmitResult, JmRemakePreview } from './jm-generation-types.ts'
import type { JmTaskBudgetMutationResult } from './narration-budget-types.ts'
import {
  cancelRemakeKey,
  generationKeys,
  trackedRequest,
  type GenerationTarget,
} from './narration-generation-retry.ts'
import { segmentIssue } from './narration-segment-budget.ts'
import type { JmTask } from './narration-types.ts'

export { generationKeys }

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
  return submitNarrationGeneration(
    { workspaceId, projectId, taskId: task.id, task, keys: generationKeys(storage), generationVersion: 0 },
    'generate',
    segmentIndex,
    row.price_version,
  )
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
  const expectedVersion = Math.max(generationVersion, task?.version ?? 0, 1)
  return trackedRequest(
    target,
    { mode, segmentIndex, version: expectedVersion, signature: expectedPriceVersion },
    (idempotencyKey) =>
      request(workspaceId, projectId, taskId, {
        segmentIndex,
        expectedVersion,
        ...(expectedPriceVersion ? { expectedPriceVersion } : {}),
        idempotencyKey,
      }),
  )
}

export function remakeNarrationGeneration(target: GenerationTarget, preview: JmRemakePreview) {
  if (!preview.eligible || preview.taskId !== target.taskId)
    return Promise.reject(new Error('请重新预览后确认重做'))
  return trackedRequest(
    target,
    {
      mode: 'remake',
      segmentIndex: preview.segmentIndex,
      version: preview.taskVersion,
      signature: preview.previewSignature,
    },
    (idempotencyKey) =>
      remakeJmGeneration(target.workspaceId, target.projectId, target.taskId, {
        segmentIndex: preview.segmentIndex,
        expectedVersion: preview.taskVersion,
        previewSignature: preview.previewSignature,
        idempotencyKey,
      }),
  )
}

export function cancelNarrationRemake(target: GenerationTarget, segmentIndex: number) {
  cancelRemakeKey(target, segmentIndex)
}
