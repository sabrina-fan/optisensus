import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { decodableEditorMedia } from './editor-media-validation.js'
import { AccessGuard } from './access-guard.js'
import { LibraryAssetGateway } from './library-asset-gateway.js'
import { buildComparison } from './library/comparison.js'
import { LibraryError } from './library/errors.js'
import { probeMedia, takeKeyOf } from './library/media-probe.js'
import {
  parseCompareBody,
  parseLeaseTtlMs,
  parseListQuery,
  parseSelectionBody,
  isLibraryItemId,
  isLibraryJobId,
} from './library/policy.js'
import { jobView, itemOptionsView, itemView } from './library/views.js'
import type { LibraryItemRecord } from './library/types.js'
import {
  gatewayContextOf,
  jobFromTransition,
  libraryFailureByCode,
  libraryScopeOf,
  parseOrInvalid,
  selectionPlan,
  sha256Hex,
  sourceOfItem,
  uploadBytes,
  uploadMetadataOf,
  type LibraryRoute,
  type UploadHeaderBag,
} from './library-http-support.js'
import type { NewLibraryItem } from './library/records.js'
import { LibraryDatabaseService } from './library-database.service.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

const LIBRARY_INSTANCE_ID = randomUUID()

type ServiceScope = AuthorizedWorkbenchScope & { workbench: 'cy'; projectId: string }

type UploadedDraftInput = {
  bytes: Buffer
  sha256: string
  metadata: ReturnType<typeof uploadMetadataOf>
  probe: ReturnType<typeof probeMedia>
  takeKey: string
  source: Awaited<ReturnType<LibraryAssetGateway['registerAsset']>>
}

function uploadedDraft(scope: ServiceScope, input: UploadedDraftInput): NewLibraryItem {
  const { bytes, sha256, metadata, probe, takeKey, source } = input
  return {
    id: `lit_${randomUUID()}`,
    scope: libraryScopeOf(scope),
    relativePath: metadata.relativePath.path,
    fileName: metadata.relativePath.fileName,
    kind: metadata.kind,
    category: metadata.category,
    purpose: metadata.purpose,
    bookId: metadata.bookId,
    sha256,
    byteSize: bytes.length,
    contentType: metadata.contentType,
    takeKey,
    durationMs: probe.durationMs,
    width: probe.width,
    height: probe.height,
    corrupt: probe.corrupt,
    asset: {
      assetId: source.assetId,
      versionLinkId: source.versionLinkId,
      versionId: source.versionId,
      referenceId: source.referenceId,
    },
    createdByUserId: scope.userId,
  }
}

@Injectable()
export class LibraryService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(LibraryDatabaseService) private readonly database: LibraryDatabaseService,
    @Inject(LibraryAssetGateway) private readonly gateway: LibraryAssetGateway,
  ) {}

  async listItems(route: LibraryRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_library_items', false, async (scope) => {
      const filter = parseOrInvalid(parseListQuery(query))
      const store = await this.database.store()
      const items = await store.listItems(libraryScopeOf(scope), filter)
      return {
        status: 200,
        body: { status: 'ok', items: items.map(itemView), options: itemOptionsView() },
      }
    })
  }

  async compareSelection(route: LibraryRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'compare_library_selection', false, async (scope) => {
      const input = parseOrInvalid(parseCompareBody(body))
      const store = await this.database.store()
      const remote = await store.listItems(libraryScopeOf(scope), {})
      return { status: 200, body: { status: 'ok', comparison: buildComparison(input.files, remote) } }
    })
  }

  async uploadItem(route: LibraryRoute, body: unknown, headers: UploadHeaderBag): Promise<AccessResult> {
    return this.withScope(route, 'upload_library_item', true, async (scope) => {
      const bytes = uploadBytes(body)
      const metadata = uploadMetadataOf(headers, bytes.length)
      const sha256 = sha256Hex(bytes)
      if (metadata.expectedSha256 !== null && metadata.expectedSha256 !== sha256) {
        throw new LibraryError('LIBRARY_DIGEST_MISMATCH', '文件内容已变化，请重新选择后再上传。')
      }
      const store = await this.database.store()
      const scopeRecord = libraryScopeOf(scope)
      const existing = await store.findItemByPath(scopeRecord, metadata.relativePath.path)
      if (existing && existing.sha256 === sha256 && existing.byteSize === bytes.length) {
        return this.reuseItem(scope, existing, metadata)
      }
      return this.storeNewUpload(scope, bytes, sha256, metadata)
    })
  }

  private async reuseItem(
    scope: ServiceScope,
    existing: LibraryItemRecord,
    metadata: ReturnType<typeof uploadMetadataOf>,
  ): Promise<AccessResult> {
    const store = await this.database.store()
    const unchanged =
      existing.category === metadata.category &&
      existing.purpose === metadata.purpose &&
      existing.bookId === metadata.bookId
    const item = unchanged
      ? existing
      : await store.updateItemMetadata(
          libraryScopeOf(scope),
          existing.id,
          { category: metadata.category, purpose: metadata.purpose, bookId: metadata.bookId },
          new Date(),
        )
    if (!item) throw new LibraryError('LIBRARY_ITEM_CONFLICT', '素材状态已变化，请刷新后重试。')
    this.audit(scope, 'upload_library_item', { itemId: item.id, uploaded: false })
    return { status: 200, body: { status: 'ok', uploaded: false, replaced: false, item: itemView(item) } }
  }

  private async storeNewUpload(
    scope: ServiceScope,
    bytes: Buffer,
    sha256: string,
    metadata: ReturnType<typeof uploadMetadataOf>,
  ): Promise<AccessResult> {
    const probe = probeMedia(metadata.contentType, bytes)
    if (metadata.contentType === 'video/webm') {
      probe.corrupt = !(await decodableEditorMedia(metadata.contentType, bytes))
    }
    const takeKey = takeKeyOf(bytes)
    const context = gatewayContextOf(scope)
    const source = await this.gateway.registerAsset({
      context,
      bytes,
      fileName: metadata.relativePath.fileName,
      relativePath: metadata.relativePath.path,
      kind: metadata.kind,
      contentType: metadata.contentType,
    })
    const draft = uploadedDraft(scope, { bytes, sha256, metadata, probe, takeKey, source })
    const store = await this.database.store()
    let saved: Awaited<ReturnType<typeof store.replaceItem>>
    try {
      saved = await store.replaceItem(libraryScopeOf(scope), draft, new Date())
    } catch (error) {
      await this.gateway.discardSource(context, source).catch(() => undefined)
      if (error instanceof LibraryError) throw error
      throw new LibraryError('LIBRARY_UPLOAD_FAILED', '素材保存失败，请稍后重试。')
    }
    if (saved.previous) {
      await this.gateway.discardSource(context, sourceOfItem(saved.previous)).catch(() => undefined)
    }
    this.audit(scope, 'upload_library_item', { itemId: saved.item.id, uploaded: true })
    return {
      status: 201,
      body: {
        status: 'ok',
        uploaded: true,
        replaced: saved.previous !== null,
        item: itemView(saved.item),
      },
    }
  }

  async deleteItem(route: LibraryRoute, itemId: string): Promise<AccessResult> {
    return this.withScope(route, 'delete_library_item', true, async (scope) => {
      if (!isLibraryItemId(itemId)) throw new LibraryError('INVALID_LIBRARY_INPUT', '请求参数不合法')
      const store = await this.database.store()
      const removed = await store.removeItem(libraryScopeOf(scope), itemId)
      if (!removed) throw new LibraryError('LIBRARY_ITEM_NOT_FOUND', '素材不存在或无权访问')
      await this.gateway.discardSource(gatewayContextOf(scope), sourceOfItem(removed)).catch(() => undefined)
      this.audit(scope, 'delete_library_item', { itemId })
      return { status: 200, body: { status: 'ok', removed: true, itemId } }
    })
  }

  async prepareSelection(route: LibraryRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'prepare_library_selection', true, async (scope) => {
      const input = parseOrInvalid(parseSelectionBody(body))
      const store = await this.database.store()
      const jobId = input.jobId ?? `sel_${randomUUID()}`
      const now = new Date()
      const job = await store.reserveJob({
        id: jobId,
        scope: libraryScopeOf(scope),
        bookId: input.bookId,
        batchId: input.batchId,
        purpose: input.purpose,
        ownerInstanceId: LIBRARY_INSTANCE_ID,
        createdByUserId: scope.userId,
        leaseTtlMs: parseLeaseTtlMs(),
        now,
        plan: (snapshot) => selectionPlan(input, jobId, snapshot),
      })
      if (!job) {
        return { status: 200, body: { status: 'ok', job: null, shots: [] } }
      }
      this.audit(scope, 'prepare_library_selection', { jobId: job.id, shotCount: job.shots.length })
      return { status: 201, body: { status: 'ok', job: jobView(job) } }
    })
  }

  async commitJob(route: LibraryRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'commit_library_selection', true, async (scope) => {
      if (!isLibraryJobId(jobId)) throw new LibraryError('INVALID_LIBRARY_INPUT', '请求参数不合法')
      const store = await this.database.store()
      const job = jobFromTransition(await store.commitJob(libraryScopeOf(scope), jobId, new Date()))
      this.audit(scope, 'commit_library_selection', { jobId: job.id })
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  async cancelJob(route: LibraryRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'cancel_library_selection', true, async (scope) => {
      if (!isLibraryJobId(jobId)) throw new LibraryError('INVALID_LIBRARY_INPUT', '请求参数不合法')
      const store = await this.database.store()
      const job = jobFromTransition(await store.cancelJob(libraryScopeOf(scope), jobId, new Date()))
      this.audit(scope, 'cancel_library_selection', { jobId: job.id })
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  private async withScope<T extends AccessResult>(
    route: LibraryRoute,
    action: string,
    writable: boolean,
    operation: (scope: ServiceScope) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action,
      },
      writable,
    )
    if (authorized.workbench !== 'cy') {
      this.guard.deny(
        action,
        'library_workbench_forbidden',
        { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
        { code: 'LIBRARY_WORKBENCH_FORBIDDEN', message: '素材库仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: ServiceScope = {
      ...authorized,
      workbench: 'cy',
      projectId: authorized.project.id,
    }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof LibraryError)) throw error
      const failure = libraryFailureByCode[error.code]
      return this.guard.deny(
        action,
        'library_rule',
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          projectId: scope.projectId,
          code: error.code,
        },
        { code: error.code, status: failure.status, message: error.message || failure.message },
      )
    }
  }

  private audit(scope: ServiceScope, action: string, fields: Readonly<Record<string, unknown>>): void {
    this.guard.log('library.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      projectId: scope.projectId,
      ...fields,
    })
  }
}
