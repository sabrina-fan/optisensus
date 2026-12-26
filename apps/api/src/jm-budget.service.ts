import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import {
  markSegmentBudgetReview,
  readTaskBudget,
  releaseSegmentBudget,
  reserveSegmentBudget,
  reverseSegmentBudget,
  settleSegmentBudget,
  updateTaskBudgetCap,
} from './jm/budget.ops.js'
import {
  parseMarkReviewBody,
  parseReleaseBudgetBody,
  parseReserveBudgetBody,
  parseReverseBudgetBody,
  parseSettleBudgetBody,
  parseTaskBudgetBody,
} from './jm/budget-policy.js'
import { parseJm } from './jm/policy.js'
import { taskView } from './jm/views.js'

@Injectable()
export class JmBudgetService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async getTaskBudget(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_budget', false, async (context, deps) => {
      const outcome = await readTaskBudget(deps, context, taskId)
      return {
        status: 200,
        body: { status: 'ok', task: taskView(outcome.task, outcome.media), budget: outcome.budget },
      }
    })
  }

  async updateTaskBudget(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'update_jm_budget'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseTaskBudgetBody(body))
      const outcome = await updateTaskBudgetCap(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        version: outcome.task.version,
        budget: outcome.task.budget,
      })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(outcome.task, outcome.media), budget: outcome.budget },
      }
    })
  }

  async reserveBudget(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'reserve_jm_budget'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseReserveBudgetBody(body))
      const outcome = await reserveSegmentBudget(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        version: outcome.task.version,
        segmentIndex: input.segmentIndex,
        replayed: outcome.replayed ?? false,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          replayed: outcome.replayed ?? false,
          request: outcome.request,
          task: taskView(outcome.task, outcome.media),
          budget: outcome.budget,
        },
      }
    })
  }

  async releaseBudget(
    route: JmProjectRoute,
    taskId: string,
    requestId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'release_jm_budget'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseReleaseBudgetBody(body))
      const outcome = await releaseSegmentBudget(deps, context, taskId, requestId, input)
      this.access.audit(action, context, {
        taskId,
        requestId,
        kind: input.kind,
        replayed: outcome.replayed ?? false,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          replayed: outcome.replayed ?? false,
          request: outcome.request,
          task: taskView(outcome.task, outcome.media),
          budget: outcome.budget,
        },
      }
    })
  }

  async markBudgetReview(
    route: JmProjectRoute,
    taskId: string,
    requestId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'mark_jm_budget_review'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseMarkReviewBody(body))
      const outcome = await markSegmentBudgetReview(deps, context, taskId, requestId, input)
      this.access.audit(action, context, { taskId, requestId, reason: input.reason })
      return {
        status: 200,
        body: {
          status: 'ok',
          replayed: outcome.replayed ?? false,
          request: outcome.request,
          task: taskView(outcome.task, outcome.media),
          budget: outcome.budget,
        },
      }
    })
  }

  async settleBudget(
    route: JmProjectRoute,
    taskId: string,
    requestId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'settle_jm_budget'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseSettleBudgetBody(body))
      const outcome = await settleSegmentBudget(deps, context, taskId, requestId, input)
      this.access.audit(action, context, { taskId, requestId, replayed: outcome.replayed ?? false })
      return {
        status: 200,
        body: {
          status: 'ok',
          replayed: outcome.replayed ?? false,
          request: outcome.request,
          task: taskView(outcome.task, outcome.media),
          budget: outcome.budget,
        },
      }
    })
  }

  async reverseBudget(
    route: JmProjectRoute,
    taskId: string,
    requestId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'reverse_jm_budget'
    return this.access.withProjectScope(
      route,
      action,
      true,
      async (context, deps) => {
        const input = parseJm(parseReverseBudgetBody(body))
        const outcome = await reverseSegmentBudget(deps, context, taskId, requestId, input)
        this.access.audit(action, context, {
          taskId,
          requestId,
          targetUserId: outcome.targetUserId ?? null,
          amount: input.amount,
          replayed: outcome.replayed ?? false,
        })
        return {
          status: 200,
          body: {
            status: 'ok',
            replayed: outcome.replayed ?? false,
            request: outcome.request,
            task: taskView(outcome.task, outcome.media),
            budget: outcome.budget,
          },
        }
      },
      { managerOnly: true },
    )
  }
}
