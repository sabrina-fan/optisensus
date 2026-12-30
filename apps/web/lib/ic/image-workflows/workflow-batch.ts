import { asRecord } from '../../identity-client.ts'
import { createImageWorkflowRun, previewImageWorkflowRun } from '../../image-workflow-client.ts'
import type { DraftRunItem } from '../../image-workflow-types.ts'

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

function finalPrompt(item: unknown) {
  const value = asRecord(item)?.prompt
  if (typeof value !== 'string' || !value.trim()) throw new Error('最终提示词不完整，请重新预览')
  return value
}

export async function preview(base: string, input: Batch): Promise<Preview> {
  const { previewFingerprint, acceptsPrompt, hasSystemPrompt, items } = await previewImageWorkflowRun(
    base,
    input,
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
  return createImageWorkflowRun(base, input, reviewed?.previewFingerprint)
}
