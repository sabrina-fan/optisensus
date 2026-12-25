import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { resolvePopostEngines } from '../popost/license.ts'
import { RemakePlanContextService } from './context.service.ts'
import { RemakePlanService } from './plans.service.ts'
import { parseEmptyBody } from './policy.ts'
import { RemakePlanRunsService } from './runs.service.ts'
import type { RemakeRoute } from './types.ts'

@Injectable()
export class RemakePlanHttpService {
  constructor(
    @Inject(RemakePlanContextService) private readonly context: RemakePlanContextService,
    @Inject(RemakePlanService) private readonly plans: RemakePlanService,
    @Inject(RemakePlanRunsService) private readonly runs: RemakePlanRunsService,
  ) {}

  engines(route: RemakeRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_remake_engines', false, async () => ({
      status: 200,
      body: { status: 'ok', engines: resolvePopostEngines() },
    }))
  }

  listPlans(route: RemakeRoute, referenceId?: string): Promise<AccessResult> {
    return this.context.run(route, 'list_remake_plans', false, (scope) => this.plans.list(scope, referenceId))
  }

  createPlan(route: RemakeRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_remake_plan', true, (scope) => this.plans.create(scope, body))
  }

  getPlan(route: RemakeRoute, planId: string): Promise<AccessResult> {
    return this.context.run(route, 'get_remake_plan', false, (scope) => this.plans.detail(scope, planId))
  }

  updatePlan(route: RemakeRoute, planId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'update_remake_plan', true, (scope) =>
      this.plans.update(scope, planId, body),
    )
  }

  reanalyze(route: RemakeRoute, planId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'reanalyze_remake_plan', true, (scope) =>
      this.plans.reanalyze(scope, planId, body),
    )
  }

  reconcileAnalysis(route: RemakeRoute, planId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'reconcile_remake_analysis', true, (scope) => {
      parseEmptyBody(body)
      return this.plans.reconcileAnalysis(scope, planId)
    })
  }

  cancelAnalysis(route: RemakeRoute, planId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'cancel_remake_analysis', true, (scope) => {
      parseEmptyBody(body)
      return this.plans.cancelAnalysis(scope, planId)
    })
  }

  reviewShot(route: RemakeRoute, planId: string, shotIndex: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'review_remake_shot', true, (scope) =>
      this.plans.reviewShot(scope, planId, shotIndex, body),
    )
  }

  createPreview(route: RemakeRoute, planId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_remake_preview', true, (scope) =>
      this.runs.create(scope, planId, 'preview', body),
    )
  }

  createExport(route: RemakeRoute, planId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_remake_export', true, (scope) =>
      this.runs.create(scope, planId, 'export', body),
    )
  }

  listRuns(route: RemakeRoute, planId: string): Promise<AccessResult> {
    return this.context.run(route, 'list_remake_runs', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', runs: await this.runs.list(scope, planId) },
    }))
  }

  getRun(route: RemakeRoute, planId: string, runId: string): Promise<AccessResult> {
    return this.context.run(route, 'get_remake_run', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', run: await this.runs.get(scope, planId, runId) },
    }))
  }

  cancelRun(route: RemakeRoute, planId: string, runId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'cancel_remake_run', true, (scope) => {
      parseEmptyBody(body)
      return this.runs.cancel(scope, planId, runId)
    })
  }

  recoverRun(route: RemakeRoute, planId: string, runId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'recover_remake_run', true, (scope) => {
      parseEmptyBody(body)
      return this.runs.recover(scope, planId, runId)
    })
  }

  downloadGrant(route: RemakeRoute, planId: string, runId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'grant_remake_download', false, (scope) => {
      parseEmptyBody(body)
      return this.runs.downloadGrant(scope, planId, runId)
    })
  }
}
