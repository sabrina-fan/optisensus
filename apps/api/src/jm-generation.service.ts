import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import {
  parseGenerationRefreshBody,
  parseGenerationRemakeBody,
  parseGenerationStopBody,
  parseGenerationSubmitBody,
  parseRemakePreviewQuery,
} from './jm/generation-policy.js'
import {
  readGeneration as readGenerationOp,
  refreshGeneration as refreshGenerationOp,
  stopGeneration as stopGenerationOp,
  submitGeneration as submitGenerationOp,
} from './jm/generation.ops.js'
import { previewRemake as previewRemakeOp } from './jm/generation-remake.js'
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
      const result = await submitGenerationOp(deps, context, taskId, { mode: 'generate', input })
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
      const result = await submitGenerationOp(deps, context, taskId, { mode: 'replace', input })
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

  async previewRemake(route: JmProjectRoute, taskId: string, query: unknown): Promise<AccessResult> {
    const action = 'preview_jm_remake'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const input = parseJm(parseRemakePreviewQuery(query))
      const result = await previewRemakeOp(deps, context, taskId, input.segmentIndex)
      this.access.audit(action, context, {
        taskId,
        segmentIndex: input.segmentIndex,
        eligible: result.preview.eligible,
      })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async remakeGeneration(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'remake_jm_generation'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseGenerationRemakeBody(body))
      const result = await submitGenerationOp(deps, context, taskId, {
        mode: 'replace',
        input,
        previewSignature: input.previewSignature,
      })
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
