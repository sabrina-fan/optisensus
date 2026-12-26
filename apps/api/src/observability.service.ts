import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import { accessFail, isIdentifier } from './access-policy.js'
import {
  OBSERVABILITY_CATEGORIES,
  auditExportRecord,
  publicRecord,
  type ObservabilityCategory,
  type ObservabilityFilter,
  type ObservabilityRecordRow,
  type ObservabilityScope,
} from './observability-records.js'
import { ObservabilityDatabaseService } from './observability-database.service.js'
import { AgentEvaluationDatabaseService } from './agent-evaluation/database.service.js'
import type { ObservabilityStore } from './observability-store.js'
import { isTerminalTaskStatus } from './task-records.js'
import { TaskDatabaseService } from './task-database.service.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type ObservabilityRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

type Query = Readonly<Record<string, unknown>>
type ParsedQuery = {
  traceId?: string
  category?: ObservabilityCategory
  action?: string
  projectId?: string
  limit?: number
}

const ALLOWED_QUERY = ['traceId', 'category', 'action', 'projectId', 'limit']
const TRACE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u

function invalid(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

function queryText(query: Query, key: string): string | undefined {
  const value = query[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim().length === 0) invalid()
  return value.trim()
}

function parseLimit(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined
  if (!/^\d+$/u.test(raw)) invalid()
  const value = Number(raw)
  if (value < 1 || value > 500) invalid()
  return value
}

function rejectUnknown(query: Query): void {
  for (const key of Object.keys(query)) {
    if (!ALLOWED_QUERY.includes(key)) invalid()
  }
}

function parseCategory(raw: string | undefined): ObservabilityCategory | undefined {
  if (raw === undefined) return undefined
  if (!(OBSERVABILITY_CATEGORIES as readonly string[]).includes(raw)) invalid()
  return raw as ObservabilityCategory
}

function parseAction(raw: string | undefined): string | undefined {
  if (raw !== undefined && raw.length > 128) invalid()
  return raw
}

function parseProjectId(raw: string | undefined): string | undefined {
  if (raw !== undefined && !isIdentifier(raw)) invalid()
  return raw
}

function parseTraceQuery(raw: string | undefined): string | undefined {
  if (raw !== undefined && !TRACE_ID_PATTERN.test(raw)) invalid()
  return raw
}

function parseQuery(query: Query): ParsedQuery {
  rejectUnknown(query)
  const traceId = parseTraceQuery(queryText(query, 'traceId'))
  const category = parseCategory(queryText(query, 'category'))
  const action = parseAction(queryText(query, 'action'))
  const projectId = parseProjectId(queryText(query, 'projectId'))
  const limit = parseLimit(queryText(query, 'limit'))
  return {
    ...(traceId === undefined ? {} : { traceId }),
    ...(category === undefined ? {} : { category }),
    ...(action === undefined ? {} : { action }),
    ...(projectId === undefined ? {} : { projectId }),
    ...(limit === undefined ? {} : { limit }),
  }
}

function parseTraceId(traceId: string): string {
  if (!TRACE_ID_PATTERN.test(traceId)) {
    accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
  }
  return traceId
}

type ScopeResult = {
  readonly scope: ObservabilityScope
  readonly authorized: AuthorizedWorkbenchScope
}

type QueryContext = {
  readonly parsed: ParsedQuery
  readonly scope: ObservabilityScope
  readonly store: ObservabilityStore
}

type MetricSummary = {
  readonly total: number
  readonly errors: number
  readonly errorRate: number
  readonly averageDurationMs: number
  readonly maxDurationMs: number
}

function summarize(rows: readonly ObservabilityRecordRow[]): MetricSummary {
  const total = rows.length
  const errors = rows.filter((row) => row.outcome !== 'ok').length
  const duration = rows.reduce((sum, row) => sum + row.durationMs, 0)
  return {
    total,
    errors,
    errorRate: total === 0 ? 0 : Math.round((errors / total) * 10000) / 10000,
    averageDurationMs: total === 0 ? 0 : Math.round(duration / total),
    maxDurationMs: rows.reduce((max, row) => Math.max(max, row.durationMs), 0),
  }
}

function categoryCount(rows: readonly ObservabilityRecordRow[], category: ObservabilityCategory): number {
  return rows.filter((row) => row.category === category).length
}

function recordList(rows: readonly ObservabilityRecordRow[]) {
  return {
    status: 200,
    body: { status: 'ok', records: rows.map(publicRecord) },
  }
}

@Injectable()
export class ObservabilityService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ObservabilityDatabaseService) private readonly database: ObservabilityDatabaseService,
    @Inject(TaskDatabaseService) private readonly tasks: TaskDatabaseService,
    @Inject(AgentEvaluationDatabaseService) private readonly evaluations: AgentEvaluationDatabaseService,
  ) {}

  private async authorize(
    route: ObservabilityRoute,
    action: string,
    projectId: string | undefined,
  ): Promise<ScopeResult> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      false,
    )
    this.guard.requireManager(
      {
        id: `scope:${authorized.workspaceId}:${authorized.userId}`,
        workspaceId: authorized.workspaceId,
        userId: authorized.userId,
        role: authorized.role,
      },
      action,
      {
        workspaceId: authorized.workspaceId,
        workbench: authorized.workbench,
        actorUserId: authorized.userId,
      },
    )
    if (projectId === undefined) {
      return {
        authorized,
        scope: {
          workspaceId: authorized.workspaceId,
          ownerNamespace: authorized.ownerNamespace,
          workbench: authorized.workbench,
        },
      }
    }
    const project = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId,
        cookieHeader: route.cookieHeader,
        action,
      },
      false,
    )
    return {
      authorized: project,
      scope: {
        workspaceId: project.workspaceId,
        ownerNamespace: project.ownerNamespace,
        workbench: project.workbench,
        projectId: project.project.id,
      },
    }
  }

  private async context(route: ObservabilityRoute, query: Query): Promise<QueryContext> {
    const parsed = parseQuery(query)
    const { scope } = await this.authorize(route, 'read_observability', parsed.projectId)
    const store = await this.database.store()
    return { parsed, scope, store }
  }

  private filterOf(parsed: ParsedQuery): ObservabilityFilter {
    return {
      ...(parsed.traceId === undefined ? {} : { traceId: parsed.traceId }),
      ...(parsed.category === undefined ? {} : { category: parsed.category }),
      ...(parsed.action === undefined ? {} : { action: parsed.action }),
      ...(parsed.limit === undefined ? {} : { limit: parsed.limit }),
    }
  }

  private auditFilterOf(parsed: ParsedQuery): ObservabilityFilter {
    return {
      ...this.filterOf(parsed),
      category: 'audit',
      limit: parsed.limit ?? 500,
    }
  }

  async getTrace(route: ObservabilityRoute, traceId: string, query: Query) {
    const { parsed, scope, store } = await this.context(route, query)
    const rows = await store.list(scope, {
      ...this.filterOf(parsed),
      traceId: parseTraceId(traceId),
      limit: parsed.limit ?? 500,
    })
    if (rows.length === 0) {
      accessFail('TRACE_NOT_FOUND', '追踪记录不存在或无权访问', 404, 'trace_not_found')
    }
    return {
      status: 200,
      body: { status: 'ok', traceId, records: rows.map(publicRecord) },
    }
  }

  async listRecords(route: ObservabilityRoute, query: Query) {
    const { parsed, scope, store } = await this.context(route, query)
    return recordList(await store.list(scope, this.filterOf(parsed)))
  }

  async listAudit(route: ObservabilityRoute, query: Query) {
    const { parsed, scope, store } = await this.context(route, query)
    return recordList(await store.list(scope, this.auditFilterOf(parsed)))
  }

  async exportAudit(route: ObservabilityRoute, query: Query) {
    const { parsed, scope, store } = await this.context(route, query)
    const rows = await store.list(scope, this.auditFilterOf(parsed))
    return {
      status: 200,
      body: {
        status: 'ok',
        exportedAt: new Date().toISOString(),
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        projectId: scope.projectId ?? null,
        records: rows.map(auditExportRecord),
      },
    }
  }

  private async taskQueue(
    scope: ObservabilityScope,
    projectId: string | undefined,
  ): Promise<Record<string, unknown> | null> {
    if (projectId === undefined) return null
    const store = await this.tasks.store()
    const taskScope = {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId,
    }
    const tasks = await store.listTasks(taskScope)
    let pendingOutbox = 0
    let sendingOutbox = 0
    let blockedOutbox = 0
    for (const task of tasks) {
      const outbox = await store.listOutbox(task.id)
      for (const entry of outbox) {
        if (entry.status === 'pending') pendingOutbox += 1
        else if (entry.status === 'sending') sendingOutbox += 1
        else if (entry.status === 'blocked') blockedOutbox += 1
      }
    }
    const failedTasks = tasks.filter((task) => task.status === 'failed').length
    const activeTasks = tasks.filter((task) => !isTerminalTaskStatus(task.status)).length
    return {
      totalTasks: tasks.length,
      activeTasks,
      succeededTasks: tasks.filter((task) => task.status === 'succeeded').length,
      failedTasks,
      failedRate: tasks.length === 0 ? 0 : Math.round((failedTasks / tasks.length) * 10000) / 10000,
      pendingOutbox,
      sendingOutbox,
      blockedOutbox,
      backlog: pendingOutbox + sendingOutbox + blockedOutbox,
    }
  }

  async metrics(route: ObservabilityRoute, query: Query) {
    const { parsed, scope, store } = await this.context(route, query)
    const rows = await store.list(scope, { ...this.filterOf(parsed), limit: 5000 })
    const requestRows = rows.filter((row) => row.action === 'http.request')
    const externalRows = rows.filter((row) => row.category === 'external_request')
    return {
      status: 200,
      body: {
        status: 'ok',
        scope: {
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          projectId: parsed.projectId ?? null,
        },
        generatedAt: new Date().toISOString(),
        records: {
          total: rows.length,
          audits: categoryCount(rows, 'audit'),
          events: categoryCount(rows, 'event'),
          errors: categoryCount(rows, 'error'),
          externalRequests: categoryCount(rows, 'external_request'),
        },
        requests: summarize(requestRows),
        externalRequests: summarize(externalRows),
        taskQueue: await this.taskQueue(scope, parsed.projectId),
        agentEvaluation: await this.evaluations.metrics({
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: scope.workbench,
        }),
      },
    }
  }
}
