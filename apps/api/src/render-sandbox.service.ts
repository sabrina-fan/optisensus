import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common'
import type { HttpResult } from './http-result.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { checkRenderFragment } from './render/ast.js'
import { ALLOWED_TAGS, AST_LIMITS, REQUIRED_EXPORTS, REQUIRED_IMPORT_PREFIX } from './render/ast-rules.js'
import { renderApprovalsFromEnv, renderInputRootFromEnv } from './render/config.js'
import { preflightFixedRecipe } from './render/engine.js'
import { isRenderError, renderErrorView } from './render/errors.js'
import { listEngineAccess } from './render/license.js'
import {
  parseAstRequestBody,
  parseRenderRequestBody,
  RENDER_LIMITS,
  RENDER_RECIPE_FORMAT,
} from './render/recipe.js'
import { buildSandboxPlan } from './render/sandbox-policy.js'
import { resolveSandboxRuntimeConfig } from './render/sandbox-config.js'
import { scheduleSandboxOrphanReap } from './render/sandbox-reaper.js'
import { RENDER_FONT_MANIFEST, RENDER_TEMPLATES } from './render/templates.js'

export type RenderSandboxRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

type EnginesPayload = {
  engines: ReturnType<typeof listEngineAccess>
  approvalsSource: 'default' | 'environment'
  templates: typeof RENDER_TEMPLATES
  fonts: typeof RENDER_FONT_MANIFEST
  sandbox: ReturnType<typeof buildSandboxPlan>
  recipeFormat: string
}

@Injectable()
export class RenderSandboxService implements OnApplicationBootstrap {
  constructor(@Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService) {}

  onApplicationBootstrap(): void {
    let config
    try {
      config = resolveSandboxRuntimeConfig()
    } catch {
      return
    }
    if (config.driver === 'docker') scheduleSandboxOrphanReap(config)
  }

  private async authorize(route: RenderSandboxRoute, action: string): Promise<void> {
    await this.workbench.authorizeProject(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
      },
      action,
      false,
    )
  }

  private async run(
    route: RenderSandboxRoute,
    action: string,
    operation: () => Promise<object>,
  ): Promise<HttpResult> {
    await this.authorize(route, action)
    try {
      return { status: 200, body: { status: 'ok', ...(await operation()) } }
    } catch (error) {
      if (!isRenderError(error)) throw error
      return { status: error.status, body: renderErrorView(error) }
    }
  }

  listEngines(route: RenderSandboxRoute): Promise<HttpResult> {
    return this.run(
      route,
      'read_render_engines',
      async (): Promise<EnginesPayload> => ({
        engines: listEngineAccess(renderApprovalsFromEnv()),
        approvalsSource: process.env.OPTISENSUS_RENDER_APPROVALS === undefined ? 'default' : 'environment',
        templates: RENDER_TEMPLATES,
        fonts: RENDER_FONT_MANIFEST,
        sandbox: buildSandboxPlan(RENDER_LIMITS.defaultTimeoutMs),
        recipeFormat: RENDER_RECIPE_FORMAT,
      }),
    )
  }

  checkFragment(route: RenderSandboxRoute, body: unknown): Promise<HttpResult> {
    return this.run(route, 'check_render_fragment', async () => {
      const source = parseAstRequestBody(body)
      const check = checkRenderFragment(source)
      return {
        check: {
          ...check,
          requiredPrefix: REQUIRED_IMPORT_PREFIX,
          requiredExports: REQUIRED_EXPORTS,
          allowedTags: [...ALLOWED_TAGS].sort(),
          limits: AST_LIMITS,
        },
      }
    })
  }

  preflightRecipe(route: RenderSandboxRoute, body: unknown): Promise<HttpResult> {
    return this.run(route, 'preflight_render_recipe', async () => {
      const recipe = parseRenderRequestBody(body)
      const preflight = await preflightFixedRecipe({
        recipe,
        inputsRoot: renderInputRootFromEnv(),
        approvals: renderApprovalsFromEnv(),
      })
      return { preflight }
    })
  }
}
