import { Inject, Injectable } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import { memberLedger } from './usage-record-views.js'
import { AccessGuard } from './access-guard.js'
import { canManageWorkbench, type AccessResult } from './access-policy.js'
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
  parseUsageReviewActionBody,
  parseUsageReviewDetailQuery,
  parseUsageReviewQuery,
  pricingRuleView,
  reservationView,
} from './usage-policy.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type UsageRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

type UsageAccess = 'read' | 'write' | 'manage'

@Injectable()
export class UsageService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(AccessDatabaseService) private readonly accessDatabase: AccessDatabaseService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
  ) {}

  private async authorize(
    route: UsageRoute,
    action: string,
    access: UsageAccess,
  ): Promise<AuthorizedWorkbenchScope> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      access !== 'read',
    )
    if (access === 'manage') this.requireManager(authorized, action)
    return authorized
  }

  private requireManager({ workspaceId, userId, role, workbench }: AuthorizedWorkbenchScope, action: string) {
    this.guard.requireManager({ userId, role }, action, {
      workspaceId,
      workbench,
      actorUserId: userId,
    })
  }

  private async visibleProjectIds({ workspaceId, workbench, ownerNamespace }: AuthorizedWorkbenchScope) {
    const store = await this.accessDatabase.store()
    const projects = await store.projectsFor(workspaceId, workbench, ownerNamespace)
    // 模型调用等工作台级预留使用空项目标识。
    return ['', ...projects.map((project) => project.id)]
  }

  private summaryFilters(authorized: AuthorizedWorkbenchScope, query: unknown) {
    const filters = parseUsageSummaryQuery(query)
    if (canManageWorkbench(authorized.role)) return filters
    if (filters.userId && filters.userId !== authorized.userId)
      this.requireManager(authorized, 'read_usage_summary')
    // 成员可核对协作任务的账本。个人账户、项目和工作台汇总只能查本人。
    return filters.taskId ? filters : { ...filters, userId: authorized.userId }
  }

  private reviewFilters(authorized: AuthorizedWorkbenchScope, query: unknown) {
    const filters = parseUsageReviewQuery(query)
    if (canManageWorkbench(authorized.role)) return filters
    if (filters.userId && filters.userId !== authorized.userId)
      this.requireManager(authorized, 'list_usage_reviews')
    return { ...filters, userId: authorized.userId }
  }

  private async withScope<T extends AccessResult>(
    route: UsageRoute,
    action: string,
    access: UsageAccess,
    operation: (authorized: AuthorizedWorkbenchScope, store: TaskStore) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.authorize(route, action, access)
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

  private audit(
    action: string,
    authorized: AuthorizedWorkbenchScope,
    targetUserId: string | null,
    extra: Readonly<Record<string, unknown>> = {},
  ): void {
    this.guard.log('access.audit', {
      outcome: 'ok',
      action,
      actorUserId: authorized.userId,
      userId: authorized.userId,
      targetUserId,
      workspaceId: authorized.workspaceId,
      workbench: authorized.workbench,
      ...extra,
    })
  }

  setBudget(route: UsageRoute, body: unknown): Promise<AccessResult> {
    const action = 'update_usage_budget'
    return this.withScope(route, action, 'manage', async (authorized, store) => {
      const parsed = parseBudgetAccountBody(body)
      const account = await store.setBudgetAccount({
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        actorUserId: authorized.userId,
        ...parsed,
        now: new Date(),
      })
      this.audit(action, authorized, parsed.userId, {
        model: parsed.model,
        unit: parsed.unit,
        limitAmount: parsed.limitAmount,
      })
      return { status: 200, body: { status: 'ok', account: accountView(account) } }
    })
  }

  createPricingRule(route: UsageRoute, body: unknown): Promise<AccessResult> {
    const action = 'create_pricing_rule'
    return this.withScope(route, action, 'manage', async (authorized, store) => {
      const parsed = parsePricingRuleBody(body)
      const rule = await store.createPricingRule({
        actorUserId: authorized.userId,
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...parsed,
        now: new Date(),
      })
      this.audit(action, authorized, null, {
        model: parsed.model,
        taskKind: parsed.taskKind,
        operation: parsed.operation,
        ruleId: rule.id,
        ruleVersion: rule.version,
      })
      return { status: 201, body: { status: 'ok', rule: pricingRuleView(rule) } }
    })
  }

  reverseReservation(route: UsageRoute, body: unknown): Promise<AccessResult> {
    const action = 'reverse_usage_reservation'
    return this.withScope(route, action, 'manage', async (authorized, store) => {
      const parsed = parseReversalBody(body)
      const result = await store.reverseReservation({
        actorUserId: authorized.userId,
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...parsed,
        now: new Date(),
      })
      this.audit(action, authorized, result.reservation.userId, {
        reservationId: result.reservation.id,
        amount: parsed.amount,
        replayed: result.kind === 'replayed',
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
    return this.withScope(route, 'read_usage_summary', 'read', async (authorized, store) => {
      const { pageSize, cursor, ...filters } = this.summaryFilters(authorized, query)
      const manager = canManageWorkbench(authorized.role)
      const scope = {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
      }
      const visibleProjectIds = await this.visibleProjectIds(authorized)
      const summary = await store.budgetSummary({
        ...(pageSize === undefined
          ? {}
          : {
              page: {
                pageSize,
                actor: authorized.userId,
                manager,
                ...(cursor === undefined ? {} : { cursor }),
              },
            }),
        ...scope,
        ...filters,
        visibleProjectIds,
      })
      const summaryView = manager
        ? summary
        : {
            ...summary,
            accounts: summary.accounts.filter((account) => account.userId === authorized.userId),
            ...memberLedger(summary.reservations, summary.ledgerEntries),
          }
      const textUsage = await store.textUsage.summary({
        ...scope,
        ...filters,
        visibleProjectIds,
        ...(!manager && { userId: authorized.userId }),
      })
      const body = budgetSummaryView(scope, filters, summaryView)
      return { status: 200, body: textUsage ? { ...body, textUsage } : body }
    })
  }

  listReviews(route: UsageRoute, query: unknown): Promise<AccessResult> {
    const action = 'list_usage_reviews'
    return this.withScope(route, action, 'read', async (authorized, store) => {
      const filters = this.reviewFilters(authorized, query)
      if (filters.projectId !== undefined && filters.projectId.length > 0) {
        await this.workbench.authorizeProjectScope(
          {
            workspaceId: authorized.workspaceId,
            workbench: authorized.workbench,
            projectId: filters.projectId,
            cookieHeader: route.cookieHeader,
            action,
          },
          false,
        )
      }
      const result = await store.listBudgetReviews({
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...filters,
        ...(filters.projectId === undefined
          ? { visibleProjectIds: await this.visibleProjectIds(authorized) }
          : {}),
      })
      return { status: 200, body: result }
    })
  }

  getReview(route: UsageRoute, reviewId: string, query: unknown): Promise<AccessResult> {
    const action = 'read_usage_review'
    return this.withScope(route, action, 'read', async (authorized, store) => {
      const parsed = parseUsageReviewDetailQuery(query)
      if (parsed.projectId !== undefined && parsed.projectId.length > 0) {
        await this.workbench.authorizeProjectScope(
          {
            workspaceId: authorized.workspaceId,
            workbench: authorized.workbench,
            projectId: parsed.projectId,
            cookieHeader: route.cookieHeader,
            action,
          },
          false,
        )
      }
      const result = await store.getBudgetReview({
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        ...(parsed.projectId === undefined ? {} : { projectId: parsed.projectId }),
        reviewId,
        ...(canManageWorkbench(authorized.role) ? {} : { readerUserId: authorized.userId }),
      })
      if (parsed.projectId === undefined) {
        const projectId = result.review.projectId
        if (typeof projectId !== 'string') {
          throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
        }
        if (projectId.length > 0) {
          await this.workbench.authorizeProjectScope(
            {
              workspaceId: authorized.workspaceId,
              workbench: authorized.workbench,
              projectId,
              cookieHeader: route.cookieHeader,
              action,
            },
            false,
          )
        }
      }
      return { status: 200, body: result }
    })
  }

  applyReviewAction(route: UsageRoute, reviewId: string, body: unknown): Promise<AccessResult> {
    const action = 'apply_usage_review_action'
    return this.withScope(route, action, 'manage', async (authorized, store) => {
      const parsed = parseUsageReviewActionBody(body)
      const scope = {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
      }
      let projectId = parsed.projectId
      if (projectId === undefined) {
        const detail = await store.getBudgetReview({ ...scope, reviewId })
        if (typeof detail.review.projectId !== 'string') {
          throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
        }
        projectId = detail.review.projectId
      }
      if (projectId.length > 0) {
        await this.workbench.authorizeProjectScope(
          {
            workspaceId: authorized.workspaceId,
            workbench: authorized.workbench,
            projectId,
            cookieHeader: route.cookieHeader,
            action,
          },
          true,
        )
      }
      const result = await store.applyBudgetReviewAction({
        ...scope,
        actorUserId: authorized.userId,
        ...(parsed.entitlementId === undefined ? {} : { entitlementId: parsed.entitlementId }),
        projectId,
        reviewId,
        expectedVersion: parsed.expectedVersion,
        action: parsed.action,
        reason: parsed.reason,
        basis: parsed.basis,
        idempotencyKey: parsed.idempotencyKey,
        amounts: parsed.amounts,
        now: new Date(),
      })
      const targetUserId = typeof result.review.userId === 'string' ? result.review.userId : null
      this.audit(action, authorized, targetUserId, {
        projectId: projectId.length > 0 ? projectId : null,
        reviewId,
        taskId: result.action.taskId,
        decision: parsed.action,
        idempotencyKey: parsed.idempotencyKey,
        traceId: result.action.traceId,
        replayed: result.replayed,
        amounts: parsed.amounts,
      })
      return { status: 200, body: result }
    })
  }
}
