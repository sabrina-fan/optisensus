import { Inject, Injectable } from '@nestjs/common'
import { AccessError, type AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { exportCanvasArchive as runCanvasArchiveExport } from './canvas-archive-export.ts'
import { importCanvasArchive as runCanvasArchiveImport } from './canvas-archive-import.ts'
import { captureCanvasFrame as runCanvasFrameCapture } from './canvas-frame-capture.js'
import { previewCanvasMedia } from './canvas-archive-preview.js'
import { prepareCanvasArchiveImport } from './canvas-http-archive.ts'
import {
  parseCaptureCanvasFrameBody,
  parseCopyCanvasBody,
  parseCreateCanvasBody,
  parseDeleteCanvasBody,
  parseExportCanvasPackageBody,
  parseImportCanvasArchiveBody,
  parseImportCanvasPackageBody,
  parseListCanvasesQuery,
  parseMediaPreviewQuery,
  parseRenameCanvasBody,
  parseSaveCanvasDocumentBody,
  type CanvasParseResult,
} from './canvas-http-policy.js'
import { CanvasError, type CanvasErrorCode, type CanvasScope } from './canvas/index.js'
import { IdentityService } from './identity.service.js'
import { parseImportArchive } from './imports/index.ts'
import { PlatformAssetsClient } from './platform-assets.client.ts'
import { resolveApiConfig } from './platform-readiness.ts'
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
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private platform(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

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

  async captureCanvasFrame(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'capture_canvas_frame', true, async (scope) => {
      const input = this.parse(parseCaptureCanvasFrameBody(body), scope, 'capture_canvas_frame')
      try {
        const store = await this.database.store()
        const assetStore = await this.assets.store()
        const result = await runCanvasFrameCapture({
          scope,
          canvasId,
          body: input,
          store,
          assetStore,
          platform: this.platform(),
          identity: this.identity,
        })
        const canvas = result.body as { readonly canvas?: { readonly id: string; readonly version: number } }
        if (canvas.canvas) {
          this.audit(scope, 'capture_canvas_frame', canvas.canvas.id, canvas.canvas.version)
        }
        return result
      } catch (error) {
        if (error instanceof AccessError) {
          this.auditRejected(scope, 'capture_canvas_frame', error.code)
        }
        throw error
      }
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

  async importCanvasArchive(route: CanvasRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'import_canvas_archive', true, async (scope) => {
      const input = this.parse(parseImportCanvasArchiveBody(body), scope, 'import_canvas_archive')
      const parsed = parseImportArchive(input.archive, {
        workbench: 'ic',
        fileName: input.fileName,
        includeAccountData: false,
        ...(input.archiveSha256 === undefined ? {} : { archiveSha256: input.archiveSha256 }),
      })
      const prepared = prepareCanvasArchiveImport(parsed)
      if (!prepared.ok) {
        this.auditRejected(scope, 'import_canvas_archive', 'CANVAS_ARCHIVE_REJECTED')
        return prepared.result
      }
      const store = await this.database.store()
      const assetStore = await this.assets.store()
      const canvases = await runCanvasArchiveImport(
        {
          scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace },
          parsed: prepared.parsed,
          projects: prepared.projects,
          caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
        },
        { canvasStore: store, assetStore, platform: this.platform() },
      )
      for (const canvas of canvases) {
        this.audit(scope, 'import_canvas_archive', canvas.id, canvas.version)
      }
      return { status: 201, body: { status: 'ok', canvases, report: parsed.report } }
    })
  }

  async previewMedia(
    route: CanvasRoute,
    canvasId: string,
    query: unknown,
    range: string | undefined,
  ): Promise<AccessResult> {
    return this.withScope(route, 'preview_canvas_media', false, async (scope) => {
      const input = this.parse(parseMediaPreviewQuery(query), scope, 'preview_canvas_media')
      const store = await this.database.store()
      return previewCanvasMedia({
        open: () => store.open({ scope: canvasScopeOf(scope), projectId: canvasId }),
        reauthorize: () =>
          this.workbench.authorizeScope(
            route.workspaceId,
            route.workbench,
            route.cookieHeader,
            'preview_canvas_media',
          ),
        version: input.version,
        nodeId: input.nodeId,
        range,
        scope,
        assets: await this.assets.store(),
        platform: this.platform(),
        baseUrl: resolveApiConfig(process.env).platform.baseUrl,
      })
    })
  }

  async exportCanvasArchive(route: CanvasRoute, canvasId: string): Promise<AccessResult> {
    return this.withScope(route, 'export_canvas_archive', false, async (scope) => {
      const store = await this.database.store()
      const assetStore = await this.assets.store()
      const exported = await runCanvasArchiveExport(
        {
          scope: canvasScopeOf(scope),
          projectId: canvasId,
          caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
        },
        { canvasStore: store, assetStore, platform: this.platform() },
      )
      if (!exported.ok) {
        if (exported.kind === 'too_large') {
          this.auditRejected(scope, 'export_canvas_archive', 'CANVAS_ARCHIVE_TOO_LARGE')
          return {
            status: 413,
            body: { code: 'CANVAS_ARCHIVE_TOO_LARGE', message: '画布归档超过大小上限' },
          }
        }
        this.auditRejected(scope, 'export_canvas_archive', 'CANVAS_MEDIA_UNAVAILABLE')
        return {
          status: 409,
          body: { code: 'CANVAS_MEDIA_UNAVAILABLE', message: '画布媒体无法导出', issues: exported.issues },
        }
      }
      this.audit(scope, 'export_canvas_archive', exported.canvas.id, exported.canvas.version)
      return {
        status: 200,
        body: exported.archive,
        contentType: 'application/zip',
        headers: {
          'Content-Disposition': `attachment; filename="${exported.fileName}"`,
          'X-Canvas-Version': String(exported.canvas.version),
        },
      }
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

  private auditRejected(scope: CanvasHttpScope, action: string, code: string): void {
    this.guard.log('canvas.audit', {
      outcome: 'rejected',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      code,
    })
  }
}
