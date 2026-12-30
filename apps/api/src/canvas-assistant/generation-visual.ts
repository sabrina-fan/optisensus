import { accessFail } from '../access-policy.js'
import type { GeneratedRegistration } from '../model-gateway-generation.js'
import { parseGenerationOutput } from '../mp-005-generation.js'
import type { ModelInvocationView, ModelParameterFieldView } from '../mp-005-views.js'
import { supportsGeneration } from './generation-config.js'
import { assistantFail } from './errors.js'
import type { GenerationInput, GenerationPlan, GenerationExecution } from './generation-types.js'

type Receipt = {
  invocation: ModelInvocationView
  generation: unknown
  registered: GeneratedRegistration[]
}

function completed(body: Receipt, kind: 'image' | 'video', count: number): GenerationExecution {
  const { invocation, registered } = body
  const output = parseGenerationOutput(body.generation, { kind, count })
  if (!output || registered.length !== count) assistantFail('ASSISTANT_INVOCATION_FAILED', '生成归档数量不符')
  const artifacts = output.artifacts.map(({ index, platformVersionId, ...media }) => {
    const record = registered[index]
    if (
      !record?.assetId ||
      record.index !== index ||
      record.version.versionId !== platformVersionId ||
      record.version.sha256 !== media.digest ||
      record.version.byteSize !== media.byteSize ||
      record.version.contentType !== media.mediaType
    )
      assistantFail('ASSISTANT_INVOCATION_FAILED', '生成归档版本不符')
    return { assetId: record.assetId, versionId: platformVersionId, ...media }
  })
  return { status: 'succeeded', taskId: invocation.invocationId, usageId: invocation.usageId, artifacts }
}

function invalid(message: string): never {
  assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', message)
}

function dimensions(size: string | undefined) {
  if (size === undefined) return {}
  const pixels = /^([1-9]\d{0,3})x([1-9]\d{0,3})$/u.exec(size)
  if (!pixels) return size.endsWith('p') ? { resolution: size } : { aspectRatio: size }
  const width = Number(pixels[1]),
    height = Number(pixels[2])
  let a = width,
    b = height
  while (b) [a, b] = [b, a % b]
  return { aspectRatio: width / a + ':' + height / a, resolution: Math.min(width, height) + 'p' }
}

function duration(profile: GenerationInput['profile'], seconds: number) {
  const name = profile.parameters.durationSec ? 'durationSec' : 'duration'
  const field = profile.parameters[name]
  if (!field || !Number.isInteger(seconds) || seconds > 30 || (seconds < 1 && seconds !== -1))
    invalid('视频时长无效')
  if (field.type === 'enum') {
    if (!field.enum?.includes(String(seconds))) invalid('未发布的视频时长')
    return { [name]: String(seconds) }
  }
  return { [name]: durationValue(field, seconds) }
}

function durationValue(field: ModelParameterFieldView, seconds: number) {
  if (seconds === -1 && field.min !== -1) invalid('档案未发布自动时长')
  if (field.type === 'string') return String(seconds)
  if (
    (field.type !== 'integer' && field.type !== 'number') ||
    seconds < (field.min ?? -1) ||
    seconds > (field.max ?? 30)
  )
    invalid('视频时长超出档案')
  return seconds
}

function visualOptions({ profile, args, kind }: GenerationInput) {
  const size = dimensions(args.size)
  const fields = profile.parameters
  const parameters: Record<string, unknown> = { prompt: args.prompt }
  if (size.aspectRatio && fields.aspectRatio?.type === 'enum') parameters.aspectRatio = size.aspectRatio
  if (kind === 'video') {
    if (args.seconds !== undefined) Object.assign(parameters, duration(profile, args.seconds))
    if (args.generateAudio !== undefined) {
      if (fields.generateAudio?.type !== 'boolean') invalid('模型未发布声音选项')
      parameters.generateAudio = args.generateAudio
    }
  }
  return { ...size, parameters }
}

function generationCount({ args, kind }: GenerationInput, max: number) {
  const count = args.count ?? 1
  if (count > 10) invalid('一次最多生成 10 张图片，不能截断或拆单')
  if (!Number.isInteger(count) || count < 1 || count > max || (kind === 'video' && count !== 1))
    invalid('生成数量超出档案')
  return count
}

type Published = NonNullable<GenerationInput['profile']['generation']>

function validateReferences(input: GenerationInput, config: Published) {
  const { req, kind } = input
  if (req.name === 'edit_image' && !input.references.length) invalid('编辑图片需要图片来源')
  if (
    input.references.length > config.maxReferences ||
    input.references.some(
      ({ role }) => !config.referenceRoles.includes(role) || (kind === 'image' && role !== 'reference'),
    )
  )
    invalid('模型不支持该引用组合')
}

export function submission(input: GenerationInput) {
  const { kind, profile, req } = input
  if (kind === 'audio') invalid('不支持的媒体类型')
  const config = profile.generation
  if (!config || !supportsGeneration(profile, kind)) invalid('模型未发布该生成能力')
  const count = generationCount(input, config.maxCount)
  validateReferences(input, config)
  const options = visualOptions(input)
  if (options.aspectRatio !== undefined && !config.aspectRatios.includes(options.aspectRatio))
    invalid('未发布的画面比例')
  if (
    options.resolution === undefined
      ? config.resolutions.length > 0
      : !config.resolutions.includes(options.resolution)
  )
    invalid('请选择已发布的分辨率')
  return {
    kind,
    count,
    purpose: profile.purpose,
    profileKey: profile.profileKey,
    expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
    ...options,
    references: input.references.map(({ role, assetId, versionId }) => ({ role, assetId, versionId })),
    idempotencyKey: req.key,
  } as const
}

async function videoReceipt(req: GenerationInput['req'], body: ReturnType<typeof submission>) {
  const api = req.services.videoOrders
  if (req.recovering || !req.options.confirmation) {
    const receipt = await api.resume(req.route, body.purpose, body.idempotencyKey)
    if (receipt) return receipt
  }
  const { confirmation } = req.options
  if (typeof confirmation !== 'string' || !confirmation)
    accessFail('PRICE_CHANGED', '请先核对并确认视频费用', 409, 'video_confirmation_required')
  return api.submit(req.route, { ...body, confirmation })
}

export async function prepareVisual(input: GenerationInput): Promise<GenerationPlan> {
  const { req, models } = input
  const body = submission(input)
  const { kind, count } = body
  await models.preflightProjectGeneration(req.route, body)
  function checkOrder(order: ModelInvocationView | null, taskId?: string): ModelInvocationView {
    if (
      !order ||
      !order.invocationId ||
      (taskId !== undefined && order.invocationId !== taskId) ||
      order.purpose !== body.purpose ||
      order.profileKey !== body.profileKey ||
      order.configVersion !== body.expectedModel.configVersion ||
      order.modelId !== body.expectedModel.modelId
    )
      assistantFail('ASSISTANT_INVOCATION_FAILED', '无法核对原生成订单')
    return order
  }
  async function recover(): Promise<Receipt> {
    const invocation = checkOrder(
      await models.recoverOrder(req.route, true, {
        userId: req.scope.userId,
        operation: body.purpose,
        profileKey: body.profileKey,
        idempotencyKey: body.idempotencyKey,
        invocationId: null,
      }),
    )
    if (invocation.status === 'failed' || invocation.status === 'cancelled')
      return { invocation, registered: [], generation: null }
    // Lookup by key proves identity. Reading that order by ID advances asynchronous providers.
    const collected = await models.collectGeneratedArtifacts(req.route, invocation.invocationId, {
      kind,
      count: String(count),
    })
    const receipt = collected.body as Receipt
    const current = checkOrder(receipt.invocation, invocation.invocationId)
    if (
      (invocation.usageId && current.usageId !== invocation.usageId) ||
      (invocation.status === 'succeeded' && current.status !== 'succeeded')
    )
      assistantFail('ASSISTANT_INVOCATION_FAILED', '原生成订单用量或状态不符')
    return receipt
  }
  return async () => {
    const receipt =
      kind === 'video'
        ? await videoReceipt(req, body)
        : req.recovering
          ? await recover()
          : ((await models.generateProjectArtifacts(req.route, body)).body as Receipt)
    const order = checkOrder(receipt.invocation)
    if (order.status === 'succeeded') return completed(receipt, kind, count)
    const ids = { taskId: order.invocationId, usageId: order.usageId, artifacts: [] }
    if (order.status === 'failed' || order.status === 'cancelled')
      return { ...ids, status: order.status, ...(order.error && { code: order.error.code }) }
    return { ...ids, status: 'pending' }
  }
}
