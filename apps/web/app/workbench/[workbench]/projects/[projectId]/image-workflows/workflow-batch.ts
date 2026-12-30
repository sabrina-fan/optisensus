import { asRecord, readJsonRecord, safeErrorMessage } from '../../../../../../lib/identity-client.ts'
import {
  createImageWorkflowRun,
  ImageWorkflowClientError,
} from '../../../../../../lib/image-workflow-client.ts'
import type { DraftRunItem, ImageWorkflowRun } from '../../../../../../lib/image-workflow-types.ts'

export type Batch = {
  bindingId: string
  idempotencyKey: string
  items: DraftRunItem[]
}

export type Preview = {
  input: Batch
  previewFingerprint: string
  prompts: string[]
  acceptsPrompt: boolean
  hasSystemPrompt: boolean
  changed?: boolean
}

export type Options = {
  base: string
  image: boolean
}

function requestBody(input: Batch) {
  const { bindingId, idempotencyKey } = input
  const items = input.items.map(({ label, ...row }) => (label.trim() ? { ...row, label: label.trim() } : row))
  const single = items.length === 1 && items[0]?.seriesPrompt === undefined
  return { bindingId, idempotencyKey, ...(single ? { item: items[0] } : { items }) }
}

async function post(path: string, body: object) {
  const response = await fetch(path, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await readJsonRecord(response)
  if (!response.ok || !data) {
    const code = typeof data?.code === 'string' ? data.code : 'IMAGE_WORKFLOW_REQUEST_FAILED'
    throw new ImageWorkflowClientError(code, safeErrorMessage(data, '图片工作流请求失败'), response.status)
  }
  return data
}

function finalPrompt(item: unknown) {
  const value = asRecord(item)?.prompt
  if (typeof value !== 'string' || !value.trim()) throw new Error('最终提示词不完整，请重新预览')
  return value
}

export async function preview(base: string, input: Batch): Promise<Preview> {
  const { previewFingerprint, acceptsPrompt, hasSystemPrompt, items } = await post(
    base + '/runs/preview',
    requestBody(input),
  )
  if (
    typeof previewFingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(previewFingerprint) ||
    typeof acceptsPrompt !== 'boolean' ||
    typeof hasSystemPrompt !== 'boolean' ||
    !Array.isArray(items) ||
    items.length < input.items.length
  ) {
    throw new Error('未取得完整的最终提示词，请重新预览')
  }
  return {
    input,
    previewFingerprint,
    acceptsPrompt,
    hasSystemPrompt,
    prompts: items.map(finalPrompt),
  }
}

export async function sendBatch(base: string, input: Batch, reviewed: Preview | null) {
  if (!reviewed) return createImageWorkflowRun(base, input)
  const body = { ...requestBody(input), previewFingerprint: reviewed.previewFingerprint }
  const data = await post(base + '/runs', body)
  if (!data.run || typeof data.run !== 'object' || !('runId' in data.run)) throw new Error('运行回执异常')
  return { run: data.run as ImageWorkflowRun, replayed: data.replayed === true }
}
