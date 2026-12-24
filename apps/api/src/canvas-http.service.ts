import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import {
  parseCopyCanvasBody,
  parseCreateCanvasBody,
  parseDeleteCanvasBody,
  parseExportCanvasPackageBody,
  parseImportCanvasPackageBody,
  parseListCanvasesQuery,
  parseRenameCanvasBody,
  parseSaveCanvasDocumentBody,
  type CanvasParseResult,
} from './canvas-http-policy.js'
import { CanvasError, type CanvasErrorCode, type CanvasScope } from './canvas/index.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type CanvasRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

type CanvasHttpScope = AuthorizedWorkbenchScope & { workbench: 'ic' }

function canvasScopeOf(scope: CanvasHttpScope): CanvasScope {
  return {
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    ownerNamespace: scope.ownerNamespace,
  }
}

const failureByCode: Readonly<Record<CanvasErrorCode, { status: number; message: string }>> = {
  INVALID_CANVAS_INPUT: { status: 400, message: '请求参数不合法' },
  CANVAS_WORKBENCH_FORBIDDEN: { status: 403, message: '画布仅属于 IC 工作台' },
  INVALID_CANVAS_DOCUMENT: { status: 400, message: '画布文档不合法' },
  INVALID_CANVAS_PACKAGE: { status: 400, message: '画布包不合法' },
  CANVAS_PROJECT_NOT_FOUND: { status: 404, message: '画布项目不存在或无权访问' },
  CANVAS_VERSION_CONFLICT: { status: 412, message: '画布项目版本已变化' },
}

@Injectable()
export class CanvasService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(CanvasDatabaseService) private readonly database: CanvasDatabaseService,
  ) {}

  async createCanvas(route: CanvasRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_canvas', true, async (scope) => {
      const input = this.parse(parseCreateCanvasBody(body), scope, 'create_canvas')
      const store = await this.database.store()
      const canvas = await store.create({
        scope: canvasScopeOf(scope),
        name: input.name,
        document: input.document,
      })
      this.audit(scope, 'create_canvas', canvas.id, canvas.version)
      return { status: 201, body: { status: 'ok', canvas } }
    })
  }

  async listCanvases(route: CanvasRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_canvases', false, async (scope) => {
      const input = this.parse(parseListCanvasesQuery(query), scope, 'list_canvases')
      const store = await this.database.store()
      const canvases = await store.list({
        scope: canvasScopeOf(scope),
        includeDeleted: input.includeDeleted,
      })
      return { status: 200, body: { status: 'ok', canvases } }
    })
  }

  async openCanvas(route: CanvasRoute, canvasId: string): Promise<AccessResult> {
    return this.withScope(route, 'open_canvas', false, async (scope) => {
      const store = await this.database.store()
      const canvas = await store.open({ scope: canvasScopeOf(scope), projectId: canvasId })
      return { status: 200, body: { status: 'ok', canvas } }
    })
  }

  async renameCanvas(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'rename_canvas', true, async (scope) => {
      const input = this.parse(parseRenameCanvasBody(body), scope, 'rename_canvas')
      const store = await this.database.store()
      const canvas = await store.rename({
        scope: canvasScopeOf(scope),
        projectId: canvasId,
        expectedVersion: input.expectedVersion,
        name: input.name,
      })
      this.audit(scope, 'rename_canvas', canvas.id, canvas.version)
      return { status: 200, body: { status: 'ok', canvas } }
    })
  }

  async saveCanvasDocument(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'save_canvas_document', true, async (scope) => {
      const input = this.parse(parseSaveCanvasDocumentBody(body), scope, 'save_canvas_document')
      const store = await this.database.store()
      const canvas = await store.saveDocument({
        scope: canvasScopeOf(scope),
        projectId: canvasId,
        expectedVersion: input.expectedVersion,
        document: input.document,
      })
      this.audit(scope, 'save_canvas_document', canvas.id, canvas.version)
      return { status: 200, body: { status: 'ok', canvas } }
    })
  }

  async copyCanvas(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'copy_canvas', true, async (scope) => {
      const input = this.parse(parseCopyCanvasBody(body), scope, 'copy_canvas')
      const store = await this.database.store()
      const canvas = await store.copy({
        scope: canvasScopeOf(scope),
        projectId: canvasId,
        expectedVersion: input.expectedVersion,
        name: input.name,
      })
      this.audit(scope, 'copy_canvas', canvas.id, canvas.version)
      return { status: 201, body: { status: 'ok', canvas } }
    })
  }

  async deleteCanvas(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'delete_canvas', true, async (scope) => {
      const input = this.parse(parseDeleteCanvasBody(body), scope, 'delete_canvas')
      const store = await this.database.store()
      const canvas = await store.softDelete({
        scope: canvasScopeOf(scope),
        projectId: canvasId,
        expectedVersion: input.expectedVersion,
      })
      this.audit(scope, 'delete_canvas', canvas.id, canvas.version)
      return { status: 200, body: { status: 'ok', canvas } }
    })
  }

  async importCanvasPackage(route: CanvasRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'import_canvas_package', true, async (scope) => {
      const input = this.parse(parseImportCanvasPackageBody(body), scope, 'import_canvas_package')
      const store = await this.database.store()
      const canvases = await store.importPackage({
        scope: canvasScopeOf(scope),
        package: input.package,
        mediaDigests: input.mediaDigests,
      })
      for (const canvas of canvases) {
        this.audit(scope, 'import_canvas_package', canvas.id, canvas.version)
      }
      return { status: 201, body: { status: 'ok', canvases } }
    })
  }

  async exportCanvasPackage(route: CanvasRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'export_canvas_package', false, async (scope) => {
      const input = this.parse(parseExportCanvasPackageBody(body), scope, 'export_canvas_package')
      const store = await this.database.store()
      const canvasPackage = await store.exportPackage({
        scope: canvasScopeOf(scope),
        projectIds: input.projectIds,
        exportedAt: input.exportedAt,
      })
      return { status: 200, body: { status: 'ok', package: canvasPackage } }
    })
  }

  private async withScope<T extends AccessResult>(
    route: CanvasRoute,
    action: string,
    writable: boolean,
    operation: (scope: CanvasHttpScope) => Promise<T>,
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
        'canvas_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
        },
        { code: 'CANVAS_WORKBENCH_FORBIDDEN', message: '画布仅属于 IC 工作台', status: 403 },
      )
    }
    const scope: CanvasHttpScope = { ...authorized, workbench: 'ic' }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof CanvasError)) throw error
      const failure = failureByCode[error.code]
      return this.guard.deny(
        action,
        'canvas_rule',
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

  private parse<T>(parsed: CanvasParseResult<T>, scope: CanvasHttpScope, action: string): T {
    if (parsed.ok) return parsed.value
    return this.guard.deny(
      action,
      parsed.tampered ? 'identity_tampering' : 'invalid_canvas_input',
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
      },
      { code: 'INVALID_CANVAS_INPUT', message: '请求参数不合法', status: 400 },
    )
  }

  private audit(scope: CanvasHttpScope, action: string, canvasId: string, version: number): void {
    this.guard.log('canvas.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      canvasId,
      version,
    })
  }
}
