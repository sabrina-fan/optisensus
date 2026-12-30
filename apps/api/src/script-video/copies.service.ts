import { isRecord } from '../mp-005-contract.js'
import { authorized, workflowOptions } from './workflow.ts'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { digestOf } from './canonical.ts'
import {
  prepareNewSnapshot,
  prepareUpdatedSnapshot,
  previewOf,
  SCRIPT_SNAPSHOT_FORMAT,
} from './copies-build.ts'
import { ScriptVideoDatabaseService } from './database.service.ts'
import { ScriptVideoError } from './errors.ts'
import type { ScriptVideoHttpScope, ScriptVideoRoute } from './http-support.ts'
import { ownerScopeOf } from './http-support.ts'
import { ScriptVideoModelService } from './model.service.ts'
import {
  parseCreateCopyBody,
  parseModelProfilesQuery,
  parsePatchCopyBody,
  parsePreviewBody,
  parseRetryTasksBody,
  parseStopBody,
} from './policy.ts'
import { ScriptVideoRendersService } from './renders.service.ts'
import type { ScriptVideoStore } from './store.ts'
import { requestStop } from './stop.ts'
import { ScriptVideoTasksService } from './tasks.service.ts'
import type { ScriptVideoCopyRecord, ScriptVideoOwnerScope, ScriptVideoVersionRecord } from './types.ts'
import { copyView, detailView } from './views.ts'

@Injectable()
export class ScriptVideoCopiesService {
  constructor(
    @Inject(ScriptVideoDatabaseService) private readonly database: ScriptVideoDatabaseService,
    @Inject(ScriptVideoModelService) private readonly models: ScriptVideoModelService,
    @Inject(ScriptVideoTasksService) private readonly tasks: ScriptVideoTasksService,
    @Inject(ScriptVideoRendersService) private readonly renders: ScriptVideoRendersService,
  ) {}

  preview(body: unknown) {
    const input = parsePreviewBody(body)
    const { graph, scriptsText } = previewOf(input)
    return {
      status: 200,
      body: { status: 'ok', preview: graph, rows: graph.rows, scriptsText },
    }
  }

  async modelProfiles(route: ScriptVideoRoute, purpose: string | undefined) {
    const query = parseModelProfilesQuery(purpose)
    // 中台仅在指定生成用途时返回 generation。无筛选时也要逐用途读取。
    const purposes = query.purpose
      ? [query.purpose]
      : ['script.storyboard', 'media.generate', 'video.generate']
    const profiles = []
    for (const selected of purposes) profiles.push(...(await this.models.listProfiles(route, selected)))
    return {
      status: 200,
      body: {
        status: 'ok',
        profiles: profiles
          .filter((profile) => profile.purpose === 'script.storyboard' || authorized(profile))
          .map((profile) => ({ ...profile, workflowOptions: workflowOptions(profile) })),
      },
    }
  }

  async list(scope: ScriptVideoHttpScope) {
    const store = await this.database.store()
    const copies = await store.listCopies(ownerScopeOf(scope))
    return { status: 200, body: { status: 'ok', copies: copies.map(copyView) } }
  }

  private async requireCopy(
    store: ScriptVideoStore,
    owner: ScriptVideoOwnerScope,
    copyId: string,
  ): Promise<ScriptVideoCopyRecord> {
    const copy = await store.findCopy(owner, copyId)
    if (!copy) throw new ScriptVideoError('SCRIPT_VIDEO_COPY_NOT_FOUND', '脚本副本不存在或无权访问')
    return copy
  }

  private async detailOf(
    store: ScriptVideoStore,
    scope: ScriptVideoHttpScope,
    copy: ScriptVideoCopyRecord,
    version?: ScriptVideoVersionRecord,
  ) {
    const owner = ownerScopeOf(scope)
    const versions = await store.listVersions(owner, copy.id)
    const current = version ?? (await store.findVersion(owner, copy.id, copy.latestVersion))
    if (!current) throw new ScriptVideoError('SCRIPT_VIDEO_COPY_NOT_FOUND', '脚本副本不存在或无权访问')
    const tasks = await store.listTasks(owner, copy.id, current.version)
    const renderRecords = await store.listRenders(owner, copy.id)
    const renderViews = await this.renders.views(scope, renderRecords)
    return detailView({ copy, version: current, versions, tasks, renders: renderViews })
  }

  async detail(scope: ScriptVideoHttpScope, copyId: string) {
    const store = await this.database.store()
    const copy = await this.requireCopy(store, ownerScopeOf(scope), copyId)
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(store, scope, copy)) } }
  }

  private async replayCreate(
    store: ScriptVideoStore,
    scope: ScriptVideoHttpScope,
    existing: ScriptVideoCopyRecord,
    requestHash: string,
  ) {
    if (existing.requestHash !== requestHash) {
      throw new ScriptVideoError('SCRIPT_VIDEO_REQUEST_CONFLICT', '请求标识与已有副本冲突')
    }
    return {
      status: 200,
      body: { status: 'ok', reused: true, ...(await this.detailOf(store, scope, existing)) },
    }
  }

  async create(route: ScriptVideoRoute, scope: ScriptVideoHttpScope, body: unknown) {
    const input = parseCreateCopyBody(body)
    const prepared = prepareNewSnapshot(input)
    const requestHash = digestOf({
      name: prepared.snapshot.name,
      sourceExampleId: prepared.snapshot.sourceExampleId,
      snapshotDigest: prepared.snapshotDigest,
    })
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const existing = await store.findCopyByRequestKey(owner, input.requestKey)
    if (existing) return this.replayCreate(store, scope, existing, requestHash)
    // 旧创建请求省略工作流字段，普通视频仍在任务内校验档案并保留失败回执。
    if (input.settings?.videoWorkflowRef !== undefined)
      await this.models.checkWorkflow(route, prepared.snapshot)
    const now = new Date().toISOString()
    const copy: ScriptVideoCopyRecord = {
      id: `svc_${randomUUID()}`,
      scope: owner,
      requestKey: input.requestKey,
      requestHash,
      sourceExampleId: prepared.snapshot.sourceExampleId,
      name: prepared.snapshot.name,
      latestVersion: 1,
      createdByUserId: scope.userId,
      createdAt: now,
      updatedAt: now,
    }
    const version: ScriptVideoVersionRecord = {
      id: `svv_${randomUUID()}`,
      scope: owner,
      copyId: copy.id,
      version: 1,
      name: copy.name,
      sourceExampleId: copy.sourceExampleId,
      snapshot: prepared.snapshot,
      snapshotDigest: prepared.snapshotDigest,
      createdByUserId: scope.userId,
      createdAt: now,
    }
    try {
      await store.createCopyWithVersion(copy, version)
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const raced = await store.findCopyByRequestKey(owner, input.requestKey)
      if (raced) return this.replayCreate(store, scope, raced, requestHash)
      throw error
    }
    await this.tasks.runInitial(route, scope, store, version, input.requestKey)
    return {
      status: 201,
      body: { status: 'ok', reused: false, ...(await this.detailOf(store, scope, copy, version)) },
    }
  }

  async update(route: ScriptVideoRoute, scope: ScriptVideoHttpScope, copyId: string, body: unknown) {
    const input = parsePatchCopyBody(body)
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const copy = await this.requireCopy(store, owner, copyId)
    if (copy.latestVersion !== input.expectedVersion) {
      throw new ScriptVideoError('SCRIPT_VIDEO_VERSION_CONFLICT', '副本已被更新，请刷新后再试')
    }
    const current = await store.findVersion(owner, copyId, copy.latestVersion)
    if (!current) throw new ScriptVideoError('SCRIPT_VIDEO_COPY_NOT_FOUND', '脚本副本不存在或无权访问')
    const prepared = prepareUpdatedSnapshot(current.snapshot, input)
    await this.models.checkWorkflow(route, prepared.snapshot)
    const now = new Date().toISOString()
    const nextVersion = current.version + 1
    const version: ScriptVideoVersionRecord = {
      id: `svv_${randomUUID()}`,
      scope: owner,
      copyId,
      version: nextVersion,
      name: prepared.snapshot.name,
      sourceExampleId: prepared.snapshot.sourceExampleId,
      snapshot: { ...prepared.snapshot, format: SCRIPT_SNAPSHOT_FORMAT },
      snapshotDigest: prepared.snapshotDigest,
      createdByUserId: scope.userId,
      createdAt: now,
    }
    const updated = await store.updateCopyWithVersion({
      scope: owner,
      copyId,
      expectedVersion: input.expectedVersion,
      copy: { ...copy, name: version.name, latestVersion: nextVersion, updatedAt: now },
      version,
    })
    if (!updated) throw new ScriptVideoError('SCRIPT_VIDEO_VERSION_CONFLICT', '副本已被更新，请刷新后再试')
    await this.tasks.runInitial(route, scope, store, version, input.requestKey)
    return {
      status: 200,
      body: { status: 'ok', ...(await this.detailOf(store, scope, updated, version)) },
    }
  }

  async stopTasks(scope: ScriptVideoHttpScope, copyId: string, body: unknown) {
    const { version, requestKey } = parseStopBody(body)
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const copy = await this.requireCopy(store, owner, copyId)
    if (copy.latestVersion !== version)
      throw new ScriptVideoError('SCRIPT_VIDEO_VERSION_CONFLICT', '副本已更新')
    await requestStop(store, owner, copyId, version, requestKey)
    return { status: 202, body: { status: 'ok', ...(await this.detailOf(store, scope, copy)) } }
  }

  async retryTasks(route: ScriptVideoRoute, scope: ScriptVideoHttpScope, copyId: string, body: unknown) {
    const action = isRecord(body) && 'videoAction' in body ? videoDecision(body) : undefined
    const input = parseRetryTasksBody(action ? { version: action.version } : body)
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const copy = await this.requireCopy(store, owner, copyId)
    if (input.version !== undefined && input.version !== copy.latestVersion) {
      throw new ScriptVideoError('SCRIPT_VIDEO_VERSION_CONFLICT', '副本已被更新，请刷新后再试')
    }
    const version = await store.findVersion(owner, copyId, copy.latestVersion)
    if (!version) throw new ScriptVideoError('SCRIPT_VIDEO_COPY_NOT_FOUND', '脚本副本不存在或无权访问')
    if (action) {
      const quote = await this.tasks.videoDecision(route, scope, store, version, action)
      if (quote) return { status: 200, body: { status: 'ok', ...quote } }
    } else await this.tasks.retryFailed(route, scope, store, version, input)
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(store, scope, copy, version)) } }
  }
}

function videoDecision(body: Record<string, unknown>) {
  const { videoAction, taskId, confirmation, version } = body
  if (
    typeof taskId !== 'string' ||
    !Number.isSafeInteger(version) ||
    !(
      (videoAction === 'quote' && Object.keys(body).length === 3) ||
      (videoAction === 'confirm' &&
        Object.keys(body).length === 4 &&
        typeof confirmation === 'string' &&
        confirmation.length > 0)
    )
  )
    throw new ScriptVideoError('SCRIPT_VIDEO_INVALID_INPUT', '请核对视频报价和当前版本')
  return { taskId, version, confirmation: typeof confirmation === 'string' ? confirmation : undefined }
}
