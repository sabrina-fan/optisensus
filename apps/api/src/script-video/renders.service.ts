import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { recipeDigest } from '../render/recipe.js'
import { digestOf, sha256Hex } from './canonical.ts'
import { ScriptVideoError } from './errors.ts'
import type { ScriptVideoHttpScope } from './http-support.ts'
import { ownerScopeOf } from './http-support.ts'
import { parseCreateRenderBody } from './policy.ts'
import { ScriptVideoPlatformService } from './platform.service.ts'
import { buildScriptRenderRecipe } from './render-recipe.ts'
import { ScriptVideoRenderer } from './renderer.service.ts'
import type { ScriptVideoStore } from './store.ts'
import type {
  ScriptVideoCopyRecord,
  ScriptVideoOwnerScope,
  ScriptVideoRenderRecord,
  ScriptVideoVersionRecord,
} from './types.ts'
import { renderView, type PlaybackView } from './views.ts'
import { ScriptVideoDatabaseService } from './database.service.ts'
import type { RenderManifest } from '../render/engine-types.js'

type RenderContext = {
  scope: ScriptVideoHttpScope
  store: ScriptVideoStore
}

const RENDER_OUTPUT_FAILED = '渲染结果与配方不一致'

function manifestRecord(manifest: RenderManifest): Record<string, unknown> {
  return manifest as unknown as Record<string, unknown>
}

function outputBytesMatch(
  manifest: RenderManifest,
  input: { bytes: Buffer; recipeDigestValue: string },
): boolean {
  const output = manifest.output
  return (
    manifest.ok &&
    manifest.recipeDigest === input.recipeDigestValue &&
    output.sha256 === sha256Hex(input.bytes) &&
    output.bytes === input.bytes.length
  )
}

function outputDimensionsMatch(
  manifest: RenderManifest,
  input: { width: number; height: number; frames: number },
): boolean {
  const output = manifest.output
  return (
    output.width === input.width &&
    output.height === input.height &&
    output.frames === input.frames &&
    output.fps === 2 &&
    output.videoCodec === 'h264' &&
    output.audio.codec === 'aac'
  )
}

function runtimeClean(manifest: RenderManifest): boolean {
  const runtime = manifest.sandbox.runtime
  return (
    runtime.scratchCleaned &&
    runtime.stageCleaned &&
    runtime.originalUnchanged &&
    runtime.networkBlocked.length === 0
  )
}

function verifyManifest(input: {
  manifest: RenderManifest
  bytes: Buffer
  recipeDigestValue: string
  width: number
  height: number
  frames: number
}): boolean {
  const { manifest } = input
  if (!outputBytesMatch(manifest, input)) return false
  if (!outputDimensionsMatch(manifest, input)) return false
  const checks = manifest.checks as unknown as Record<string, unknown>
  if (!Object.values(checks).every((value) => value === true)) return false
  return runtimeClean(manifest)
}

function errorText(error: unknown): string {
  if (error instanceof ScriptVideoError) return error.message
  if (error instanceof Error) return error.message.slice(0, 400)
  return '渲染失败'
}

@Injectable()
export class ScriptVideoRendersService {
  constructor(
    @Inject(ScriptVideoDatabaseService) private readonly database: ScriptVideoDatabaseService,
    @Inject(ScriptVideoPlatformService) private readonly platform: ScriptVideoPlatformService,
    @Inject(ScriptVideoRenderer) private readonly renderer: ScriptVideoRenderer,
  ) {}

  private callerOf(scope: ScriptVideoHttpScope) {
    return this.platform.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId })
  }

  async playbackFor(
    scope: ScriptVideoHttpScope,
    record: ScriptVideoRenderRecord,
  ): Promise<PlaybackView | undefined> {
    if (record.status !== 'succeeded' || record.outputVersionId === null) return undefined
    try {
      return await this.platform.playback(this.callerOf(scope), record.outputVersionId)
    } catch {
      return undefined
    }
  }

  async views(
    scope: ScriptVideoHttpScope,
    records: readonly ScriptVideoRenderRecord[],
  ): Promise<ReturnType<typeof renderView>[]> {
    const views: ReturnType<typeof renderView>[] = []
    for (const record of records) {
      views.push(renderView(record, await this.playbackFor(scope, record)))
    }
    return views
  }

  async list(scope: ScriptVideoHttpScope, copyId: string) {
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    await this.requireCopy(store, owner, copyId)
    return this.views(scope, await store.listRenders(owner, copyId))
  }

  async get(scope: ScriptVideoHttpScope, copyId: string, renderId: string) {
    const store = await this.database.store()
    const record = await store.findRender(ownerScopeOf(scope), copyId, renderId)
    if (!record) throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    return renderView(record, await this.playbackFor(scope, record))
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

  private async execute(
    context: RenderContext,
    record: ScriptVideoRenderRecord,
    version: ScriptVideoVersionRecord,
  ): Promise<ScriptVideoRenderRecord> {
    const first = version.snapshot.rows[0]
    const built = buildScriptRenderRecipe({
      title: version.name,
      ratio: first?.ratio ?? '9:16',
      seconds: first?.seconds ?? 4,
    })
    const digest = recipeDigest(built.recipe)
    let manifest: RenderManifest | undefined
    try {
      const rendered = await this.renderer.render(built.recipe, built.png)
      manifest = rendered.manifest
      const expected = built.recipe.output
      const valid = verifyManifest({
        manifest,
        bytes: rendered.outputBytes,
        recipeDigestValue: digest,
        width: expected.width,
        height: expected.height,
        frames: expected.frames,
      })
      if (!valid) throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_FAILED', RENDER_OUTPUT_FAILED)
      const fileName = `script-video-${record.id}.mp4`
      const uploaded = await this.platform.uploadOutput(
        this.callerOf(context.scope),
        rendered.outputBytes,
        fileName,
      )
      await this.platform.acquireHold(
        this.callerOf(context.scope),
        uploaded.version.versionId,
        `script-video:${record.id}`,
      )
      return context.store.updateRender(ownerScopeOf(context.scope), record.id, {
        status: 'succeeded',
        recipeDigest: digest,
        outputVersionId: uploaded.version.versionId,
        outputSha256: sha256Hex(rendered.outputBytes),
        outputBytes: rendered.outputBytes.length,
        fileName,
        manifest: manifestRecord(manifest),
        errorCode: null,
        errorMessage: null,
      })
    } catch (error) {
      return context.store.updateRender(ownerScopeOf(context.scope), record.id, {
        status: 'failed',
        recipeDigest: digest,
        ...(manifest === undefined ? {} : { manifest: manifestRecord(manifest) }),
        errorCode: 'SCRIPT_VIDEO_RENDER_FAILED',
        errorMessage: errorText(error),
      })
    }
  }

  private async reusedResponse(
    scope: ScriptVideoHttpScope,
    copyId: string,
    existing: ScriptVideoRenderRecord,
    requestHash: string,
  ) {
    if (existing.requestHash !== requestHash) {
      throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_REQUEST_CONFLICT', '渲染请求标识与已有记录冲突')
    }
    return {
      status: 200,
      body: { status: 'ok', reused: true, render: await this.get(scope, copyId, existing.id) },
    }
  }

  private pendingRecord(input: {
    scope: ScriptVideoOwnerScope
    copyId: string
    version: ScriptVideoVersionRecord
    requestKey: string
    requestHash: string
    userId: string
  }): ScriptVideoRenderRecord {
    const first = input.version.snapshot.rows[0]
    const built = buildScriptRenderRecipe({
      title: input.version.name,
      ratio: first?.ratio ?? '9:16',
      seconds: first?.seconds ?? 4,
    })
    const now = new Date().toISOString()
    return {
      id: `svr_${randomUUID()}`,
      scope: input.scope,
      copyId: input.copyId,
      version: input.version.version,
      requestKey: input.requestKey,
      requestHash: input.requestHash,
      status: 'pending',
      attempt: 1,
      title: input.version.name,
      recipeDigest: recipeDigest(built.recipe),
      outputVersionId: null,
      outputSha256: null,
      outputBytes: null,
      fileName: null,
      manifest: {},
      archiveId: null,
      errorCode: null,
      errorMessage: null,
      createdByUserId: input.userId,
      createdAt: now,
      updatedAt: now,
    }
  }

  private async createOrFindExisting(
    store: ScriptVideoStore,
    owner: ScriptVideoOwnerScope,
    record: ScriptVideoRenderRecord,
  ): Promise<{ stored?: ScriptVideoRenderRecord; existing?: ScriptVideoRenderRecord }> {
    try {
      return { stored: await store.createRender(record) }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const raced = await store.findRenderByRequestKey(owner, record.copyId, record.requestKey)
      if (!raced) throw error
      return { existing: raced }
    }
  }

  async create(scope: ScriptVideoHttpScope, copyId: string, body: unknown) {
    const input = parseCreateRenderBody(body)
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const copy = await this.requireCopy(store, owner, copyId)
    const version = await store.findVersion(owner, copyId, copy.latestVersion)
    if (!version) throw new ScriptVideoError('SCRIPT_VIDEO_COPY_NOT_FOUND', '脚本副本不存在或无权访问')
    const requestHash = digestOf({
      copyId,
      version: copy.latestVersion,
      snapshotDigest: version.snapshotDigest,
    })
    const existing = await store.findRenderByRequestKey(owner, copyId, input.requestKey)
    if (existing) return this.reusedResponse(scope, copyId, existing, requestHash)
    const record = this.pendingRecord({
      scope: owner,
      copyId,
      version,
      requestKey: input.requestKey,
      requestHash,
      userId: scope.userId,
    })
    const outcome = await this.createOrFindExisting(store, owner, record)
    if (outcome.existing) return this.reusedResponse(scope, copyId, outcome.existing, requestHash)
    const context: RenderContext = { scope, store }
    const result = await this.execute(context, outcome.stored!, version)
    if (result.status !== 'succeeded') {
      throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_FAILED', result.errorMessage ?? '隔离渲染失败')
    }
    return {
      status: 201,
      body: {
        status: 'ok',
        reused: false,
        render: renderView(result, await this.playbackFor(scope, result)),
      },
    }
  }

  async retry(scope: ScriptVideoHttpScope, copyId: string, renderId: string) {
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const record = await store.findRender(owner, copyId, renderId)
    if (!record) throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    if (record.status !== 'failed') {
      throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_NOT_RETRYABLE', '当前渲染记录不可重试')
    }
    const version = await store.findVersion(owner, copyId, record.version)
    if (!version) throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    const prepared = await store.updateRender(owner, record.id, {
      status: 'pending',
      attempt: record.attempt + 1,
      errorCode: null,
      errorMessage: null,
    })
    const context: RenderContext = { scope, store }
    const result = await this.execute(context, prepared, version)
    if (result.status !== 'succeeded') {
      throw new ScriptVideoError('SCRIPT_VIDEO_RENDER_FAILED', result.errorMessage ?? '隔离渲染失败')
    }
    return { ...renderView(result), playback: await this.playbackFor(scope, result) }
  }
}
