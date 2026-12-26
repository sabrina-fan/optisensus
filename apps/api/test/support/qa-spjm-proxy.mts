import assert from 'node:assert/strict'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'

export const analysis = '/v1/speech/analyses'
export const transcription = '/v1/speech/transcriptions'
export const calls: string[] = []
const receipts = new Map<string, string>()
export const intercept = { drop: '', crash: false }

function orderKey(body: Buffer) {
  const input: unknown = JSON.parse(body.toString())
  assert.ok(
    input &&
      typeof input === 'object' &&
      'idempotencyKey' in input &&
      typeof input.idempotencyKey === 'string',
  )
  return input.idempotencyKey
}

// 仅在回环边界截留真实模拟回执，按原键提供只读 lookup。
async function forward(env: ApiHttpTestEnvironment, req: IncomingMessage, res: ServerResponse) {
  const path = req.url ?? '/'
  calls.push(req.method + ' ' + path)
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks)
  const speech = path.startsWith('/v1/speech/') && req.method === 'POST'
  const key = speech ? orderKey(body) : ''
  if (path.endsWith('/lookup')) {
    const receipt = receipts.get(key)
    res.writeHead(receipt ? 200 : 404, { 'content-type': 'application/json' })
    res.end(
      receipt ??
        JSON.stringify({
          code: path.startsWith(analysis) ? 'SPEECH_ANALYSIS_NOT_FOUND' : 'SPEECH_NOT_FOUND',
        }),
    )
    return
  }
  const target = /^\/v1\/(models|speech|usage)\//u.test(path) ? env.modelsSimulator!.url : env.platform.url
  const remote = request(target + path, { method: req.method, headers: req.headers }, (reply) => {
    if (speech && reply.statusCode === 202 && intercept.drop === path) {
      intercept.drop = ''
      let raw = ''
      reply.setEncoding('utf8')
      reply.on('data', (part: string) => {
        raw += part
      })
      reply.on('end', () => {
        receipts.set(key, raw)
        if (intercept.crash) {
          intercept.crash = false
          env.running.child.kill('SIGKILL')
        } else res.destroy()
      })
      return
    }
    res.writeHead(reply.statusCode ?? 502, reply.headers)
    reply.pipe(res)
  })
  remote.on('error', () => res.destroy())
  remote.end(body)
}
export function recoveryProxy(env: () => ApiHttpTestEnvironment) {
  return createServer((req, res) => {
    void forward(env(), req, res).catch(() => res.destroy())
  })
}
