import { validateSelectionParameters } from './model-selection.js'
import type { ModelCapabilityView, ModelInvocationView } from './mp-005-views.js'
import { BookError } from './books/errors.js'
import { parseAnalysis, type Completion } from './books/studio-reference.js'
import type { StudioDraft } from './books/studio.js'
import { sha256Hex, canonicalJson } from './mp-003-contract.js'
import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { platformTraceId } from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'

export class TerminalLayoutFailure extends BookError {
  constructor() {
    super('BOOK_AI_FAILED', '视觉模型未能完成规划，请重试。')
  }
}

const purpose = 'book.layout'
export async function layoutCompletion(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  bookId: string,
  draft: StudioDraft,
) {
  const context = { ...scope, projectId: draft.referenceProjectId ?? '' }
  const trace = platformTraceId(currentTraceId())
  const { profile, parameters } = await selectedProfile(runtime, context, trace)
  const snapshot = selectedIdentity(profile, parameters)
  const identity = [
    scope.workspaceId,
    scope.ownerNamespace,
    scope.userId,
    context.projectId,
    bookId,
    draft.id,
    draft.revision,
    draft.referenceVideo,
    snapshot,
  ]
  const client = runtime.gateway.forModel(context, scope.userId)
  const caller = runtime.callerOf(scope)
  const binding = sha256Hex(canonicalJson(identity))
  const complete: Completion = async (system, content) => {
    const input = {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    }
    const digest = sha256Hex(canonicalJson([binding, input, draft.layoutAttempts?.[sha256Hex(system)] ?? 0]))
    const request = {
      purpose,
      profileKey: profile.profileKey,
      expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
      idempotencyKey: 'book-layout-' + digest,
      parameters,
      input,
    }
    const active = await selectedProfile(runtime, context, trace)
    if (selectedIdentity(active.profile, active.parameters) !== snapshot)
      throw new BookError('BOOK_AI_FAILED', '模型档案、版本或参数已变化，请重新保存参考。')
    const submitted = await submitGenerationWithLookup(client, caller, request, trace)
    let result = submitted.invocation
    const deadline = Date.now() + 60000
    while ((result.status === 'pending' || result.status === 'running') && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250))
      result = await client.getInvocation(caller, result.invocationId, trace)
    }
    return modelOutput(result, profile, sha256Hex(canonicalJson(input)))
  }
  return { complete, binding }
}
function modelOutput(result: ModelInvocationView, profile: ModelCapabilityView, inputDigest: string) {
  if (
    result.inputDigest !== inputDigest ||
    result.modelId !== profile.modelId ||
    result.provider !== profile.provider ||
    result.configVersion !== profile.configVersion ||
    result.profileKey !== profile.profileKey ||
    result.purpose !== purpose
  )
    throw new BookError('BOOK_AI_FAILED', '排版模型或请求与回执不一致，请检查工作区模型版本。')
  if (result.status === 'failed' || result.status === 'cancelled') throw new TerminalLayoutFailure()
  if (result.status !== 'succeeded') {
    throw new BookError('BOOK_AI_FAILED', '视觉规划未完成或配置已变化，请重新生成排版。')
  }
  return readText(result.output)
}
function readText(output: unknown) {
  if (!output || typeof output !== 'object' || !('text' in output) || typeof output.text !== 'string')
    throw new BookError('BOOK_AI_INVALID_OUTPUT', '视觉模型未返回有效内容。')
  return parseAnalysis(output.text)
}

function selectedIdentity(profile: ModelCapabilityView, parameters: Record<string, unknown>) {
  return canonicalJson([
    profile.purpose,
    profile.profileKey,
    profile.modelId,
    profile.configVersion,
    profile.provider,
    parameters,
  ])
}
function supportsVision(p: ModelCapabilityView) {
  return (
    p.provider === 'bailian' &&
    p.capabilities.includes('text.generate') &&
    p.capabilities.includes('vision.analyze')
  )
}
function layoutProfile(profiles: ModelCapabilityView[], key: string) {
  const matching = profiles.filter((p) => p.purpose === purpose && p.profileKey === key)
  const profile = matching.length === 1 ? matching[0] : undefined
  if (
    !profile?.available ||
    !supportsVision(profile) ||
    profile.unavailableReason !== null ||
    !profile.authorization.authorized ||
    profile.authorization.state !== 'active' ||
    (profile.authorization.expiresAt !== null && !(Date.parse(profile.authorization.expiresAt) > Date.now()))
  ) {
    throw new BookError(
      'BOOK_AI_FAILED',
      '请在工作区模型设置中选择已授权的百炼 book.layout 档案，需同时支持 text.generate 和 vision.analyze。',
    )
  }
  return profile
}

async function selectedProfile(
  runtime: BookStudioRuntime,
  context: ServiceScope & { projectId: string },
  trace: string,
) {
  const profiles = await runtime.gateway.listCapabilities(context, context.userId, { purpose }, trace)
  const selection = await runtime.selections.selectedFor(context, purpose)
  const profile = layoutProfile(profiles, selection?.profileKey ?? 'book-layout-default')
  const parameters = validateSelectionParameters(profile, selection?.defaultParameters ?? {})
  if (!parameters) throw new BookError('BOOK_AI_FAILED', '视觉模型参数与当前档案不兼容。')
  return { profile, parameters }
}
