import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.ts'
import { AccessGuard } from './access-guard.ts'
import { AccessDatabaseService } from './access-database.service.ts'
import { AssetDatabaseService } from './asset-database.service.ts'
import { ImportsDatabaseService } from './imports-database.service.ts'
import { executeImport } from './imports-executor.ts'
import {
  parseConfirmBody,
  parseImportArchive,
  parsePreflightBody,
  sha256Hex,
  type ParsedImportArchive,
  type ParsedImportProject,
} from './imports/index.ts'
import { enrichPreflightReport } from './imports-preflight.ts'
import type { ImportPreflightRecord, ImportsStore, ProjectImportRecord } from './imports-store.ts'
import { importRecordView } from './imports-view.ts'
import { IdentityService } from './identity.service.ts'
import { PlatformAssetsClient } from './platform-assets.client.ts'
import { resolveApiConfig } from './platform-readiness.ts'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.ts'

export type ImportsRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

type ImportConflict = {
  sourceProjectId: string
  sourceVersion: string
  existingImportId: string
  existingProjectId: string
}

type ExistingResolution = {
  byKey: Map<string, ProjectImportRecord>
  newProjects: ParsedImportProject[]
  conflicts: ImportConflict[]
}

function sourceKeyOf(project: { sourceProjectId: string; sourceVersion: string }): string {
  return `${project.sourceProjectId}\u0000${project.sourceVersion}`
}

function projectKeyOf(project: ParsedImportProject): string {
  return sourceKeyOf({ sourceProjectId: project.sourceId, sourceVersion: project.sourceVersion })
}

function scopeFields(scope: AuthorizedWorkbenchScope): Record<string, unknown> {
  return {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
  }
}

function mismatchResult(): AccessResult {
  return {
    status: 409,
    body: { code: 'IMPORT_PREFLIGHT_MISMATCH', message: '归档内容与预检不一致，请重新预检' },
  }
}

function conflictResult(conflicts: readonly ImportConflict[]): AccessResult {
  return {
    status: 409,
    body: {
      code: 'IMPORT_SOURCE_CONFLICT',
      message: '相同来源项目版本已存在不同内容',
      conflicts: [...conflicts],
    },
  }
}

function orderedImportViews(
  projects: readonly ParsedImportProject[],
  byKey: ReadonlyMap<string, ProjectImportRecord>,
): Record<string, unknown>[] {
  return projects.map((project) => {
    const record = byKey.get(projectKeyOf(project))
    if (record === undefined) throw new Error('导入结果缺失')
    return importRecordView(record)
  })
}

async function resolveExistingImports(
  store: ImportsStore,
  scope: AuthorizedWorkbenchScope,
  projects: readonly ParsedImportProject[],
): Promise<ExistingResolution> {
  const byKey = new Map<string, ProjectImportRecord>()
  const newProjects: ParsedImportProject[] = []
  const conflicts: ImportConflict[] = []
  for (const project of projects) {
    const existing = await store.importBySource(scope, project.sourceId, project.sourceVersion)
    if (!existing) {
      newProjects.push(project)
      continue
    }
    if (existing.sourceDigest !== project.sourceDigest) {
      conflicts.push({
        sourceProjectId: project.sourceId,
        sourceVersion: project.sourceVersion,
        existingImportId: existing.id,
        existingProjectId: existing.projectId,
      })
    } else {
      byKey.set(projectKeyOf(project), existing)
    }
  }
  return { byKey, newProjects, conflicts }
}

@Injectable()
export class ImportsService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly accessDatabase: AccessDatabaseService,
    @Inject(AssetDatabaseService) private readonly assetsDatabase: AssetDatabaseService,
    @Inject(ImportsDatabaseService) private readonly importsDatabase: ImportsDatabaseService,
    @Inject(WorkbenchAccessService) private readonly access: WorkbenchAccessService,
  ) {}

  private platform(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private audit(
    outcome: string,
    action: string,
    scope: AuthorizedWorkbenchScope,
    extra: Record<string, unknown> = {},
  ): void {
    this.guard.log('imports.audit', { outcome, action, ...scopeFields(scope), ...extra })
  }

  async preflight(route: ImportsRoute, body: unknown): Promise<AccessResult> {
    const scope = await this.access.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'preflight_import',
      true,
    )
    const fields = scopeFields(scope)
    const input = this.guard.parseBody(parsePreflightBody(body), 'preflight_import', fields)
    const parsed = parseImportArchive(input.archive, {
      workbench: scope.workbench,
      fileName: input.fileName,
      includeAccountData: input.includeAccountData,
      ...(input.archiveSha256 === undefined ? {} : { archiveSha256: input.archiveSha256 }),
    })
    if (!parsed.report.ready) {
      this.audit('rejected', 'preflight_import', scope, {
        archiveSha256: parsed.archiveSha256,
        findingCount: parsed.report.findings.length,
      })
      return {
        status: 422,
        body: {
          code: 'IMPORT_ARCHIVE_REJECTED',
          message: '历史工程归档未通过预检',
          report: parsed.report,
        },
      }
    }
    const assetStore = await this.assetsDatabase.store()
    const report = await enrichPreflightReport(parsed.report, parsed.projects, assetStore, scope)
    const store = await this.importsDatabase.store()
    const record = await store.createPreflight({
      id: `ipf_${randomUUID()}`,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      createdByUserId: scope.userId,
      archiveSha256: parsed.archiveSha256,
      archiveByteSize: parsed.archiveByteSize,
      archiveFileName: input.fileName,
      format: parsed.format.kind,
      formatVersion: parsed.format.version ?? 1,
      manifestHash: parsed.manifestHash,
      includeAccountData: input.includeAccountData,
      report,
    })
    this.audit('ok', 'preflight_import', scope, {
      preflightId: record.id,
      archiveSha256: parsed.archiveSha256,
      format: parsed.format.kind,
      projectCount: parsed.projects.length,
    })
    return {
      status: 201,
      body: { status: 'ok', preflight: { id: record.id, ...report } },
    }
  }

  private async verifyPreflightArchive(
    preflight: ImportPreflightRecord,
    input: { archive: Buffer; archiveSha256?: string },
  ): Promise<ParsedImportArchive | null> {
    if (input.archiveSha256 !== undefined && input.archiveSha256.toLowerCase() !== preflight.archiveSha256) {
      return null
    }
    if (sha256Hex(input.archive) !== preflight.archiveSha256) return null
    if (input.archive.length !== preflight.archiveByteSize) return null
    const parsed = parseImportArchive(input.archive, {
      workbench: preflight.workbench,
      fileName: preflight.archiveFileName,
      includeAccountData: preflight.includeAccountData,
    })
    if (!parsed.report.ready) return null
    if (parsed.manifestHash !== preflight.manifestHash) return null
    if (parsed.format.kind !== preflight.format) return null
    if ((parsed.format.version ?? 1) !== preflight.formatVersion) return null
    return parsed
  }

  private async completedPreflightResult(
    store: ImportsStore,
    scope: AuthorizedWorkbenchScope,
    preflightId: string,
    parsed: ParsedImportArchive,
  ): Promise<AccessResult> {
    const resolved = await resolveExistingImports(store, scope, parsed.projects)
    if (resolved.conflicts.length > 0) return conflictResult(resolved.conflicts)
    if (resolved.newProjects.length > 0) {
      return {
        status: 409,
        body: { code: 'IMPORT_PREFLIGHT_STALE', message: '预检已完成，不能再次执行导入' },
      }
    }
    this.audit('idempotent', 'confirm_import', scope, {
      preflightId,
      importCount: resolved.byKey.size,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        idempotent: true,
        preflightId,
        imports: orderedImportViews(parsed.projects, resolved.byKey),
      },
    }
  }

  private async performClaimedImport(
    scope: AuthorizedWorkbenchScope,
    preflight: ImportPreflightRecord,
    parsed: ParsedImportArchive,
    existing: ReadonlyMap<string, ProjectImportRecord>,
    newProjects: readonly ParsedImportProject[],
  ): Promise<AccessResult> {
    const accessStore = await this.accessDatabase.store()
    const assetStore = await this.assetsDatabase.store()
    const store = await this.importsDatabase.store()
    const result = await executeImport(
      {
        scope: {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: scope.workbench,
        },
        userId: scope.userId,
        preflight,
        parsed,
        newProjects,
        caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
      },
      {
        assetStore,
        accessStore,
        importsStore: store,
        platform: this.platform(),
      },
    )
    const byKey = new Map(existing)
    for (const record of result.records) byKey.set(sourceKeyOf(record), record)
    this.audit('ok', 'confirm_import', scope, {
      preflightId: preflight.id,
      importCount: result.records.length,
      projectIds: result.records.map((record) => record.projectId),
    })
    return {
      status: 201,
      body: {
        status: 'ok',
        idempotent: false,
        preflightId: preflight.id,
        imports: orderedImportViews(parsed.projects, byKey),
      },
    }
  }

  async confirm(route: ImportsRoute, body: unknown): Promise<AccessResult> {
    const scope = await this.access.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'confirm_import',
      true,
    )
    const input = this.guard.parseBody(parseConfirmBody(body), 'confirm_import', scopeFields(scope))
    const store = await this.importsDatabase.store()
    const preflight = await store.preflightById(input.preflightId, scope)
    if (!preflight) {
      return {
        status: 404,
        body: { code: 'IMPORT_PREFLIGHT_NOT_FOUND', message: '预检不存在或无权访问' },
      }
    }
    const parsed = await this.verifyPreflightArchive(preflight, input)
    if (parsed === null) return mismatchResult()
    const resolved = await resolveExistingImports(store, scope, parsed.projects)
    if (resolved.conflicts.length > 0) return conflictResult(resolved.conflicts)
    if (resolved.newProjects.length === 0) {
      await store.markPreflightCompleted(preflight.id, scope)
      return this.completedPreflightResult(store, scope, preflight.id, parsed)
    }
    const claim = await store.claimPreflight(preflight.id, scope)
    if (claim === 'missing') {
      return {
        status: 404,
        body: { code: 'IMPORT_PREFLIGHT_NOT_FOUND', message: '预检不存在或无权访问' },
      }
    }
    if (claim === 'processing') {
      return {
        status: 409,
        body: { code: 'IMPORT_IN_PROGRESS', message: '该预检正在导入中，请稍后重试' },
      }
    }
    if (claim === 'completed') {
      return this.completedPreflightResult(store, scope, preflight.id, parsed)
    }
    try {
      return await this.performClaimedImport(scope, preflight, parsed, resolved.byKey, resolved.newProjects)
    } catch (error) {
      this.audit('failed', 'confirm_import', scope, {
        preflightId: preflight.id,
        reason: error instanceof Error ? error.name : 'Unknown',
      })
      throw error
    }
  }

  async getImport(route: ImportsRoute, importId: string): Promise<AccessResult> {
    const scope = await this.access.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'read_import',
      false,
    )
    const store = await this.importsDatabase.store()
    const record = await store.importById(importId, scope)
    if (!record) {
      return {
        status: 404,
        body: { code: 'IMPORT_NOT_FOUND', message: '导入记录不存在或无权访问' },
      }
    }
    return { status: 200, body: { status: 'ok', import: importRecordView(record) } }
  }
}
