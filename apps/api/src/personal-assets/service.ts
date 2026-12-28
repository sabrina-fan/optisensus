import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { AssetDatabaseService } from '../asset-database.service.js'
import { AccessGuard } from '../access-guard.js'
import { CanvasDatabaseService } from '../canvas-database.service.js'
import { CanvasError } from '../canvas/index.js'
import { IdentityService } from '../identity.service.js'
import { PersonalAssetsDatabaseService } from '../personal-assets-database.service.js'
import { PlatformAssetsClient } from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { callerOf, scopeOf, type PersonalAssetOperations } from './common.js'
import { fetchPersonalVersionBytes } from './storage.js'
import { PersonalAssetError } from './errors.js'
import { parseAssetPackage } from './package.js'
import {
  parseCreateEntryBody,
  parseDeleteBody,
  parseEntryFilter,
  parseExportBody,
  parseGrantBody,
  parseImportBody,
  parseReconcileBody,
  parseReferenceBody,
  parseSyncBody,
  parseUpdatePatch,
} from './policy.js'
import {
  withPersonalAssetsScope,
  type PersonalAssetsRequestRoute,
  type PersonalAssetsScopeDeps,
} from './scope.js'
import { createMediaEntry, createTextEntry } from './service-create.js'
import { exportPersonalPackage, issueEntryReadGrant } from './service-files.js'
import { importPersonalPackage } from './service-import.js'
import { addPersonalReference, removePersonalReference } from './service-references.js'
import { deletePersonalEntry, syncPersonalEntries, updatePersonalEntry } from './service-sync.js'
import { drainPersonalOutbox } from './storage.js'
import type { PersonalAssetStore } from './store.js'
import type { PersonalAssetContext, PersonalAssetScope } from './types.js'
import { entryView, filterEntries, receiptView, referenceView } from './views.js'

export type PersonalAssetsRoute = PersonalAssetsRequestRoute

@Injectable()
export class PersonalAssetsService {
  private readonly guard = new AccessGuard()
  private readonly deps: PersonalAssetsScopeDeps

  constructor(
    @Inject(WorkbenchAccessService) workbench: WorkbenchAccessService,
    @Inject(PersonalAssetsDatabaseService) private readonly database: PersonalAssetsDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(CanvasDatabaseService) private readonly canvases: CanvasDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {
    this.deps = { workbench, guard: this.guard }
  }

  private platformFor(): PlatformAssetsClient {
    const platform = resolveApiConfig(process.env).platform
    return new PlatformAssetsClient(platform, this.identity.serviceJwtConfig())
  }

  private ops(scope: PersonalAssetScope, store: PersonalAssetStore): PersonalAssetOperations {
    return { platform: this.platformFor(), caller: callerOf(scope), store, scope }
  }

  private withScope(
    route: PersonalAssetsRoute,
    action: string,
    writable: boolean,
    operation: (context: PersonalAssetContext) => Promise<AccessResult>,
  ): Promise<AccessResult> {
    return withPersonalAssetsScope(this.deps, route, action, writable, operation)
  }

  async list(route: PersonalAssetsRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_list', false, async (context) => {
      const filter = parseEntryFilter(query)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const snapshot = await store.snapshot(scope)
      const filtered = filterEntries(snapshot.entries, filter)
      return {
        status: 200,
        body: {
          status: 'ok',
          entries: filtered.map(entryView),
          receipt: receiptView(snapshot.receipt),
          count: filtered.length,
          total: snapshot.entries.length,
        },
      }
    })
  }

  private async checkModel(route: PersonalAssetsRoute, scope: PersonalAssetScope) {
    const current = await this.deps.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'personal_assets_model',
      true,
    )
    if (current.userId !== scope.userId || current.ownerNamespace !== scope.ownerNamespace)
      throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  }

  async model(route: PersonalAssetsRoute, entryId: string): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_model', true, async (context) => {
      const scope = scopeOf(context)
      const store = await this.database.store()
      const entry = await store.entry(scope, entryId)
      if (entry?.kind !== 'model' || !entry.file) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
      const bytes = await fetchPersonalVersionBytes(this.platformFor(), callerOf(scope), entry.file)
      await this.checkModel(route, scope)
      if ((await store.entry(scope, entryId))?.assetVersionId !== entry.assetVersionId)
        throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
      return { status: 200, body: { status: 'ok', entryId, contentBase64: bytes.toString('base64') } }
    })
  }

  async createEntry(route: PersonalAssetsRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_create_entry', true, async (context) => {
      const input = parseCreateEntryBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const now = new Date()
      const ops = this.ops(scope, store)
      const result =
        input.kind === 'text'
          ? await createTextEntry(store, scope, input, now)
          : await createMediaEntry(ops, input, now, () => this.checkModel(route, scope))
      const entry = result.created[0]
      if (!entry) throw new Error('personal asset create returned no entry')
      return {
        status: 201,
        body: { status: 'ok', entry: entryView(entry), receipt: receiptView(result.receipt) },
      }
    })
  }

  async updateEntry(route: PersonalAssetsRoute, entryId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_update_entry', true, async (context) => {
      const patch = parseUpdatePatch(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const result = await updatePersonalEntry(store, scope, entryId, patch, new Date())
      return {
        status: 200,
        body: {
          status: 'ok',
          entry: entryView(result.entry),
          receipt: receiptView(result.receipt),
        },
      }
    })
  }

  async deleteEntry(route: PersonalAssetsRoute, entryId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_delete_entry', true, async (context) => {
      parseDeleteBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const result = await deletePersonalEntry(this.ops(scope, store), entryId, new Date())
      return {
        status: 200,
        body: {
          status: 'ok',
          deleted: { entryId, removed: result.removed },
          outbox: result.outbox,
          receipt: receiptView(result.receipt),
        },
      }
    })
  }

  async sync(route: PersonalAssetsRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_sync', true, async (context) => {
      const input = parseSyncBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const result = await syncPersonalEntries(this.ops(scope, store), input, new Date())
      return {
        status: 200,
        body: {
          status: 'ok',
          entries: result.entries.map(entryView),
          edited: result.edited,
          removed: result.removed,
          missing: result.missing,
          outbox: result.outbox,
          receipt: receiptView(result.receipt),
        },
      }
    })
  }

  async importPackage(route: PersonalAssetsRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_import', true, async (context) => {
      const input = parseImportBody(body)
      const parsed = parseAssetPackage(input.archive, input.declaredSha256)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const outcome = await importPersonalPackage(this.ops(scope, store), parsed, new Date())
      const entryIds = outcome.created.created.map((entry) => entry.id)
      return {
        status: 201,
        body: {
          status: 'ok',
          imported: { count: entryIds.length, entryIds, fileCount: outcome.parsed.files.length },
          entries: outcome.created.created.map(entryView),
          receipt: receiptView(outcome.created.receipt),
        },
      }
    })
  }

  async exportPackage(route: PersonalAssetsRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_export', false, async (context) => {
      const input = parseExportBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const outcome = await exportPersonalPackage(this.ops(scope, store), input, new Date())
      const built = outcome.package
      return {
        status: 200,
        body: {
          status: 'ok',
          package: {
            fileName: built.fileName,
            mimeType: built.mimeType,
            byteSize: built.byteSize,
            sha256: built.sha256,
            contentBase64: built.zip.toString('base64'),
            assets: built.assets,
            files: built.files,
          },
          receipt: receiptView(outcome.receipt),
        },
      }
    })
  }

  async readGrant(route: PersonalAssetsRoute, entryId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_read_grant', false, async (context) => {
      const purpose = parseGrantBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const grant = await issueEntryReadGrant(this.ops(scope, store), entryId, purpose)
      return { status: 201, body: { status: 'ok', grant } }
    })
  }

  async createReference(route: PersonalAssetsRoute, entryId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_create_reference', true, async (context) => {
      const input = parseReferenceBody(body)
      const scope = scopeOf(context)
      const canvasStore = await this.canvases.store()
      let canvasVersion: number
      try {
        const canvas = await canvasStore.open({
          scope: {
            workspaceId: scope.workspaceId,
            ownerNamespace: scope.ownerNamespace,
            workbench: 'ic',
          },
          projectId: input.canvasId,
        })
        canvasVersion = canvas.version
        if (!canvas.document.nodes.some((node) => node.id === input.nodeId)) {
          throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
        }
      } catch (error) {
        if (error instanceof PersonalAssetError) throw error
        if (error instanceof CanvasError) throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
        throw error
      }
      const store = await this.database.store()
      const outcome = await addPersonalReference(
        { ...this.ops(scope, store), assetStore: await this.assets.store() },
        { entryId, ...input, canvasVersion },
        new Date(),
      )
      return {
        status: outcome.created ? 201 : 200,
        body: {
          status: 'ok',
          reference: referenceView(outcome.reference),
          receipt: receiptView(outcome.receipt),
        },
      }
    })
  }

  async deleteReference(
    route: PersonalAssetsRoute,
    entryId: string,
    referenceId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_delete_reference', true, async (context) => {
      parseDeleteBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const outcome = await removePersonalReference(
        this.ops(scope, store),
        { entryId, referenceId },
        new Date(),
      )
      return {
        status: 200,
        body: {
          status: 'ok',
          reference: referenceView(outcome.reference),
          outbox: outcome.outbox,
          receipt: receiptView(outcome.receipt),
        },
      }
    })
  }

  async reconcile(route: PersonalAssetsRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'personal_assets_reconcile', true, async (context) => {
      parseReconcileBody(body)
      const scope = scopeOf(context)
      const store = await this.database.store()
      const outbox = await drainPersonalOutbox(this.platformFor(), callerOf(scope), store, scope)
      return { status: 200, body: { status: 'ok', outbox } }
    })
  }
}
