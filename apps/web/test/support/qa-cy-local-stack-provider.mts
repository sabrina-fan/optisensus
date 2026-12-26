import { createServer as createHttpsServer } from 'node:https'
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { syntheticOutput } from '../../../api/test/support/mp-005-simulator-complete.mts'
import type { LocalStackOptions, ProviderLogEntry } from './qa-cy-local-stack-types.mts'

const syntheticModels: Record<string, string> = {
  'book.free': 'synthetic-book-free',
  'book.ideas': 'synthetic-book-ideas',
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.length === 0) return {}
  return parseRecord(text) ?? {}
}

function parseRecord(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function speechTimelineOutput(input: Record<string, unknown>): Record<string, unknown> {
  const durationMsRaw = input.durationMs
  const durationMs = typeof durationMsRaw === 'number' && durationMsRaw > 1000 ? durationMsRaw : 8400
  const firstEnd = Math.round(Math.min(durationMs * 0.42, 4000))
  const secondStart = Math.round(Math.min(durationMs * 0.5, 4200))
  const secondEnd = Math.round(Math.max(secondStart + 1800, durationMs * 0.98))
  const wordEnd = (start: number, end: number, index: number): number =>
    Math.round(start + ((end - start) * index) / 3)
  const sentence = (start: number, end: number): Record<string, unknown> => ({
    begin_time: start,
    end_time: end,
    text: '今天天气很好。',
    words: [
      { begin_time: start, end_time: wordEnd(start, end, 1), text: '今天', punctuation: '' },
      {
        begin_time: wordEnd(start, end, 1),
        end_time: wordEnd(start, end, 2),
        text: '天气',
        punctuation: '',
      },
      { begin_time: wordEnd(start, end, 2), end_time: end, text: '很好', punctuation: '。' },
    ],
  })
  return {
    transcripts: [{ channel_id: 0, sentences: [sentence(0, firstEnd), sentence(secondStart, secondEnd)] }],
  }
}

function jsonAfterLabel(content: string, label: string): Record<string, unknown> | undefined {
  const index = content.indexOf(label)
  if (index < 0) return undefined
  return parseRecord(content.slice(index + label.length).trim())
}

function findUserContent(input: Record<string, unknown>): string {
  const messages = Array.isArray(input.messages) ? input.messages : []
  const userMessage = messages.find((entry) => {
    const role = (entry as Record<string, unknown>).role
    return role === 'user'
  }) as Record<string, unknown> | undefined
  return typeof userMessage?.content === 'string' ? userMessage.content : ''
}

function patchPrompt(content: string): string {
  return /修改要求：([^\n]+)/u.exec(content)?.[1]?.trim() ?? ''
}

function replacementPatch(
  prompt: string,
  context: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!/替换|素材/u.test(prompt)) return undefined
  const replacement = context?.replacementAsset as Record<string, unknown> | undefined
  if (typeof replacement?.assetId !== 'string' || typeof replacement?.versionId !== 'string') {
    return undefined
  }
  return {
    summary: '按批注替换输入素材',
    operations: [{ op: 'replace_asset', assetId: replacement.assetId, versionId: replacement.versionId }],
  }
}

function recipePatchOutput(input: Record<string, unknown>): Record<string, unknown> | undefined {
  // 仅用于 QA-CY 批注补丁全链路：从平台请求上下文中读取补丁要求，返回符合 parseRecipePatchOutput 的声明式补丁。
  const content = findUserContent(input)
  const prompt = patchPrompt(content)
  if (prompt.length === 0) return undefined
  const replacement = replacementPatch(prompt, jsonAfterLabel(content, '上下文：'))
  if (replacement !== undefined) return replacement
  if (/时间线|时长/u.test(prompt)) {
    return { summary: '按批注调整时间线', operations: [{ op: 'set_timeline', frames: 16 }] }
  }
  if (/标题/u.test(prompt)) {
    return { summary: '按批注更新标题', operations: [{ op: 'set_title', value: '批注补丁标题' }] }
  }
  return { summary: '按批注生成声明式补丁', operations: [{ op: 'set_title', value: '批注补丁结果' }] }
}

function patchEnvelope(input: Record<string, unknown>): Record<string, unknown> | undefined {
  const patch = recipePatchOutput(input)
  return patch === undefined ? undefined : { text: JSON.stringify(patch) }
}

function providerOutput(
  purpose: string,
  input: Record<string, unknown>,
  parameters: Record<string, unknown>,
  configVersion: number,
): unknown {
  const modelId = syntheticModels[purpose]
  if (modelId !== undefined) {
    return syntheticOutput({ modelId } as never, configVersion, parameters, input)
  }
  if (purpose === 'speech.transcribe') return speechTimelineOutput(input)
  if (purpose === 'recipe.patch') return patchEnvelope(input)
  return undefined
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const text = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  })
  response.end(text)
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function requestPath(request: IncomingMessage): string {
  const path = (request.url ?? '/').split('?')[0]
  return path ?? '/'
}

function textField(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  return typeof value === 'string' ? value : ''
}

function numberField(body: Record<string, unknown>, key: string, fallback: number): number {
  const value = body[key]
  return typeof value === 'number' ? value : fallback
}

type SpeechOutput = (body: Record<string, unknown>) => Record<string, unknown> | undefined

type Outputs = { speech: SpeechOutput | undefined; video: LocalStackOptions['video'] }

function reply(body: Record<string, unknown>, purpose: string, { speech, video }: Outputs) {
  if (purpose === 'video.generate' && video) return video(body)
  const configVersion = numberField(body, 'configVersion', 1)
  const output =
    speech?.(body) ?? providerOutput(purpose, recordOf(body.input), recordOf(body.parameters), configVersion)
  return {
    output,
    usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6, providerFeeMicros: speech ? 37 : 0 },
  }
}

async function handleProviderRequest(
  request: IncomingMessage,
  response: ServerResponse,
  logs: ProviderLogEntry[],
  nextCounter: () => number,
  outputs: Outputs,
): Promise<void> {
  const pathname = requestPath(request)
  if (request.method === 'GET' && pathname === '/health') {
    sendJson(response, 200, { status: 'ok', service: 'qa-cy-synthetic-model-provider' })
    return
  }
  if (request.method !== 'POST' || pathname !== '/tasks') {
    sendJson(response, 404, { code: 'NotFound' })
    return
  }
  const body = await readJsonBody(request)
  const purpose = textField(body, 'purpose')
  const modelId = textField(body, 'modelId')
  const invocationId = textField(body, 'invocationId')
  const { output, usage } = reply(body, purpose, outputs)
  if (output === undefined) {
    logs.push({ method: request.method, path: pathname, purpose, modelId, invocationId, status: 400 })
    sendJson(response, 400, {
      code: 'SyntheticUnsupportedPurpose',
      message: `unsupported purpose ${purpose}`,
    })
    return
  }
  const providerRequestId = `qacy_provider_${String(nextCounter()).padStart(4, '0')}`
  logs.push({
    method: request.method,
    path: pathname,
    purpose,
    modelId,
    invocationId,
    status: 200,
    providerRequestId,
  })
  sendJson(response, 200, {
    providerRequestId,
    status: 'succeeded',
    output,
    usage,
  })
}

function failProvider(response: ServerResponse): void {
  if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ code: 'SyntheticProviderError' }))
}

export function createProviderServer(
  speech?: SpeechOutput,
  tls?: { cert: Buffer; key: Buffer },
  video?: LocalStackOptions['video'],
): Promise<{
  url: string
  logs: ProviderLogEntry[]
  close: () => Promise<void>
}> {
  const logs: ProviderLogEntry[] = []
  let counter = 0
  const handle = (request: IncomingMessage, response: ServerResponse) => {
    void handleProviderRequest(request, response, logs, () => ++counter, { speech, video }).catch(() =>
      failProvider(response),
    )
  }
  const server = tls ? createHttpsServer(tls, handle) : createHttpServer(handle)
  return new Promise((resolveServer, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      resolveServer({
        url: `${tls ? 'https' : 'http'}://127.0.0.1:${port}`,
        logs,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections()
            server.close(() => done())
          }),
      })
    })
  })
}
