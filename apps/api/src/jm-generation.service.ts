import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import {
  parseGenerationRefreshBody,
  parseGenerationStopBody,
  parseGenerationSubmitBody,
} from './jm/generation-policy.js'
import {
  readGeneration as readGenerationOp,
  refreshGeneration as refreshGenerationOp,
  stopGeneration as stopGenerationOp,
  submitGeneration as submitGenerationOp,
} from './jm/generation.ops.js'
import { parseJm } from './jm/policy.js'

@Injectable()
export class JmGenerationService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async readGeneration(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_generation', false, async (context, deps) => {
      const generation = await readGenerationOp(deps, context, taskId)
      return { status: 200, body: { status: 'ok', ...generation } }
    })
  }

  async submitGeneration(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'submit_jm_generation'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseGenerationSubmitBody(body))
      const result = await submitGenerationOp(deps, context, taskId, 'generate', input)
      this.access.audit(action, context, {
        taskId,
        segmentIndex: input.segmentIndex,
        attemptId: result.attempt.attemptId,
        replayed: result.replayed,
        status: result.attempt.status,
      })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async replaceGeneration(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'replace_jm_generation'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseGenerationSubmitBody(body))
      const result = await submitGenerationOp(deps, context, taskId, 'replace', input)
      this.access.audit(action, context, {
        taskId,
        segmentIndex: input.segmentIndex,
        attemptId: result.attempt.attemptId,
        replayed: result.replayed,
        status: result.attempt.status,
      })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async refreshGeneration(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'refresh_jm_generation'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseGenerationRefreshBody(body))
      const result = await refreshGenerationOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        attemptId: result.attempt.attemptId,
        status: result.attempt.status,
      })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async stopGeneration(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'stop_jm_generation'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseGenerationStopBody(body))
      const result = await stopGenerationOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        stopReason: result.generation.stopReason,
        attemptId: result.attempt?.attemptId ?? null,
        status: result.attempt?.status ?? null,
      })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }
}
