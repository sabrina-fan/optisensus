import { renderTilePage } from './hypit/assistant-tiles.js'
import { ModelGatewayService } from './model-gateway.service.js'
import { selectedSkill } from './canvas-assistant/system-refs.js'
import { IdentityService } from './identity.service.js'
import { checkVideoGrant } from './canvas-assistant/video-analysis-input.js'
import { videoInspection } from './canvas-assistant/video-analysis.js'
import { historyCheck } from './canvas-assistant/generation-access.js'
import { dialogHistory } from './canvas-assistant/dialog-history.js'
import { AccessDatabaseService } from './access-database.service.js'
import { isMediaTool } from './canvas-assistant/media.js'
import { PopostHttpService } from './popost/http.service.js'
import { DepthService } from './depth.service.js'
import { PopostPlatformService } from './popost/platform.service.js'
import { RemakeService } from './remake.service.js'
import { RemakePlanHttpService } from './remake-plan/http.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { mediaDialog, authorizeHistory } from './canvas-assistant/media-dialog.js'
import { mediaRequest } from './canvas-assistant/media-history.js'
import type { HypitLedger } from './canvas-assistant/hypit-ledger.js'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import type { AssistantAuditInput } from './canvas-assistant-gateway.js'
import { runCanvasAssistant, type AssistantRunDeps } from './canvas-assistant-run.js'
import {
  auditFieldsOf,
  assistantScopeOf,
  assistantToken,
  type AssistantHttpScope,
  type AssistantRoute,
} from './canvas-assistant-http.js'
import { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import {
  parseChangeActionBody,
  parseConfirmationBody,
  parseCreateGrantBody,
  parseListAuditQuery,
  parseListChangesQuery,
  parseRevokeGrantBody,
  parseRunAssistantBody,
  type AssistantParseResult,
} from './canvas-assistant/index.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { drainCanvasReleasesBestEffort, type CanvasResourceRelease } from './canvas-resource-release.ts'
import { WorkbenchAccessService } from './workbench-access.service.js'

import { withAssistantScope, recordAssistantAudit, canvasScopeOf } from './canvas-assistant/http-support.js'

@Injectable()
export class CanvasAssistantService {
  private readonly guard = new AccessGuard()

  @Optional() @Inject('IC_HYPIT_MEDIA_LEDGER') private readonly hypitLedger?: HypitLedger
  @Inject(ModelGatewayService) private readonly models!: ModelGatewayService
  @Inject(IdentityService) private readonly identity!: IdentityService
  @Inject(AccessDatabaseService) private readonly access!: AccessDatabaseService
  @Inject(DepthService) private readonly depth!: DepthService
  @Inject(PopostPlatformService) private readonly platform!: PopostPlatformService
  @Inject(RemakeService) private readonly remake!: RemakeService
  @Inject(RemakePlanHttpService) private readonly plans!: RemakePlanHttpService
  @Inject(PopostHttpService) private readonly popost!: PopostHttpService
  @Inject(AssetDatabaseService) private readonly assets!: AssetDatabaseService
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(CanvasDatabaseService) private readonly canvases: CanvasDatabaseService,
    @Inject(CanvasAssistantDatabaseService) private readonly assistants: CanvasAssistantDatabaseService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  async createGrant(route: AssistantRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'assistant.grant.create', true, async (scope) => {
      const input = this.parse(parseCreateGrantBody(body), scope, 'assistant.grant.create')
      const canvasStore = await this.canvases.store()
      const canvas = await canvasStore.open({ scope: canvasScopeOf(scope), projectId: canvasId })
      checkVideoGrant(input, canvas)
      const { token, tokenHash } = assistantToken()
      const store = await this.assistants.store()
      const grant = await store.createGrant({
        scope: assistantScopeOf(scope),
        canvasId,
        tokenHash,
        allowedTools: input.allowedTools,
        allowedNodeIds: input.allowedNodeIds,
      })
      await this.audit(scope, canvasId, {
        action: 'grant.create',
        outcome: 'ok',
        grantId: grant.id,
        details: { allowedTools: grant.allowedTools, allowedNodeIds: grant.allowedNodeIds },
      })
      if (input.allowedTools.some(isMediaTool)) return { status: 201, body: { status: 'ok', grant } }
      return { status: 201, body: { status: 'ok', grant, token } }
    })
  }

  async listGrants(route: AssistantRoute, canvasId: string): Promise<AccessResult> {
    return this.withScope(route, 'assistant.grant.list', false, async (scope) => {
      const store = await this.assistants.store()
      const grants = await store.listGrants({ scope: assistantScopeOf(scope), canvasId })
      return { status: 200, body: { status: 'ok', grants } }
    })
  }

  async revokeGrant(
    route: AssistantRoute,
    canvasId: string,
    grantId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'assistant.grant.revoke', true, async (scope) => {
      const input = this.parse(parseRevokeGrantBody(body), scope, 'assistant.grant.revoke')
      const store = await this.assistants.store()
      try {
        const grant = await store.revokeGrant({
          scope: assistantScopeOf(scope),
          canvasId,
          grantId,
          ...(input.expectedRevision === undefined ? {} : { expectedRevision: input.expectedRevision }),
        })
        await this.audit(scope, canvasId, {
          action: 'grant.revoke',
          outcome: 'ok',
          grantId: grant.id,
          details: { revision: grant.revision },
        })
        return { status: 200, body: { status: 'ok', grant } }
      } catch (error) {
        await this.auditSafe(scope, canvasId, {
          action: 'grant.revoke',
          outcome: 'denied',
          grantId,
          reason: auditFieldsOf(error).code,
          details: { code: auditFieldsOf(error).code },
        })
        throw error
      }
    })
  }

  async history(route: AssistantRoute, canvasId: string, body: unknown) {
    return this.withScope(route, 'assistant.history', true, async (scope) => {
      const canvas = await (
        await this.canvases.store()
      ).open({ scope: canvasScopeOf(scope), projectId: canvasId })
      const { assistants, gateway, assets, workbench } = this
      const queryAccess = { route, assets, workbench }
      return dialogHistory(
        {
          canvasId,
          scope: assistantScopeOf(scope),
          store: await this.assistants.store(),
          version: canvas.version,
          checkQueries: historyCheck(
            { canvasId, assistants, gateway, queryAccess },
            assistantScopeOf(scope),
            canvas,
          ),
        },
        body,
      )
    })
  }
  async run(route: AssistantRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'assistant.run', true, async (scope) => {
      const input = this.parse(parseRunAssistantBody(body), scope, 'assistant.run')
      const settings = (await this.access.store()).icSystemPrompts
      const selection = input.systemSkill
      const config = selection ? await settings.configuration(scope) : undefined
      const prompts = config?.prompts ?? (await settings.read(scope))
      const deps: AssistantRunDeps = {
        queryAccess: { route, workbench: this.workbench, assets: this.assets },
        instruction: prompts.text.trim(),
        ...(selection &&
          config && {
            skill: selectedSkill(selection, config),
            checkSkill: async () => {
              selectedSkill(selection, await settings.configuration(scope))
            },
          }),
        scope,
        canvasId,
        input,
        canvases: this.canvases,
        assistants: this.assistants,
        gateway: this.gateway,
        auditSafe: (entry) => this.auditSafe(scope, canvasId, entry),
      }
      return (await mediaDialog(deps, deps.queryAccess)) ?? runCanvasAssistant(deps)
    })
  }

  async media(
    route: AssistantRoute,
    canvasId: string,
    body: unknown,
    action: 'confirm' | 'reject' | 'history' | 'result' | 'file',
  ) {
    return this.withScope(route, 'assistant.media.' + action, true, async (scope) => {
      const store = await this.canvases.store()
      const openCanvas = () => store.open({ scope: canvasScopeOf(scope), projectId: canvasId })
      const canvas = await openCanvas()
      const { popost, depth, platform, remake, plans, assets, gateway, workbench } = this
      const tools = { popost, depth, platform, remake, plans, assets, gateway, workbench }
      const inspection = videoInspection(this.identity, scope, gateway)
      return mediaRequest(
        {
          canvas,
          scope: assistantScopeOf(scope),
          store: await this.assistants.store(),
          route,
          workbench: this.workbench,
          services: {
            ...tools,
            openCanvas,
            inspection,
            ...(this.hypitLedger ? { ledger: this.hypitLedger } : {}),
            runtime: inspection,
            tiles: { renderTilePage },
            models: this.models,
          },
        },
        body,
        action,
      )
    })
  }

  async listChanges(route: AssistantRoute, canvasId: string, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'assistant.change.list', false, async (scope) => {
      const input = this.parse(parseListChangesQuery(query), scope, 'assistant.change.list')
      const store = await this.assistants.store()
      const changes = await store.listChanges({
        scope: assistantScopeOf(scope),
        canvasId,
        limit: input.limit,
        ...(input.status === undefined ? {} : { status: input.status }),
      })
      return { status: 200, body: { status: 'ok', changes } }
    })
  }

  async getChange(route: AssistantRoute, canvasId: string, changeId: string): Promise<AccessResult> {
    return this.withScope(route, 'assistant.change.get', false, async (scope) => {
      const store = await this.assistants.store()
      const change = await store.getChange({ scope: assistantScopeOf(scope), canvasId, changeId })
      return { status: 200, body: { status: 'ok', change } }
    })
  }

  async confirmChange(
    route: AssistantRoute,
    canvasId: string,
    changeId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'assistant.change.confirm', true, async (scope) => {
      const input = this.parse(parseConfirmationBody(body), scope, 'assistant.change.confirm')
      const store = await this.assistants.store()
      try {
        const boundScope = assistantScopeOf(scope)
        const result = await store.confirmChange({
          scope: boundScope,
          canvasId,
          changeId,
          ...input,
          onCommitted: (release) => this.drainReleasedReferences(scope, release),
          checkMedia: async (grant, media) => {
            const access = { route, assets: this.assets, workbench: this.workbench }
            await authorizeHistory({ scope: boundScope, grant, store, access, deps: { canvasId } }, { media })
          },
        })
        await this.audit(scope, canvasId, {
          action: 'change.confirm',
          outcome: 'ok',
          grantId: result.change.grantId,
          changeId,
          details: { baseVersion: result.change.baseVersion, appliedVersion: result.change.appliedVersion },
        })
        return { status: 200, body: { status: 'ok', ...result } }
      } catch (error) {
        await this.changeFailureAudit(scope, canvasId, 'change.confirm', changeId, error)
        throw error
      }
    })
  }

  async rejectChange(
    route: AssistantRoute,
    canvasId: string,
    changeId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'assistant.change.reject', true, async (scope) => {
      this.parse(parseChangeActionBody(body), scope, 'assistant.change.reject')
      const store = await this.assistants.store()
      try {
        const change = await store.rejectChange({ scope: assistantScopeOf(scope), canvasId, changeId })
        await this.audit(scope, canvasId, {
          action: 'change.reject',
          outcome: 'ok',
          grantId: change.grantId,
          changeId,
          details: { baseVersion: change.baseVersion },
        })
        return { status: 200, body: { status: 'ok', change } }
      } catch (error) {
        await this.changeFailureAudit(scope, canvasId, 'change.reject', changeId, error)
        throw error
      }
    })
  }

  async undoChange(
    route: AssistantRoute,
    canvasId: string,
    changeId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'assistant.change.undo', true, async (scope) => {
      const input = this.parse(parseChangeActionBody(body), scope, 'assistant.change.undo')
      const store = await this.assistants.store()
      try {
        const result = await store.undoChange({
          scope: assistantScopeOf(scope),
          canvasId,
          changeId,
          ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }),
          onCommitted: (release) => this.drainReleasedReferences(scope, release),
        })
        await this.audit(scope, canvasId, {
          action: 'change.undo',
          outcome: 'ok',
          grantId: result.change.grantId,
          changeId,
          details: { appliedVersion: result.change.appliedVersion, canvasVersion: result.canvas.version },
        })
        return { status: 200, body: { status: 'ok', ...result } }
      } catch (error) {
        await this.changeFailureAudit(scope, canvasId, 'change.undo', changeId, error)
        throw error
      }
    })
  }

  async listAudit(route: AssistantRoute, canvasId: string, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'assistant.audit.list', false, async (scope) => {
      const input = this.parse(parseListAuditQuery(query), scope, 'assistant.audit.list')
      const store = await this.assistants.store()
      const audit = await store.listAudit({
        scope: assistantScopeOf(scope),
        canvasId,
        limit: input.limit,
        ...(input.action === undefined ? {} : { action: input.action }),
        ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
      })
      return { status: 200, body: { status: 'ok', audit } }
    })
  }

  private async changeFailureAudit(
    scope: AssistantHttpScope,
    canvasId: string,
    action: string,
    changeId: string,
    error: unknown,
  ): Promise<void> {
    await this.auditSafe(scope, canvasId, {
      action,
      outcome: 'denied',
      changeId,
      reason: auditFieldsOf(error).code,
      details: { changeId, code: auditFieldsOf(error).code },
    })
  }

  private async drainReleasedReferences(
    scope: AssistantHttpScope,
    release: CanvasResourceRelease,
  ): Promise<void> {
    await drainCanvasReleasesBestEffort(
      {
        assetStore: await this.assets.store(),
        platform: this.gateway.forAssets(),
        caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
        scope: {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: 'ic',
        },
      },
      release,
    )
  }

  private async withScope<T extends AccessResult>(
    route: AssistantRoute,
    action: string,
    writable: boolean,
    operation: (scope: AssistantHttpScope) => Promise<T>,
  ): Promise<T> {
    return withAssistantScope(
      { workbench: this.workbench, guard: this.guard },
      route,
      action,
      writable,
      operation,
    )
  }

  private parse<T>(parsed: AssistantParseResult<T>, scope: AssistantHttpScope, action: string): T {
    if (parsed.ok) return parsed.value
    return this.guard.deny(
      action,
      parsed.tampered ? 'identity_tampering' : 'invalid_assistant_input',
      { userId: scope.userId, workspaceId: scope.workspaceId, workbench: scope.workbench },
      { code: 'INVALID_ASSISTANT_INPUT', message: '请求参数不合法', status: 400 },
    )
  }

  private async audit(
    scope: AssistantHttpScope,
    canvasId: string,
    entry: AssistantAuditInput,
  ): Promise<void> {
    const store = await this.assistants.store()
    await recordAssistantAudit(store, this.guard, scope, canvasId, entry)
  }

  private async auditSafe(
    scope: AssistantHttpScope,
    canvasId: string,
    entry: AssistantAuditInput,
  ): Promise<void> {
    try {
      await this.audit(scope, canvasId, entry)
    } catch {
      // 审计失败不覆盖原始拒绝原因。
    }
  }
}
