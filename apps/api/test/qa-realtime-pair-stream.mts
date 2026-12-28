import assert from 'node:assert/strict'
import { WebSocket, request } from 'node:http'
import { once } from 'node:events'
import type { TestContext } from 'node:test'
import { check } from './qa-realtime-pair-contract.mts'

type Message = Record<string, unknown>
export async function rejected(url: string, authorization: string) {
  const req = request(url, {
    headers: {
      authorization,
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-key': Buffer.alloc(16).toString('base64'),
      'sec-websocket-version': '13',
    },
    signal: AbortSignal.timeout(5000),
  })
  req.on('upgrade', (_, socket) => socket.destroy())
  const result = once(req, 'response')
  req.end()
  const [response] = (await result) as [import('node:http').IncomingMessage]
  response.resume()
  assert.equal(response.statusCode, 403)
}

export function stream(t: TestContext, url: string, authorization: string) {
  const socket = new WebSocket(url.replace(/^http:/u, 'ws:'), { headers: { authorization } })
  t.after(() => {
    socket.close()
  })
  const events: Message[] = []
  const closed = new Promise<number>((resolve) => {
    socket.addEventListener('close', (event) => resolve(event.code), { once: true })
  })
  socket.addEventListener('message', (event) => {
    const value = JSON.parse(String(event.data)) as Message
    const name = String(value.type)
    check(name[0]!.toUpperCase() + name.slice(1) + 'Event', value)
    events.push(value)
  })
  async function next(type: string) {
    const signal = AbortSignal.timeout(5000)
    while (!events.some((event) => event.type === type)) await once(socket, 'message', { signal })
    return events.splice(
      events.findIndex((event) => event.type === type),
      1,
    )[0]!
  }
  function send(value: Message) {
    check(value.type === 'end' ? 'ClientEndMessage' : 'ClientAudioMessage', value)
    socket.send(JSON.stringify(value))
  }
  async function close() {
    socket.close()
    await closed
  }
  async function verifyEnd() {
    assert.equal(await closed, 1000)
    assert.deepEqual(
      events.map((event) => event.type),
      ['ending'],
    )
  }
  return { next, send, close, verifyEnd }
}
