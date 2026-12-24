import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createSimulatorApi } from './mp-003-simulator-api.mts'
import { routeRequest } from './mp-003-simulator-router.mts'
import { readBody, sendProblem } from './mp-003-simulator-shared.mts'
import { createSimulatorState, type SimulatorState } from './mp-003-simulator-state.mts'
import type { Mp003Simulator, Mp003SimulatorOptions } from './mp-003-simulator-types.mts'

export { simulatorToken } from './mp-003-simulator-shared.mts'
export type {
  FrameFixture,
  Mp003Simulator,
  Mp003SimulatorOptions,
  ProbeFixture,
  SimulatedExecution,
  TranscodeFixture,
} from './mp-003-simulator-types.mts'
export { MP003_CONTRACT, MP003_SDK_LOCK, MP003_V1_CONTRACT } from '../../src/mp-003-contract.ts'

async function handleRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  try {
    const method = request.method ?? 'GET'
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const body = method === 'GET' ? undefined : await readBody(request)
    await routeRequest({ state, request, response, method, path: url.pathname, url, body })
  } catch {
    if (!response.writableEnded && !request.destroyed) {
      sendProblem(response, 500, 'INTERNAL_ERROR', true)
    }
  }
}

function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert.ok(address && typeof address === 'object')
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise((resolve) => server.close(() => resolve()))
}

export async function startMp003Simulator(options: Mp003SimulatorOptions = {}): Promise<Mp003Simulator> {
  const state = createSimulatorState(options)
  const server = createServer((request, response) => {
    void handleRequest(state, request, response)
  })
  const url = await listen(server)
  return createSimulatorApi(state, url, () => closeServer(server))
}
