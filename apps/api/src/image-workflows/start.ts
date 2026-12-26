import type {
  ImageWorkflowStore,
  ImageWorkflowItemRecord,
  ImageWorkflowRunRecord,
} from '../image-workflow-store.js'
import { canonicalJson, sha256Hex } from '../mp-003-contract.js'
import { prepareBatch } from './batch.js'
import { parseInput } from './error-map.js'
import type { WorkflowModels } from './model.js'
import { parseRunBody, runRequestHash } from './policy.js'
import { submitItem } from './recovery.js'
import { replayRun, summarizeRun, type ImageWorkflowRuntime } from './runtime.js'
import { fail, isRecord } from './shared.js'
import { runView } from './views.js'

type Start = {
  runtime: ImageWorkflowRuntime
  store: ImageWorkflowStore
  models: WorkflowModels
  body: unknown
  preview: boolean
  prompts(): Promise<{ workflow: string }>
  sync(run: ImageWorkflowRunRecord, item: ImageWorkflowItemRecord): Promise<void>
}

function submission(body: unknown) {
  if (!isRecord(body)) fail('INVALID_IMAGE_WORKFLOW_INPUT', '运行参数不合法')
  const { previewFingerprint, ...payload } = body
  if (
    previewFingerprint !== undefined &&
    (typeof previewFingerprint !== 'string' || !/^[a-f0-9]{64}$/u.test(previewFingerprint))
  )
    fail('INVALID_IMAGE_WORKFLOW_INPUT', '预览指纹不合法')
  const input = parseInput(parseRunBody(payload))
  const request = runRequestHash(input)
  const hash = previewFingerprint ? sha256Hex(canonicalJson({ request, previewFingerprint })) : request
  return { input, hash, previewFingerprint }
}

function reviewBatch(
  run: ImageWorkflowRunRecord,
  items: readonly ImageWorkflowItemRecord[],
  acceptsPrompt: boolean,
  hasSystemPrompt: boolean,
) {
  const material = {
    bindingId: run.bindingId,
    template: run.templateSnapshotHash,
    config: run.config,
    parameters: items.map((item) => item.parameters),
  }
  return {
    status: 'ok',
    previewFingerprint: sha256Hex(canonicalJson(material)),
    acceptsPrompt,
    hasSystemPrompt,
    items: items.map((item) => ({
      prompt: typeof item.parameters.prompt === 'string' ? item.parameters.prompt : item.prompt,
      label: item.label,
    })),
  }
}

export async function startBatch(args: Start) {
  const { runtime, store, models, preview } = args
  const { input, hash, previewFingerprint } = submission(args.body)
  const replay = (run: ImageWorkflowRunRecord) => {
    if (preview) fail('IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT', '此请求已经提交，请查看原运行')
    return replayRun(store, runtime, run, hash, (item) => args.sync(run, item))
  }
  const existing = await store.findRunByKey(runtime.scope, input.idempotencyKey)
  if (existing) return replay(existing)
  const binding = await store.findBinding(runtime.scope, input.bindingId)
  if (!binding) fail('IMAGE_WORKFLOW_BINDING_NOT_FOUND', '图片工作流绑定不存在或无权访问')
  const prepared = await prepareBatch({
    gateway: models.gateway,
    runtime,
    binding,
    input,
    hash,
    workflow: (await args.prompts()).workflow,
  })
  const reviewed = reviewBatch(prepared.run, prepared.items, prepared.acceptsPrompt, prepared.hasSystemPrompt)
  if (preview) return { status: 200, body: reviewed }
  if (previewFingerprint && previewFingerprint !== reviewed.previewFingerprint)
    fail('IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT', '提示词或模型已变更，请重新预览')
  const created = await store.createRunWithItems(prepared.run, prepared.items)
  if (!created.created) return replay(created.run)
  for (const item of created.items) await submitItem(models, runtime, store, prepared.run, item)
  const summary = await summarizeRun(store, runtime, prepared.run)
  return { status: 202, body: { status: 'ok', replayed: false, run: runView(summary.run, summary.items) } }
}
