import { creationSignal, checkCreation, rememberModelReceipt } from './book-creation-control.js'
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
  client: Pick<ModelGatewayApi, 'submitInvocation' | 'getInvocation'> &
    Partial<Pick<ModelGatewayApi, 'cancelInvocation'>>
  caller: ModelGatewayCaller
  traceId: string
  purpose: 'book.free' | 'book.ideas'
  input: GatewayTextInput & { resumeInvocationId?: string }
  timeoutMessage: string
  failedMessage: string
}

export type GatewayTextResult = {
  text: string
  invocationId: string
  usage: Record<string, unknown> | null
}

export class FreeInvocationPending extends BookError {
  constructor(readonly invocationId: string) {
    super('BOOK_AI_FAILED', '自由创作结果尚未确认，请稍后在原记录中再次确认查单。')
  }
}

async function queryInvocation(request: GatewayTextRequest, id: string, deadline: number) {
  const remaining = deadline - Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new BookError('BOOK_AI_FAILED', request.timeoutMessage)
  try {
    if (remaining <= 0) throw timeout
    const invocation = await Promise.race([
      request.client.getInvocation(request.caller, id, request.traceId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(timeout), remaining)
      }),
    ])
    if (invocation.invocationId !== id) throw timeout
    return invocation
  } catch (error) {
    if (request.purpose === 'book.free') throw new FreeInvocationPending(id)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function stopModel(request: GatewayTextRequest, id: string) {
  let result: GatewayInvocation | undefined
  try {
    const receipt = await request.client.cancelInvocation?.(request.caller, id, request.traceId)
    if (receipt?.invocationId === id) result = receipt
  } catch {
    // 取消回执丢失时保留原单待核，不能假定免费或换单重投。
  }
  rememberModelReceipt({
    invocationId: id,
    status: result?.status ?? 'unknown',
    usage: result?.usage ?? null,
  })
  checkCreation()
}

async function nextInvocation(request: GatewayTextRequest, id: string, deadline: number, wait: boolean) {
  if (wait && !creationSignal()?.aborted) await delay(100)
  if (creationSignal()?.aborted) await stopModel(request, id)
  try {
    return await queryInvocation(request, id, deadline)
  } catch (error) {
    if (creationSignal()?.aborted) await stopModel(request, id)
    throw error
  }
}

async function waitGatewayInvocation(
  request: GatewayTextRequest,
  id: string,
  submitted?: GatewayInvocation,
): Promise<GatewayInvocation> {
  const deadline = Date.now() + 60_000
  let invocation = submitted
  while (!invocation || invocation.status === 'pending' || invocation.status === 'running') {
    invocation = await nextInvocation(request, id, deadline, Boolean(invocation))
  }
  rememberModelReceipt({ invocationId: id, status: invocation.status, usage: invocation.usage })
  checkCreation()
  if (
    request.purpose === 'book.free' &&
    (invocation.status === 'unknown' || invocation.status === 'interrupted')
  )
    throw new FreeInvocationPending(id)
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
  checkCreation()
  const resume = request.purpose === 'book.free' ? request.input.resumeInvocationId : undefined
  const submitted = resume
    ? undefined
    : await request.client.submitInvocation(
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
  const invocation = await waitGatewayInvocation(
    request,
    resume ?? submitted!.invocation.invocationId,
    submitted?.invocation,
  )
  const text = textOutputOf(invocation, request.failedMessage)
  return {
    text,
    invocationId: invocation.invocationId,
    usage: invocation.usage === null ? null : { ...invocation.usage },
  }
}
