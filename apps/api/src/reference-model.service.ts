import { Inject, Injectable } from '@nestjs/common'
import { IdentityService } from './identity.service.js'
import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { ModelGatewayClient, type ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelInvocationInput } from './mp-005-contract.js'
import { platformTraceId } from './mp-005-contract.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { currentTraceId } from './observability-context.js'
import { resolveApiConfig } from './platform-readiness.js'
import { parseModelProposalOutput } from './reference-proposals/content.js'
import { modelIdempotencyKey } from './reference-proposals/policy.js'
import { ReferenceError } from './reference-proposals/errors.js'
import { STYLE_PROPOSAL_SCHEMA } from './reference-proposals/layouts.js'
import type {
  ModelInvocationTrace,
  ProposalContent,
  ReferenceAnalysisRecord,
  ReferenceScope,
} from './reference-proposals/types.js'

const PURPOSE = 'style.propose'
const TERMINAL_WAIT_MS = 20_000
const POLL_MS = 50

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function modelMessages(analysis: ReferenceAnalysisRecord): Record<string, unknown>[] {
  const frames = analysis.frames.map((frame) => ({
    frameIndex: frame.index,
    fraction: frame.fraction,
    requestedSeconds: frame.requestedSeconds,
    actualSeconds: frame.actualSeconds,
    width: frame.output.width,
    height: frame.output.height,
    sha256: frame.output.sha256,
  }))
  const brief = {
    reference: {
      assetId: analysis.source.assetId,
      versionId: analysis.source.versionId,
      fileName: analysis.source.fileName,
      name: analysis.source.name,
      durationSeconds: analysis.source.durationSeconds,
      interval: analysis.interval,
      width: analysis.probe.width,
      height: analysis.probe.height,
    },
    frames,
  }
  return [
    {
      role: 'system',
      content: '你是短视频视觉风格研究助手。根据参考片区间与关键帧摘要，输出可追溯的风格提案。',
    },
    {
      role: 'user',
      content: `请基于以下合成参考分析素材生成风格提案，citations 必须引用提供的 frameIndex：\n${JSON.stringify(brief)}`,
    },
  ]
}

function isTerminal(invocation: ModelInvocationView): boolean {
  const status = invocation.status
  return status !== 'pending' && status !== 'running'
}

async function waitTerminal(
  client: ModelGatewayClient,
  caller: ModelGatewayCaller,
  key: string,
  traceId: string,
  initial: ModelInvocationView,
): Promise<ModelInvocationView> {
  let current = initial
  const deadline = Date.now() + TERMINAL_WAIT_MS
  while (!isTerminal(current)) {
    if (Date.now() >= deadline) {
      throw new ReferenceError('CY_REFERENCE_MODEL_FAILED', '风格提案模型调用超时')
    }
    await sleep(POLL_MS)
    try {
      current = await client.lookupInvocation(caller, key, traceId)
    } catch {
      if (Date.now() >= deadline) {
        throw new ReferenceError('CY_REFERENCE_MODEL_FAILED', '风格提案模型调用状态不可用')
      }
    }
  }
  return current
}

function invocationError(invocation: ModelInvocationView): ReferenceError {
  if (invocation.error?.code === 'MODEL_STRUCTURED_OUTPUT_INVALID') {
    return new ReferenceError('CY_REFERENCE_MODEL_OUTPUT_INVALID', '模型输出不符合风格提案结构')
  }
  const code = invocation.error?.code ?? invocation.status
  return new ReferenceError('CY_REFERENCE_MODEL_FAILED', `风格提案模型调用失败：${code}`)
}

function invocationTrace(
  invocation: ModelInvocationView,
  parameters: Record<string, unknown>,
  replayed: boolean,
): ModelInvocationTrace {
  return {
    status: invocation.status,
    invocationId: invocation.invocationId,
    purpose: invocation.purpose,
    profileKey: invocation.profileKey,
    configVersion: invocation.configVersion,
    provider: invocation.provider,
    modelId: invocation.modelId,
    parameters,
    inputDigest: invocation.inputDigest,
    providerRequestId: invocation.providerRequestId,
    usage: invocation.usage,
    error: invocation.error,
    replayed,
    createdAt: invocation.createdAt,
    updatedAt: invocation.updatedAt,
    completedAt: invocation.completedAt,
  }
}

@Injectable()
export class ReferenceModelService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private client(): ModelGatewayClient {
    return new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  async propose(input: {
    scope: ReferenceScope
    userId: string
    profileKey: string
    parameters: Record<string, unknown>
    requestKey: string
    analysis: ReferenceAnalysisRecord
  }): Promise<{ invocation: ModelInvocationTrace; content: ProposalContent }> {
    const client = this.client()
    const caller: ModelGatewayCaller = {
      ownerNamespace: input.scope.ownerNamespace,
      actorId: input.userId,
    }
    const key = modelIdempotencyKey(input.scope, input.requestKey)
    const traceId = platformTraceId(currentTraceId())
    const request: ModelInvocationInput = {
      purpose: PURPOSE,
      profileKey: input.profileKey,
      idempotencyKey: key,
      parameters: input.parameters,
      input: {
        messages: modelMessages(input.analysis),
        responseFormat: { type: 'json_schema', name: 'cy_style_proposal', schema: STYLE_PROPOSAL_SCHEMA },
      },
    }
    const submitted = await submitGenerationWithLookup(client, caller, request, traceId)
    const invocation = await waitTerminal(client, caller, key, traceId, submitted.invocation)
    if (invocation.status !== 'succeeded') throw invocationError(invocation)
    const content = parseModelProposalOutput(invocation.output, input.analysis.frames.length)
    if (content === undefined) {
      throw new ReferenceError('CY_REFERENCE_MODEL_OUTPUT_INVALID', '模型输出不符合风格提案结构')
    }
    return {
      invocation: invocationTrace(invocation, input.parameters, submitted.replayed),
      content,
    }
  }
}
