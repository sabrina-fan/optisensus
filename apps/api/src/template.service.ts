import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { requestDigestOf } from './observability-records.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { TemplateError, type TemplateErrorCode } from './templates/errors.js'
import {
  parseCopyTemplateBody,
  parseCreateTemplateBody,
  parseListTemplatesQuery,
  parseReadTemplateQuery,
  parseRetireTemplateBody,
  parseUpdateTemplateBody,
  type TemplateParseResult,
} from './templates/policy.js'
import type { Workbench } from './templates/types.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type TemplateRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

type TemplateScope = AuthorizedWorkbenchScope & { workbench: Workbench }

const failureByCode: Readonly<Record<TemplateErrorCode, { status: number; message: string }>> = {
  INVALID_TEMPLATE_INPUT: { status: 400, message: '请求参数不合法' },
  INVALID_TEMPLATE_SNAPSHOT: { status: 400, message: '模板快照须为有效 JSON' },
  TEMPLATE_KIND_MISMATCH: { status: 400, message: '模板类型与当前工作台不匹配' },
  TEMPLATE_NAME_CONFLICT: { status: 409, message: '存在同名的启用模板' },
  TEMPLATE_NOT_FOUND: { status: 404, message: '模板不存在或无权访问' },
  TEMPLATE_RETIRED: { status: 409, message: '模板已停用' },
  TEMPLATE_VERSION_CONFLICT: { status: 409, message: '模板版本已变化，请刷新后重试' },
  TEMPLATE_VERSION_NOT_FOUND: { status: 404, message: '模板版本不存在或无权访问' },
}

@Injectable()
export class TemplateService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TemplateDatabaseService) private readonly database: TemplateDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  async createTemplate(route: TemplateRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_template', true, async (scope) => {
      const started = Date.now()
      const input = this.parse(parseCreateTemplateBody(body), scope, 'create_template')
      const store = await this.database.store()
      const template = await store.create({
        scope,
        kind: input.kind,
        name: input.name,
        snapshot: input.snapshot,
        createdByUserId: scope.userId,
      })
      await this.audit(scope, 'create_template', template.templateId, template.version, {
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          kind: template.kind,
          name: template.name,
          templateId: template.templateId,
          version: template.version,
        },
      })
      return { status: 201, body: { status: 'ok', template } }
    })
  }

  async listTemplates(route: TemplateRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_templates', false, async (scope) => {
      const input = this.parse(parseListTemplatesQuery(query), scope, 'list_templates')
      const store = await this.database.store()
      const templates = await store.list({
        scope,
        kind: input.kind,
        includeRetired: input.includeRetired,
      })
      return { status: 200, body: { status: 'ok', templates } }
    })
  }

  async readTemplate(route: TemplateRoute, templateId: string, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'read_template', false, async (scope) => {
      const input = this.parse(parseReadTemplateQuery(query), scope, 'read_template')
      const store = await this.database.store()
      const template = await store.read({
        scope,
        kind: input.kind,
        templateId,
        version: input.version,
        purpose: input.purpose,
      })
      return { status: 200, body: { status: 'ok', template } }
    })
  }

  async updateTemplate(route: TemplateRoute, templateId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_template', true, async (scope) => {
      const started = Date.now()
      const input = this.parse(parseUpdateTemplateBody(body), scope, 'update_template')
      const store = await this.database.store()
      const template = await store.update({
        scope,
        kind: input.kind,
        templateId,
        expectedVersion: input.expectedVersion,
        snapshot: input.snapshot,
        createdByUserId: scope.userId,
      })
      await this.audit(scope, 'update_template', template.templateId, template.version, {
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          kind: template.kind,
          name: template.name,
          templateId: template.templateId,
          version: template.version,
        },
      })
      return { status: 200, body: { status: 'ok', template } }
    })
  }

  async copyTemplate(route: TemplateRoute, templateId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'copy_template', true, async (scope) => {
      const started = Date.now()
      const input = this.parse(parseCopyTemplateBody(body), scope, 'copy_template')
      const store = await this.database.store()
      const template = await store.copy({
        scope,
        kind: input.kind,
        sourceTemplateId: templateId,
        sourceVersion: input.sourceVersion,
        name: input.name,
        createdByUserId: scope.userId,
      })
      await this.audit(scope, 'copy_template', template.templateId, template.version, {
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          kind: template.kind,
          name: template.name,
          templateId: template.templateId,
          version: template.version,
          sourceVersion: input.sourceVersion,
        },
      })
      return { status: 201, body: { status: 'ok', template } }
    })
  }

  async retireTemplate(route: TemplateRoute, templateId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'retire_template', true, async (scope) => {
      const started = Date.now()
      const input = this.parse(parseRetireTemplateBody(body), scope, 'retire_template')
      const store = await this.database.store()
      const template = await store.retire({
        scope,
        kind: input.kind,
        templateId,
        expectedVersion: input.expectedVersion,
      })
      await this.audit(scope, 'retire_template', template.templateId, template.latestVersion, {
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          kind: template.kind,
          name: template.name,
          templateId: template.templateId,
          latestVersion: template.latestVersion,
          retired: template.status === 'retired',
        },
      })
      return { status: 200, body: { status: 'ok', template } }
    })
  }

  private async withScope<T extends AccessResult>(
    route: TemplateRoute,
    action: string,
    writable: boolean,
    operation: (scope: TemplateScope) => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    const scope = authorized as TemplateScope
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error
      const failure = failureByCode[error.code]
      await this.observability.record({
        scope: {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: scope.workbench,
        },
        category: 'error',
        action,
        outcome: 'error',
        actorId: scope.userId,
        errorCode: error.code,
        durationMs: Date.now() - started,
      })
      return this.guard.deny(
        action,
        'template_rule',
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          code: error.code,
        },
        { code: error.code, ...failure },
      )
    }
  }

  private parse<T>(parsed: TemplateParseResult<T>, scope: TemplateScope, action: string): T {
    if (parsed.ok) return parsed.value
    return this.guard.deny(
      action,
      parsed.tampered ? 'identity_tampering' : 'invalid_template_input',
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
      },
      { code: 'INVALID_TEMPLATE_INPUT', message: '请求参数不合法', status: 400 },
    )
  }

  private async audit(
    scope: TemplateScope,
    action: string,
    templateId: string,
    version: number,
    input: { requestDigest: string; durationMs: number; resultSummary: Record<string, unknown> },
  ): Promise<void> {
    this.guard.log('templates.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      templateId,
      version,
      durationMs: input.durationMs,
    })
    await this.observability.record({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
      },
      category: 'audit',
      action,
      outcome: 'ok',
      actorId: scope.userId,
      resourceType: 'template',
      resourceId: templateId,
      resourceVersion: version,
      requestDigest: input.requestDigest,
      resultSummary: input.resultSummary,
      durationMs: input.durationMs,
    })
  }
}
