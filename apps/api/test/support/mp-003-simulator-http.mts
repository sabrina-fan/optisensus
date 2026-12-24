import type { IncomingMessage, ServerResponse } from 'node:http'
import { sendProblem } from './mp-003-simulator-shared.mts'
import type { SimulatorState } from './mp-003-simulator-state.mts'

export type SimulatorHttp = {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly method: string
  readonly path: string
  readonly url: URL
  readonly body: unknown
}

export function rejectHttp(ctx: SimulatorHttp, status: number, code: string, retryable = false): void {
  ctx.state.log(ctx.method, ctx.path, status, ctx.body, ctx.request)
  sendProblem(ctx.response, status, code, retryable)
}
