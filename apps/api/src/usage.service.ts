import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import type { AccessResult } from './access-policy.js'
import { TaskError } from './task-policy.js'
import type { TaskStore } from './task-store.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TASK_FAILURES } from './task-service-shared.js'
import {
  accountView,
  budgetSummaryView,
  ledgerEntryView,
  parseBudgetAccountBody,
  parsePricingRuleBody,
  parseReversalBody,
  parseUsageSummaryQuery,
  pricingRuleView,
  reservationView,
} from './usage-policy.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type UsageRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

@Injectable()
export class UsageService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
  ) {}

  private async withScope<T extends AccessResult>(
    route: UsageRoute,
    action: string,
    writable: boolean,
    operation: (authorized: AuthorizedWorkbenchScope, store: TaskStore) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    try {
      return await operation(authorized, await this.database.store())
    } catch (error) {
      if (!(error instanceof TaskError)) throw error
      const mapped = TASK_FAILURES[error.code]
      return this.guard.deny(
        action,
        'usage_rule',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          code: error.code,
        },
        { code: error.code, status: mapped.status, message: mapped.message },
      )
    }
  }

  setBudget(route: UsageRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_usage_budget', true, async (authorized, store) => {
      const parsed = parseBudgetAccountBody(body)
      const account = await store.setBudgetAccount({
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...parsed,
        now: new Date(),
      })
      return { status: 200, body: { status: 'ok', account: accountView(account) } }
    })
  }

  createPricingRule(route: UsageRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_pricing_rule', true, async (authorized, store) => {
      const parsed = parsePricingRuleBody(body)
      const rule = await store.createPricingRule({
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...parsed,
        now: new Date(),
      })
      return { status: 201, body: { status: 'ok', rule: pricingRuleView(rule) } }
    })
  }

  reverseReservation(route: UsageRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'reverse_usage_reservation', true, async (authorized, store) => {
      const parsed = parseReversalBody(body)
      const result = await store.reverseReservation({
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...parsed,
        now: new Date(),
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          replayed: result.kind === 'replayed',
          reservation: reservationView(result.reservation),
          entry: ledgerEntryView(result.entry),
        },
      }
    })
  }

  summary(route: UsageRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'read_usage_summary', false, async (authorized, store) => {
      const filters = parseUsageSummaryQuery(query)
      const scope = {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
      }
      const summary = await store.budgetSummary({ ...scope, ...filters })
      return { status: 200, body: budgetSummaryView(scope, filters, summary) }
    })
  }
}
