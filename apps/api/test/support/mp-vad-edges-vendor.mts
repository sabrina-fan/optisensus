import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage } from 'node:http'
import { json } from 'node:stream/consumers'
import type { TestContext } from 'node:test'
import { isRecord } from '../../src/mp-005-contract-base.ts'
import { digest } from './qa-runtime-mediakit-vendor.mts'
import { deferred } from './worker-platform-proxy.mts'

export type Window = readonly [number, number]
export function receipt(windows: readonly Window[]) {
  return {
    duration: 6,
    text: '',
    segment_count: windows.length,
    voice_segments: windows.map(([start, end]) => ({ start_time: start / 1000, end_time: end / 1000 })),
  }
}

function scenario(result: unknown, hold: boolean) {
  const release = deferred()
  if (!hold) release.resolve()
  return { result, release, queried: deferred(), polls: 0, posts: 0, id: 'edge-' + randomUUID() }
}
type Scenario = ReturnType<typeof scenario>

async function readAudio(req: IncomingMessage, storage: string) {
  const body: unknown = await json(req)
  assert.ok(isRecord(body))
  assert.deepEqual(Object.keys(body).sort(), ['audio_url', 'client_token'])
  assert.ok(typeof body.client_token === 'string' && body.client_token.length > 0)
  assert.ok(typeof body.audio_url === 'string')
  const url = new URL(body.audio_url)
  if (url.origin !== storage || url.hostname !== '127.0.0.1' || url.username || url.password)
    throw Error('unexpected audio origin')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(6000) })
  assert.ok(response.ok)
  return digest(Buffer.from(await response.arrayBuffer()))
}

async function status(job: Scenario) {
  job.polls++
  const task_id = job.id
  if (job.polls === 1) return { success: true, task_id, status: 'running' }
  job.queried.resolve()
  await job.release.promise
  if (job.result === 'wrong-id')
    return { success: true, task_id: 'not-this-order', status: 'completed', result: receipt([]) }
  if (job.result === 'disconnect') return undefined
  if (job.result === null) return { success: true, task_id, status: 'failed' }
  return { success: true, task_id, status: 'completed', result: job.result }
}

export async function vadVendor(t: TestContext) {
  const secret = randomUUID()
  const samples = new Map<string, Scenario>()
  const tasks = new Map<string, Scenario>()
  let storage = ''
  const errors: string[] = []
  async function respond(req: IncomingMessage) {
    if (req.headers.authorization !== 'Bearer ' + secret) throw Error('unexpected caller')
    if (req.method === 'POST' && req.url === '/api/v1/tools/detect-voice-activity') {
      const job = samples.get(await readAudio(req, storage))
      if (!job) throw Error('unregistered sample')
      job.posts++
      tasks.set('/api/v1/tasks/' + job.id, job)
      if (job.result === 'lost') return undefined
      return { success: true, task_id: job.id }
    }
    const job = tasks.get(req.url ?? '')
    if (req.method !== 'GET' || !job) throw Error('unexpected endpoint')
    return status(job)
  }
  const server = createServer((req, res) => {
    void respond(req)
      .then((reply) =>
        reply === undefined
          ? res.destroy()
          : res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply)),
      )
      .catch(() => {
        errors.push('invalid exchange')
        res.writeHead(400).end()
      })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening', { signal: AbortSignal.timeout(3000) })
  t.after(
    () =>
      new Promise<void>((done) => {
        for (const job of samples.values()) job.release.resolve()
        server.close(() => done())
        server.closeAllConnections()
      }),
  )
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    secret,
    origin: 'http://127.0.0.1:' + address.port,
    errors,
    tasks,
    connect(origin: string) {
      storage = new URL(origin).origin
    },
    register(hash: string, result: unknown, hold = false) {
      assert.ok(!samples.has(hash))
      const job = scenario(result, hold)
      samples.set(hash, job)
      return job
    },
  }
}
