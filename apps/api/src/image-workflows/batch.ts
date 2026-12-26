import type { ModelParameterFieldView } from '../mp-005-views.js'
import { fail } from './shared.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { ImageWorkflowBindingRecord, ImageWorkflowItemRecord } from './store-records.js'
import type { RunPayload } from './policy.js'
import { parseImageWorkflowTemplate, renderImageWorkflowItem } from './domain.js'
import { parseImageWorkflowConfig } from './config.js'
import { modelContext } from './model.js'
import type { ImageWorkflowTemplate, ImageWorkflowConfig } from './domain.js'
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

type Preparation = {
  gateway: PlatformGatewayService
  runtime: ImageWorkflowRuntime
  binding: ImageWorkflowBindingRecord
  input: RunPayload
  hash: string
  workflow: string
  reviewing: boolean
}

function effectiveTemplate(template: ImageWorkflowTemplate, configured: string) {
  if (!configured || template.systemPrompt?.trim()) return template
  return { ...template, systemPrompt: configured }
}

async function imageSettings(args: Preparation, config: ImageWorkflowConfig) {
  const { client, caller, trace } = modelContext(args.gateway, args.runtime)
  const profiles = await client.listCapabilities(caller, { purpose: 'media.generate' }, trace)
  const profile = profiles.find((entry) => entry.profileKey === config.profileKey)
  const acceptsPrompt = profile?.parameters.prompt?.type === 'string'
  const configured = config.kind === 'image' ? args.workflow.trim() : ''
  if (!args.reviewing && !configured) return { acceptsPrompt, configured }
  if (!profile?.available || !acceptsPrompt || config.kind !== 'image')
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '请选择支持提示词的可用图片模型')
  return {
    acceptsPrompt,
    configured,
    field: profile.parameters.prompt,
    pin: { modelId: profile.modelId, configVersion: profile.configVersion },
  }
}

function validatePrompt(value: unknown, field: ModelParameterFieldView) {
  if (
    typeof value !== 'string' ||
    value.length < (field.minLength ?? 0) ||
    value.length > (field.maxLength ?? Infinity)
  )
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '拼接后的图片提示词不符合模型长度要求')
}

export async function prepareBatch(args: Preparation) {
  const { runtime, binding, input, hash } = args
  const template = parseImageWorkflowTemplate(binding.templateSnapshot)
  const config = parseImageWorkflowConfig(binding.config)
  if (input.items.length === 1 && config.kind !== 'image')
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '单次生成仅支持图片配置')
  const now = new Date().toISOString()
  const series = input.items.some((entry) => entry.seriesPrompt !== undefined)
  const { acceptsPrompt, configured, pin, field } = await imageSettings(args, config)
  const effective = effectiveTemplate(template, configured)
  validateSeries(template.targetCount, series, acceptsPrompt, config.kind, input)
  const copies = !series && config.kind === 'image' ? (config.count ?? 1) : 1
  const entries = input.items.flatMap((entry) => Array.from({ length: copies }, () => entry))
  const frozen = !series && copies === 1 ? binding : { ...binding, config: { ...config, count: 1 } }
  const record = newRunRecord(runtime, frozen, {
    idempotencyKey: input.idempotencyKey,
    requestHash: hash,
    now,
    total: entries.length,
  })
  const run = pin ? { ...record, config: { ...record.config, expectedModel: pin } } : record
  const items: ImageWorkflowItemRecord[] = entries.map((entry, index) => {
    const rendered = renderImageWorkflowItem(
      effective,
      config,
      entry.variables,
      acceptsPrompt,
      entry.seriesPrompt,
    )
    if (field) validatePrompt(rendered.parameters.prompt, field)
    return newItemRecord(runtime, run.id, now, { position: index, label: entry.label, rendered })
  })
  return { run, items }
}
