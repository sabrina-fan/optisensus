import type { ModelInvocationInput } from './mp-005-contract.js'
import { BookError } from './books/errors.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelGatewayApi } from './platform-gateway.service.js'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type GatewayInvocation = Awaited<ReturnType<ModelGatewayApi['getInvocation']>>

export type GatewayTextInput = Pick<ModelInvocationInput, 'expectedModel'> & {
  profileKey: string
  idempotencyKey: string
  parameters: Record<string, unknown>
  input: Record<string, unknown>
}

type GatewayTextRequest = {
  client: Pick<ModelGatewayApi, 'submitInvocation' | 'getInvocation'>
  caller: ModelGatewayCaller
  traceId: string
  purpose: 'book.free' | 'book.ideas'
  input: GatewayTextInput
  timeoutMessage: string
  failedMessage: string
}

export type GatewayTextResult = {
  text: string
  invocationId: string
  usage: Record<string, unknown> | null
}

async function waitGatewayInvocation(
  request: GatewayTextRequest,
  submitted: GatewayInvocation,
): Promise<GatewayInvocation> {
  const deadline = Date.now() + 60_000
  let invocation = submitted
  while (invocation.status === 'pending' || invocation.status === 'running') {
    if (Date.now() >= deadline) throw new BookError('BOOK_AI_FAILED', request.timeoutMessage)
    await delay(100)
    invocation = await request.client.getInvocation(request.caller, invocation.invocationId, request.traceId)
  }
  return invocation
}

function textOutputOf(invocation: GatewayInvocation, failedMessage: string): string {
  const invalidStatus = invocation.status !== 'succeeded'
  const invalidOutput =
    typeof invocation.output !== 'object' || invocation.output === null || Array.isArray(invocation.output)
  if (invalidStatus || invalidOutput) throw new BookError('BOOK_AI_FAILED', failedMessage)
  const output = invocation.output as Record<string, unknown>
  if (typeof output.text !== 'string') {
    throw new BookError('BOOK_AI_INVALID_OUTPUT', 'AI 返回的稿件格式不符合要求，请重试。')
  }
  return output.text
}

export async function generateGatewayText(request: GatewayTextRequest): Promise<GatewayTextResult> {
  const submitted = await request.client.submitInvocation(
    request.caller,
    {
      ...(request.input.expectedModel && { expectedModel: request.input.expectedModel }),
      purpose: request.purpose,
      profileKey: request.input.profileKey,
      idempotencyKey: request.input.idempotencyKey,
      parameters: request.input.parameters,
      input: request.input.input,
    },
    request.traceId,
  )
  const invocation = await waitGatewayInvocation(request, submitted.invocation)
  const text = textOutputOf(invocation, request.failedMessage)
  return {
    text,
    invocationId: invocation.invocationId,
    usage: invocation.usage === null ? null : { ...invocation.usage },
  }
}
