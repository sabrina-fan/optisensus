import { randomUUID } from 'node:crypto'
import { accessFail, type AccessResult } from '../access-policy.js'
import type { CanvasDocument } from '../canvas/index.js'
import {
  ImageWorkflowError,
  deriveImageWorkflowProgress,
  deriveImageWorkflowStatus,
  type ImageWorkflowConfig,
  type ImageWorkflowRunStatus,
  type RenderedImageWorkflowItem,
} from './domain.js'
import type {
  ImageWorkflowBindingRecord,
  ImageWorkflowInvocationMeta,
  ImageWorkflowItemPatch,
  ImageWorkflowItemRecord,
  ImageWorkflowRunRecord,
  ImageWorkflowScope,
} from './store-records.js'
import type { ImageWorkflowStore } from '../image-workflow-store.js'
import { runView } from './views.js'

export type ImageWorkflowRuntime = {
  readonly scope: ImageWorkflowScope
  readonly cookieHeader: string | undefined
  readonly userId: string
}

export type ImageWorkflowInvocationView = {
  readonly invocationId: string
  readonly status: string
  readonly purpose?: unknown
  readonly profileKey?: unknown
  readonly configVersion?: unknown
  readonly provider?: unknown
  readonly modelId?: unknown
  readonly error?: { readonly code?: unknown } | null
}

export type ImageWorkflowGenerationBody = {
  readonly invocation: ImageWorkflowInvocationView
  readonly generation: unknown
  readonly registered: readonly unknown[]
}

export function parseGenerationBody(result: AccessResult): ImageWorkflowGenerationBody {
  const body = result.body as Partial<ImageWorkflowGenerationBody> | null
  if (
    typeof body !== 'object' ||
    body === null ||
    typeof body.invocation !== 'object' ||
    body.invocation === null ||
    typeof body.invocation.invocationId !== 'string' ||
    typeof body.invocation.status !== 'string'
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  return {
    invocation: body.invocation,
    generation: body.generation ?? null,
    registered: Array.isArray(body.registered) ? body.registered : [],
  }
}

export function invocationMeta(invocation: ImageWorkflowInvocationView): ImageWorkflowInvocationMeta {
  return {
    invocationId: invocation.invocationId,
    status: invocation.status,
    purpose: typeof invocation.purpose === 'string' ? invocation.purpose : 'media.generate',
    profileKey: typeof invocation.profileKey === 'string' ? invocation.profileKey : '',
    configVersion: typeof invocation.configVersion === 'number' ? invocation.configVersion : 1,
    provider: typeof invocation.provider === 'string' ? invocation.provider : '',
    modelId: typeof invocation.modelId === 'string' ? invocation.modelId : '',
  }
}

function terminalInvocation(invocation: ImageWorkflowInvocationView): {
  status: 'succeeded' | 'failed' | 'cancelled' | 'running'
  error: ImageWorkflowItemRecord['error']
} {
  if (invocation.status === 'succeeded') return { status: 'succeeded', error: null }
  if (invocation.status === 'cancelled') {
    return {
      status: 'cancelled',
      error: { code: 'MODEL_INVOCATION_CANCELLED', message: '模型调用已取消' },
    }
  }
  if (invocation.status === 'pending' || invocation.status === 'running') {
    return { status: 'running', error: null }
  }
  const code = typeof invocation.error?.code === 'string' ? invocation.error.code : 'MODEL_INVOCATION_FAILED'
  return { status: 'failed', error: { code, message: '模型调用失败' } }
}

export function invocationPatch(
  body: ImageWorkflowGenerationBody,
  now: string,
  submittedAt: string,
): ImageWorkflowItemPatch {
  const outcome = terminalInvocation(body.invocation)
  return {
    status: outcome.status,
    invocationId: body.invocation.invocationId,
    invocationMeta: invocationMeta(body.invocation),
    result:
      outcome.status === 'succeeded' ? { generation: body.generation, registered: body.registered } : null,
    error: outcome.error,
    submittedAt,
    completedAt: outcome.status === 'running' ? null : now,
    updatedAt: now,
  }
}

export function submissionKey(run: ImageWorkflowRunRecord, item: ImageWorkflowItemRecord): string {
  return `iwf-${run.id}-${item.position}`
}

export function submissionBody(
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
): Record<string, unknown> {
  const config: ImageWorkflowConfig = run.config
  return {
    purpose: 'media.generate',
    profileKey: config.profileKey,
    idempotencyKey: submissionKey(run, item),
    parameters: item.parameters,
    kind: config.kind,
    ...(config.aspectRatio === undefined ? {} : { aspectRatio: config.aspectRatio }),
    ...(config.count === undefined ? {} : { count: config.count }),
    ...(config.references.length === 0
      ? {}
      : { references: config.references.map((reference) => ({ ...reference })) }),
    ...(config.workflow === undefined ? {} : { workflow: { ...config.workflow } }),
  }
}

export function isFinalItem(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

function isTerminalRun(status: ImageWorkflowRunStatus): boolean {
  return status !== 'pending' && status !== 'running'
}

function withBindingMetadata(
  document: CanvasDocument,
  nodeId: string,
  binding: Record<string, string | number>,
): CanvasDocument {
  return {
    ...document,
    nodes: document.nodes.map((node) =>
      node.id === nodeId ? { ...node, metadata: { ...node.metadata, imageWorkflowBinding: binding } } : node,
    ),
  }
}

async function requireRun(
  store: ImageWorkflowStore,
  scope: ImageWorkflowScope,
  runId: string,
): Promise<ImageWorkflowRunRecord> {
  const run = await store.findRun(scope, runId)
  if (!run) throw new ImageWorkflowError('IMAGE_WORKFLOW_RUN_NOT_FOUND', '图片工作流运行不存在或无权访问')
  return run
}

async function requireItem(
  store: ImageWorkflowStore,
  runtime: ImageWorkflowRuntime,
  runId: string,
  itemId: string,
): Promise<ImageWorkflowItemRecord> {
  const items = await store.listItems(runtime.scope, runId)
  const item = items.find((entry) => entry.id === itemId)
  if (!item) throw new ImageWorkflowError('IMAGE_WORKFLOW_ITEM_NOT_FOUND', '图片工作流运行项不存在')
  return item
}

async function summarizeRun(
  store: ImageWorkflowStore,
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
): Promise<{ run: ImageWorkflowRunRecord; items: ImageWorkflowItemRecord[] }> {
  const items = await store.listItems(runtime.scope, run.id)
  const status = deriveImageWorkflowStatus(deriveImageWorkflowProgress(items))
  const now = new Date().toISOString()
  const updated = await store.updateRun(runtime.scope, run.id, {
    status,
    updatedAt: now,
    completedAt: isTerminalRun(status) ? (run.completedAt ?? now) : null,
  })
  return { run: updated ?? run, items }
}

async function replayRun(
  store: ImageWorkflowStore,
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
  hash: string,
  resume: (item: ImageWorkflowItemRecord) => Promise<void>,
): Promise<AccessResult> {
  if (run.requestHash !== hash) {
    throw new ImageWorkflowError('IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT', '幂等键对应不同运行请求')
  }
  const items = await store.listItems(runtime.scope, run.id)
  const pending = items.filter((item) => !isFinalItem(item.status) && item.invocationId === null)
  for (const item of pending) await resume(item)
  const summary =
    pending.length || deriveImageWorkflowStatus(deriveImageWorkflowProgress(items)) !== run.status
      ? await summarizeRun(store, runtime, run)
      : { run, items }
  return { status: 200, body: { status: 'ok', replayed: true, run: runView(summary.run, summary.items) } }
}

function newRunRecord(
  runtime: ImageWorkflowRuntime,
  binding: ImageWorkflowBindingRecord,
  input: {
    readonly idempotencyKey: string
    readonly requestHash: string
    readonly now: string
    readonly total: number
  },
): ImageWorkflowRunRecord {
  return {
    id: `iwr_${randomUUID()}`,
    ...runtime.scope,
    bindingId: binding.id,
    canvasId: binding.canvasId,
    nodeId: binding.nodeId,
    templateId: binding.templateId,
    templateVersion: binding.templateVersion,
    templateName: binding.templateName,
    templateSnapshot: binding.templateSnapshot,
    templateSnapshotHash: binding.templateSnapshotHash,
    config: binding.config,
    canvasBaseVersion: binding.canvasVersion,
    idempotencyKey: input.idempotencyKey,
    requestHash: input.requestHash,
    status: 'pending',
    total: input.total,
    createdByUserId: runtime.userId,
    createdAt: input.now,
    updatedAt: input.now,
    completedAt: null,
  }
}

function newItemRecord(
  runtime: ImageWorkflowRuntime,
  runId: string,
  now: string,
  input: {
    readonly position: number
    readonly label: string | undefined
    readonly rendered: RenderedImageWorkflowItem
  },
): ImageWorkflowItemRecord {
  return {
    id: `iwi_${randomUUID()}`,
    runId,
    ...runtime.scope,
    position: input.position,
    label: input.label ?? `图片 ${input.position + 1}`,
    variables: input.rendered.variables,
    prompt: input.rendered.prompt,
    parameters: input.rendered.parameters,
    status: 'pending',
    invocationId: null,
    invocationMeta: null,
    result: null,
    error: null,
    submittedAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

export { newItemRecord, newRunRecord, replayRun, requireItem, requireRun, summarizeRun, withBindingMetadata }
