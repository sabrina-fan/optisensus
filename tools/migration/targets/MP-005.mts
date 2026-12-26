import { runAdapter } from '../adapter.mts'

const { parseInvocationSubmitResponse } = await import('../../../apps/api/src/mp-005-views.ts')
const { readPlatformModelStream, ModelStreamProtocolError } =
  await import('../../../apps/api/src/mp-005-stream.ts')

const { parseInvocationBody, parseStreamingInvocationBody } =
  await import('../../../apps/api/src/mp-005-contract.ts')
type Input = { request: unknown } | { status: number; body: unknown } | { parts: string[] }

await runAdapter(async (input: Input) => {
  if ('request' in input)
    return {
      regular: parseInvocationBody(input.request) !== undefined,
      streaming: parseStreamingInvocationBody(input.request) !== undefined,
    }
  if ('body' in input) {
    const result = parseInvocationSubmitResponse(input.body, input.status)
    if (!result) return null
    const { invocationId, configVersion, providerRequestId, usageId, usage, output } = result.invocation
    return {
      replayed: result.replayed,
      id: invocationId,
      version: configVersion,
      request: providerRequestId,
      usageId,
      usage,
      output,
    }
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder()
      for (const part of input.parts) controller.enqueue(encoder.encode(part))
      controller.close()
    },
  })
  const events = []
  try {
    for await (const event of readPlatformModelStream(body)) events.push(event)
    return events
  } catch (error) {
    if (error instanceof ModelStreamProtocolError) return { error: error.name, events }
    throw error
  }
})
