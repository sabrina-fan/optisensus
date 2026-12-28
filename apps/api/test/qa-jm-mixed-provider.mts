import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import { NARRATION_SEGMENTS } from './support/jm-010-generation-fixtures.mts'
import type { adminOf } from './qa-jm-cny-runtime.mts'

const text = NARRATION_SEGMENTS[0]!.text
const tasks = '/api/v3/contents/generations/tasks'
const asr = '/api/v1/services/aigc/multimodal-generation/generation'
const analysis = '/v1/speech/analysis'

export async function vendor(t: TestContext, clips: Buffer[]) {
  const secret = randomBytes(24).toString('hex')
  const orders: { id: string; resolution: string; duration: number }[] = []
  const speech: string[] = []
  const control = { async: false, failed: false, cancels: 0 }
  function submit(body: string) {
    const { resolution, duration } = JSON.parse(body) as {
      resolution: string
      duration: number
    }
    const id = 'mixed-' + (orders.length + 1)
    orders.push({ id, resolution, duration })
    if (control.async) return { id, status: 'running' }
    return {
      id,
      status: 'succeeded',
      content: { video_url: endpoint + '/' + id + '.mp4' },
      usage: { total_tokens: 50000, input_tokens: 30000, output_tokens: 20000 },
    }
  }
  const server = createServer((req, res) => {
    const video = clips[orders.findIndex((o) => req.url === '/' + o.id + '.mp4')]
    if (req.method === 'GET' && video) {
      res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': video.length }).end(video)
      return
    }
    if (req.headers.authorization !== 'Bearer ' + secret) {
      res.writeHead(403).end()
      return
    }
    const send = (data: unknown) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    const parts: Buffer[] = []
    req.on('data', (chunk: Buffer) => parts.push(chunk))
    req.on('end', () => {
      if (req.method === 'POST' && req.url === tasks) {
        send(submit(Buffer.concat(parts).toString()))
        return
      }
      const order = orders.find((o) => req.url === tasks + '/' + o.id)
      if (order && req.method === 'DELETE') {
        control.cancels++
        send({ id: order.id, status: 'cancelled' })
        return
      }
      if (order && req.method === 'GET') {
        send({ id: order.id, status: control.failed ? 'failed' : 'running' })
        return
      }
      if (req.method === 'POST' && speechResult(req.url, speech, send)) return
      res.writeHead(404).end()
    })
  })
  const endpoint = await listen(t, server)
  return { endpoint, secret, orders, speech, control }
}

async function listen(t: TestContext, server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    server.close()
    await once(server, 'close')
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return 'http://127.0.0.1:' + address.port
}

export const speechModels = [
  ['speech-primary', 'speech.transcribe', 'bailian', 'qwen-audio-3.1-asr-flash'],
  ['speech-analysis-primary', 'speech.analyze', 'speech-analysis', 'qa-analysis'],
] as const

export async function publishSpeech(
  post: ReturnType<typeof adminOf>,
  local: Awaited<ReturnType<typeof vendor>>,
) {
  for (const [profileKey, purpose, provider, modelId] of speechModels) {
    const credentialAlias = profileKey + '-local'
    await post(
      'credentials',
      { alias: credentialAlias, provider, mode: 'encrypted', secret: local.secret },
      201,
    )
    const string = { type: 'string', required: false }
    await post(
      'profiles',
      {
        profileKey,
        purpose,
        displayName: profileKey,
        config: {
          provider,
          modelId,
          credentialAlias,
          capabilities: [purpose],
          parameters:
            provider === 'bailian'
              ? {
                  language: string,
                  keywords: string,
                  prompt: string,
                  hotwordWeight: { type: 'integer', required: false },
                }
              : {},
          providerOptions: { endpoint: local.endpoint, timeoutMs: 5000 },
        },
      },
      201,
    )
    await post('profiles/' + profileKey + '/publish', {}, 201)
    await post('profiles/' + profileKey + '/authorization', { state: 'active' })
  }
}

function speechResult(path: string | undefined, speech: string[], send: (data: unknown) => void) {
  if (path === asr) {
    speech.push('asr')
    send({
      request_id: 'asr-' + speech.length,
      output: {
        text,
        sentence: [
          {
            sentence_end: true,
            begin_time: 0,
            end_time: 4500,
            words: [{ text, punctuation: '', begin_time: 0, end_time: 4500, fixed: true }],
          },
        ],
      },
      usage: { input_tokens: 31, output_tokens: 11, total_tokens: 42 },
    })
    return true
  }
  if (path === analysis) {
    speech.push('analysis')
    send({
      providerRequestId: 'analysis-' + speech.length,
      status: 'succeeded',
      output: {
        voiceIntervals: [{ beginMs: 0, endMs: 4500 }],
        words: [{ text, beginMs: 0, endMs: 4500 }],
      },
    })
    return true
  }
  return false
}
