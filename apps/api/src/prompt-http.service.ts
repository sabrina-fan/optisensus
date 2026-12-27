import { Inject, Injectable } from '@nestjs/common'
import { canManageWorkspace, type AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { PromptDatabaseService } from './prompt-database.service.js'
import {
  parseCategoryCodeParam,
  parseCreateCategoryBody,
  parseCreatePromptBody,
  parseCreateReferenceBody,
  parseDeletePromptBody,
  parseListPromptsQuery,
  parsePromptIdParam,
  parseReferenceIdParam,
  parseSyncCategoryBody,
  parseUpdateCategoryBody,
  parseUpdatePromptBody,
  PromptError,
  type PromptErrorCode,
  type PromptScope,
} from './prompts/index.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type PromptRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

type PromptHttpScope = AuthorizedWorkbenchScope & { workbench: 'ic' }

function promptScopeOf(scope: PromptHttpScope): PromptScope {
  return {
    canManage: canManageWorkspace(scope.role),
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    ownerNamespace: scope.ownerNamespace,
  }
}

const failureByCode: Readonly<Record<PromptErrorCode, { status: number; message: string }>> = {
  INVALID_PROMPT_INPUT: { status: 400, message: '请求参数不合法' },
  INVALID_PROMPT_PARAMETERS: { status: 400, message: '生成参数必须是有限 JSON 对象' },
  PROMPT_WORKBENCH_FORBIDDEN: { status: 403, message: '提示词库仅属于 IC 工作台' },
  PROMPT_SYSTEM_FORBIDDEN: { status: 403, message: '仅空间管理员可维护系统提示词' },
  PROMPT_CATEGORY_CONFLICT: { status: 409, message: '提示词分类已存在' },
  PROMPT_CATEGORY_NOT_FOUND: { status: 404, message: '提示词分类不存在' },
  PROMPT_CATEGORY_VERSION_CONFLICT: { status: 409, message: '提示词分类版本已变化' },
  PROMPT_NOT_FOUND: { status: 404, message: '提示词不存在' },
  PROMPT_VERSION_CONFLICT: { status: 409, message: '提示词版本已变化' },
  PROMPT_REFERENCE_NOT_FOUND: { status: 404, message: '生成引用快照不存在' },
  PROMPT_SYNC_CONFLICT: { status: 409, message: '外部提示词源存在冲突' },
  PROMPT_SYNC_NOT_EXTERNAL: { status: 409, message: '仅外部提示词分类支持同步' },
}

@Injectable()
export class PromptService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(PromptDatabaseService) private readonly database: PromptDatabaseService,
  ) {}

  async listPrompts(route: PromptRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_prompts', false, async (scope) => {
      const input = parseListPromptsQuery(query)
      const store = await this.database.store()
      const result = await store.listPrompts({ scope: promptScopeOf(scope), query: input })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async createPrompt(route: PromptRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_prompt', true, async (scope) => {
      const input = parseCreatePromptBody(body)
      const store = await this.database.store()
      const prompt = await store.createPrompt({ scope: promptScopeOf(scope), ...input })
      this.audit(scope, 'create_prompt', { promptId: prompt.id, version: prompt.version })
      return { status: 201, body: { status: 'ok', prompt } }
    })
  }

  async getPrompt(route: PromptRoute, promptId: string): Promise<AccessResult> {
    return this.withScope(route, 'get_prompt', false, async (scope) => {
      const id = parsePromptIdParam(promptId)
      const store = await this.database.store()
      const prompt = await store.getPrompt({ scope: promptScopeOf(scope), promptId: id })
      return { status: 200, body: { status: 'ok', prompt } }
    })
  }

  async updatePrompt(route: PromptRoute, promptId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_prompt', true, async (scope) => {
      const id = parsePromptIdParam(promptId)
      const input = parseUpdatePromptBody(body)
      const store = await this.database.store()
      const prompt = await store.updatePrompt({
        scope: promptScopeOf(scope),
        promptId: id,
        expectedVersion: input.expectedVersion,
        changes: input.changes,
      })
      this.audit(scope, 'update_prompt', { promptId: prompt.id, version: prompt.version })
      return { status: 200, body: { status: 'ok', prompt } }
    })
  }

  async deletePrompt(route: PromptRoute, promptId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'delete_prompt', true, async (scope) => {
      const id = parsePromptIdParam(promptId)
      const input = parseDeletePromptBody(body)
      const store = await this.database.store()
      const prompt = await store.deletePrompt({
        scope: promptScopeOf(scope),
        promptId: id,
        expectedVersion: input.expectedVersion,
      })
      this.audit(scope, 'delete_prompt', { promptId: prompt.id, version: prompt.version })
      return { status: 200, body: { status: 'ok', prompt } }
    })
  }

  async listCategories(route: PromptRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_prompt_categories', false, async (scope) => {
      const store = await this.database.store()
      const categories = await store.listCategories({ scope: promptScopeOf(scope) })
      return { status: 200, body: { status: 'ok', categories } }
    })
  }

  async createCategory(route: PromptRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_prompt_category', true, async (scope) => {
      const input = parseCreateCategoryBody(body)
      const store = await this.database.store()
      const category = await store.createCategory({ scope: promptScopeOf(scope), ...input })
      this.audit(scope, 'create_prompt_category', {
        categoryCode: category.code,
        version: category.version,
      })
      return { status: 201, body: { status: 'ok', category } }
    })
  }

  async updateCategory(route: PromptRoute, categoryCode: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_prompt_category', true, async (scope) => {
      const code = parseCategoryCodeParam(categoryCode)
      const input = parseUpdateCategoryBody(body)
      const store = await this.database.store()
      const category = await store.updateCategory({
        scope: promptScopeOf(scope),
        code,
        expectedVersion: input.expectedVersion,
        changes: input.changes,
      })
      this.audit(scope, 'update_prompt_category', {
        categoryCode: category.code,
        version: category.version,
      })
      return { status: 200, body: { status: 'ok', category } }
    })
  }

  async syncCategory(route: PromptRoute, categoryCode: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'sync_prompt_category', true, async (scope) => {
      const code = parseCategoryCodeParam(categoryCode)
      const input = parseSyncCategoryBody(body)
      const store = await this.database.store()
      const result = await store.syncCategory({ scope: promptScopeOf(scope), code, ...input })
      this.audit(scope, 'sync_prompt_category', {
        categoryCode: result.category.code,
        version: result.category.version,
        created: result.summary.created,
        updated: result.summary.updated,
        removed: result.summary.removed,
      })
      return {
        status: 200,
        body: { status: 'ok', category: result.category, synced: result.summary },
      }
    })
  }

  async listReferences(route: PromptRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_prompt_references', false, async (scope) => {
      const store = await this.database.store()
      const references = await store.listReferences({ scope: promptScopeOf(scope) })
      return { status: 200, body: { status: 'ok', references } }
    })
  }

  async readReference(route: PromptRoute, referenceId: string): Promise<AccessResult> {
    return this.withScope(route, 'read_prompt_reference', false, async (scope) => {
      const id = parseReferenceIdParam(referenceId)
      const store = await this.database.store()
      const reference = await store.readReference({ scope: promptScopeOf(scope), referenceId: id })
      return { status: 200, body: { status: 'ok', reference } }
    })
  }

  async createReference(route: PromptRoute, promptId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_prompt_reference', true, async (scope) => {
      const id = parsePromptIdParam(promptId)
      const input = parseCreateReferenceBody(body)
      const store = await this.database.store()
      const reference = await store.createReference({
        scope: promptScopeOf(scope),
        promptId: id,
        parameters: input.parameters,
        createdByUserId: scope.userId,
      })
      this.audit(scope, 'create_prompt_reference', {
        promptId: reference.promptId,
        referenceId: reference.id,
        promptVersion: reference.promptVersion,
      })
      return { status: 201, body: { status: 'ok', reference } }
    })
  }

  private async withScope<T extends AccessResult>(
    route: PromptRoute,
    action: string,
    writable: boolean,
    operation: (scope: PromptHttpScope) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    if (authorized.workbench !== 'ic') {
      this.guard.deny(
        action,
        'prompt_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
        },
        { code: 'PROMPT_WORKBENCH_FORBIDDEN', message: '提示词库仅属于 IC 工作台', status: 403 },
      )
    }
    const scope: PromptHttpScope = { ...authorized, workbench: 'ic' }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof PromptError)) throw error
      const failure = failureByCode[error.code]
      return this.guard.deny(
        action,
        'prompt_rule',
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

  private audit(scope: PromptHttpScope, action: string, fields: Record<string, unknown>): void {
    this.guard.log('prompts.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      ...fields,
    })
  }
}
