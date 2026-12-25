import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { DeliveryService } from '../delivery.service.js'
import { sha256Hex } from './canonical.ts'
import { ScriptVideoDatabaseService } from './database.service.ts'
import { ScriptVideoError } from './errors.ts'
import { ownerScopeOf, type ScriptVideoHttpScope, type ScriptVideoRoute } from './http-support.ts'
import { parseEmptyBody } from './policy.ts'
import { ScriptVideoPlatformService } from './platform.service.ts'
import type { ScriptVideoRenderRecord } from './types.ts'
import { renderView } from './views.ts'

const ARCHIVE_MAX_BYTES = 262_144
const ARCHIVE_ITEM_KEY = 'video'

type ArchiveItem = { id: string; itemKey: string; status: string }
type ArchiveBody = { archive?: { id: string; status: string; items?: ArchiveItem[] } }

function archiveBodyOf(result: AccessResult): ArchiveBody {
  return typeof result.body === 'object' && result.body !== null ? (result.body as ArchiveBody) : {}
}

@Injectable()
export class ScriptVideoArchivesService {
  constructor(
    @Inject(ScriptVideoDatabaseService) private readonly database: ScriptVideoDatabaseService,
    @Inject(ScriptVideoPlatformService) private readonly platform: ScriptVideoPlatformService,
    @Inject(DeliveryService) private readonly delivery: DeliveryService,
  ) {}

  private async requireRender(scope: ScriptVideoHttpScope, copyId: string, renderId: string) {
    const store = await this.database.store()
    const record = await store.findRender(ownerScopeOf(scope), copyId, renderId)
    if (!record) throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    return { store, record }
  }

  private async loadArchived(scope: ScriptVideoHttpScope, copyId: string, renderId: string, body: unknown) {
    parseEmptyBody(body)
    const loaded = await this.requireRender(scope, copyId, renderId)
    if (loaded.record.archiveId === null) {
      throw new ScriptVideoError('SCRIPT_VIDEO_ARCHIVE_NOT_READY', '请先生成可归档的渲染结果')
    }
    return { ...loaded, archiveId: loaded.record.archiveId }
  }

  private requireArchivable(record: ScriptVideoRenderRecord): void {
    if (
      record.status !== 'succeeded' ||
      record.outputVersionId === null ||
      record.outputSha256 === null ||
      record.outputBytes === null ||
      record.fileName === null
    ) {
      throw new ScriptVideoError('SCRIPT_VIDEO_ARCHIVE_NOT_READY', '请先生成可归档的渲染结果')
    }
    if (record.outputBytes > ARCHIVE_MAX_BYTES) {
      throw new ScriptVideoError('SCRIPT_VIDEO_ARCHIVE_NOT_READY', '渲染结果超过归档大小上限')
    }
  }

  private async archiveBytes(scope: ScriptVideoHttpScope, record: ScriptVideoRenderRecord): Promise<Buffer> {
    const caller = this.platform.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId })
    const bytes = await this.platform.downloadOutput(caller, record.outputVersionId!)
    if (bytes.length !== record.outputBytes || sha256Hex(bytes) !== record.outputSha256) {
      throw new ScriptVideoError('SCRIPT_VIDEO_PLATFORM_FAILED', '渲染结果与记录不一致')
    }
    return bytes
  }

  private archiveRequest(record: ScriptVideoRenderRecord, bytes: Buffer): Record<string, unknown> {
    return {
      archiveKey: `svr-${record.id}`,
      items: [
        {
          itemKey: ARCHIVE_ITEM_KEY,
          kind: 'media',
          fileName: record.fileName,
          contentType: 'video/mp4',
          byteSize: bytes.length,
          sha256: record.outputSha256,
          contentBase64: bytes.toString('base64'),
        },
      ],
    }
  }

  async create(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    copyId: string,
    renderId: string,
    body: unknown,
  ) {
    parseEmptyBody(body)
    const { store, record } = await this.requireRender(scope, copyId, renderId)
    this.requireArchivable(record)
    if (record.archiveId !== null) {
      const existing = await this.delivery.getArchive(route, record.archiveId)
      return {
        status: 200,
        body: {
          status: 'ok',
          reused: true,
          archive: archiveBodyOf(existing).archive,
          render: renderView(record),
        },
      }
    }
    const bytes = await this.archiveBytes(scope, record)
    const created: AccessResult = await this.delivery.createArchive(route, this.archiveRequest(record, bytes))
    const archive = archiveBodyOf(created).archive
    if (!archive?.id) throw new ScriptVideoError('SCRIPT_VIDEO_PLATFORM_FAILED', '归档服务未返回归档记录')
    const updated = await store.updateRender(ownerScopeOf(scope), record.id, { archiveId: archive.id })
    return {
      status: 201,
      body: { status: 'ok', reused: false, archive, render: renderView(updated) },
    }
  }

  async get(route: ScriptVideoRoute, scope: ScriptVideoHttpScope, copyId: string, renderId: string) {
    const { record, archiveId } = await this.loadArchived(scope, copyId, renderId, undefined)
    const result = await this.delivery.getArchive(route, archiveId)
    return {
      status: 200,
      body: { status: 'ok', archive: archiveBodyOf(result).archive, render: renderView(record) },
    }
  }

  async retry(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    copyId: string,
    renderId: string,
    body: unknown,
  ) {
    const { record, archiveId } = await this.loadArchived(scope, copyId, renderId, body)
    const retried: AccessResult = await this.delivery.retryArchive(route, archiveId, {})
    return {
      status: 200,
      body: { status: 'ok', archive: archiveBodyOf(retried).archive, render: renderView(record) },
    }
  }

  async downloadGrant(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    copyId: string,
    renderId: string,
    body: unknown,
  ) {
    const { archiveId } = await this.loadArchived(scope, copyId, renderId, body)
    const loaded = await this.delivery.getArchive(route, archiveId)
    const archive = archiveBodyOf(loaded).archive
    const items = archive?.items ?? []
    const item = items.find((entry) => entry.itemKey === ARCHIVE_ITEM_KEY) ?? items[0]
    if (!item) throw new ScriptVideoError('SCRIPT_VIDEO_ARCHIVE_NOT_READY', '归档内没有可下载的渲染结果')
    const granted = await this.delivery.issueDownloadGrant(route, archiveId, item.id, {})
    const grantedBody =
      typeof granted.body === 'object' && granted.body !== null
        ? (granted.body as Record<string, unknown>)
        : {}
    return {
      status: granted.status,
      body: { ...grantedBody, archiveId, itemId: item.id },
    }
  }
}
