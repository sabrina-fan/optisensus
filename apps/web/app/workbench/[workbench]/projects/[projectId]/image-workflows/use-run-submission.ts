import { ImageWorkflowClientError } from '../../../../../../lib/image-workflow-client.ts'
import type {
  DraftRunItem,
  ImageWorkflowBinding,
  ImageWorkflowRun,
} from '../../../../../../lib/image-workflow-types.ts'
import type { ActionDeps, ImageWorkflowUiState, Retry } from './workspace-types.ts'
import { newIdempotencyKey, defaultDraftItems } from './image-format.ts'
import { sendBatch, useWorkflowPreview } from './workflow-preview.ts'

type ResultPatch = (
  state: ImageWorkflowUiState,
  run: ImageWorkflowRun,
  notice: string,
) => Partial<ImageWorkflowUiState>
type Submission = ActionDeps & {
  binding: ImageWorkflowBinding | null
  runPatch: ResultPatch
  preview: ReturnType<typeof useWorkflowPreview>
}

async function submitBatch(
  deps: Submission,
  items: DraftRunItem[],
  idempotencyKey: string,
  remaining?: DraftRunItem[],
) {
  const binding = deps.binding
  if (!deps.canWrite || !binding || deps.state.retry) return
  const input = { bindingId: binding.bindingId, idempotencyKey, items }
  const reviewed = await deps.preview.review(input)
  if (reviewed === undefined) return
  await dispatchBatch(deps, { input, reviewed, remaining })
}

function uncertain(error: unknown) {
  return !(error instanceof ImageWorkflowClientError) || error.status >= 500 || error.status < 400
}

function stalePreview(error: unknown) {
  return error instanceof ImageWorkflowClientError && error.code === 'IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT'
}

async function dispatchBatch({ base, state, patch, preview, runPatch }: Submission, attempt: Retry) {
  const { input, reviewed, remaining } = attempt
  const draftItems = input.items
  let result
  try {
    result = await sendBatch(base, input, reviewed)
  } catch (error) {
    if (reviewed && !state.retry && stalePreview(error)) {
      await preview.refresh(input)
      return
    }
    if (uncertain(error)) patch({ retry: attempt })
    throw error
  }
  const notice = result.replayed ? '已按幂等键重放已有运行' : '运行已提交'
  patch({
    ...runPatch(state, result.run, notice),
    retry: null,
    idempotencyKey: newIdempotencyKey(),
    ...(draftItems[0]?.seriesPrompt === undefined
      ? {}
      : { draftItems: remaining ?? defaultDraftItems(state.templateDetail) }),
  })
}

function useBatchPreview(input: ActionDeps, binding: ImageWorkflowBinding | null) {
  const { state } = input
  return useWorkflowPreview(
    { base: input.base, image: binding?.config.kind === 'image' },
    { bindingId: binding?.bindingId ?? '', items: state.draftItems, idempotencyKey: state.idempotencyKey },
    input.canWrite && !state.busy && !state.retry && canPreviewDrafts(state),
  )
}

function canPreviewDrafts(state: ImageWorkflowUiState) {
  const snapshot = state.templateDetail?.snapshot
  if (!snapshot) return false
  if (state.draftItems[0]?.seriesPrompt !== undefined)
    return state.draftItems.every((item) => item.seriesPrompt?.trim())
  return (
    snapshot.targetCount === undefined &&
    state.draftItems.every((row) =>
      snapshot.variables.every((v) => !v.required || row.variables[v.key]?.trim()),
    )
  )
}

export function useRunSubmission(
  input: ActionDeps,
  binding: ImageWorkflowBinding | null,
  runPatch: ResultPatch,
) {
  const { state, runTask, patch } = input
  const preview = useBatchPreview(input, binding)
  const deps = { ...input, binding, runPatch, preview }
  return {
    preview: preview.current,
    checking: preview.checking,
    previewError: preview.error,
    replay() {
      const retry = state.retry
      if (input.canWrite && retry) void runTask('run', () => dispatchBatch(deps, retry))
    },
    submitDraft(index: number) {
      const selected = state.draftItems[index]
      if (!selected?.seriesPrompt || state.draftItems.length < 2) return
      const remaining = state.draftItems.filter((_, i) => i !== index)
      void runTask('run', () => submitBatch(deps, [selected], state.idempotencyKey, remaining))
    },
    submitRun: () => void runTask('run', () => submitBatch(deps, state.draftItems, state.idempotencyKey)),
    async submitSeries(draftItems: DraftRunItem[], planningKey: string) {
      const idempotencyKey = planningKey + '-series'
      patch({ draftItems, idempotencyKey })
      await submitBatch(deps, draftItems, idempotencyKey)
    },
  }
}
