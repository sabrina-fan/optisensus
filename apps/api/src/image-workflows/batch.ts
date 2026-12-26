import { fail } from './shared.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { ImageWorkflowBindingRecord, ImageWorkflowItemRecord } from './store-records.js'
import type { RunPayload } from './policy.js'
import { parseImageWorkflowTemplate, renderImageWorkflowItem } from './domain.js'
import { parseImageWorkflowConfig } from './config.js'
import { supportsPrompt } from './recovery.js'
import { type ImageWorkflowRuntime, newItemRecord, newRunRecord } from './runtime.js'

function validateSeries(
  targetCount: number | undefined,
  series: boolean,
  acceptsPrompt: boolean,
  kind: string,
  input: RunPayload,
) {
  if (targetCount !== undefined && !series)
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '系列模板需要先规划并审核提示词')
  if (series && (!acceptsPrompt || kind !== 'image' || input.items.some((entry) => !entry.seriesPrompt)))
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '系列需要支持提示词的图片模型和完整草稿')
}

export async function prepareBatch(
  gateway: PlatformGatewayService,
  runtime: ImageWorkflowRuntime,
  binding: ImageWorkflowBindingRecord,
  input: RunPayload,
  hash: string,
) {
  const template = parseImageWorkflowTemplate(binding.templateSnapshot)
  const config = parseImageWorkflowConfig(binding.config)
  if (input.items.length === 1 && config.kind !== 'image')
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '单次生成仅支持图片配置')
  const now = new Date().toISOString()
  const series = input.items.some((entry) => entry.seriesPrompt !== undefined)
  const acceptsPrompt = await supportsPrompt(gateway, runtime, config.profileKey)
  validateSeries(template.targetCount, series, acceptsPrompt, config.kind, input)
  const copies = !series && config.kind === 'image' ? (config.count ?? 1) : 1
  const entries = input.items.flatMap((entry) => Array.from({ length: copies }, () => entry))
  const frozen = !series && copies === 1 ? binding : { ...binding, config: { ...config, count: 1 } }
  const run = newRunRecord(runtime, frozen, {
    idempotencyKey: input.idempotencyKey,
    requestHash: hash,
    now,
    total: entries.length,
  })
  const items: ImageWorkflowItemRecord[] = entries.map((entry, index) => {
    const rendered = renderImageWorkflowItem(
      template,
      config,
      entry.variables,
      acceptsPrompt,
      entry.seriesPrompt,
    )
    return newItemRecord(runtime, run.id, now, { position: index, label: entry.label, rendered })
  })
  return { run, items }
}
