import { authorizeLook, loadLookMedia } from './animation/editor-look.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AnimationDatabaseService } from './animation-database.service.js'
import { AnimationError } from './animation/errors.js'
import type { AnimationHttpScope } from './animation-http-support.js'
import { animationScopeOf } from './animation-http-support.js'
import { AnimationPlatformService } from './animation-platform.service.js'
import { SandboxAnimationRenderer } from './animation-renderer.service.js'
import { renderPlanForSnapshot, type AnimationRenderPlan } from './animation/snapshot.js'
import type {
  AnimationMode,
  AnimationRenderRecord,
  AnimationSnapshotPayload,
  AnimationSnapshotRecord,
  AnimationVerification,
} from './animation/types.js'
import { sha256Hex, verifyAnimationRender } from './animation/verify.js'
import type { AnimationImageType } from './animation/types.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff])

export type AnimationRenderOutcome = {
  snapshot: AnimationSnapshotRecord
  plan: AnimationRenderPlan
  record: AnimationRenderRecord
}

export type AnimationVerifyOutcome = {
  record: AnimationRenderRecord
  verification: AnimationVerification
}

function matchesMagic(bytes: Buffer, contentType: AnimationImageType): boolean {
  const magic = contentType === 'image/png' ? PNG_MAGIC : JPEG_MAGIC
  return bytes.length >= magic.length && magic.every((value, index) => bytes[index] === value)
}

function verifyInputBytes(snapshot: AnimationSnapshotPayload, bytes: Buffer): void {
  const asset = snapshot.input.asset
  const valid =
    bytes.length === asset.byteSize &&
    sha256Hex(bytes) === asset.sha256 &&
    matchesMagic(bytes, asset.contentType)
  if (!valid) {
    throw new AnimationError('ANIMATION_INPUT_MISMATCH', '动画源素材与快照记录不一致')
  }
}

function assertVerifiedOutput(verification: AnimationVerification, approvedOutputSha256?: string) {
  if (!verification.ok) {
    throw new AnimationError(
      'ANIMATION_RESULT_MISMATCH',
      `动画渲染结果与快照不一致：${verification.failures.join(',')}`,
    )
  }
  // 当前短片样片覆盖全长。模板升级后不能以旧样片的确认发布不同画面。
  if (approvedOutputSha256 !== undefined && verification.outputSha256 !== approvedOutputSha256) {
    throw new AnimationError('ANIMATION_RESULT_MISMATCH', '成片与已确认样片不一致，请重新确认画面')
  }
}

@Injectable()
export class AnimationRenderService {
  constructor(
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(AnimationDatabaseService) private readonly database: AnimationDatabaseService,
    @Inject(AnimationPlatformService) private readonly platform: AnimationPlatformService,
    @Inject(SandboxAnimationRenderer) private readonly renderer: SandboxAnimationRenderer,
  ) {}

  async renderLayer(
    scope: AnimationHttpScope,
    snapshotId: string,
    mode: AnimationMode,
    layout?: AnimationRenderPlan['recipe']['layout'],
    approvedOutputSha256?: string,
  ) {
    const store = await this.database.store()
    const animationScope = animationScopeOf(scope)
    const snapshot = await store.findSnapshot(animationScope, snapshotId)
    if (!snapshot) {
      throw new AnimationError('ANIMATION_SNAPSHOT_NOT_FOUND', '动画快照不存在或无权访问')
    }
    const plan = renderPlanForSnapshot(snapshot.snapshot, snapshot.snapshotDigest, layout)
    const caller = this.platform.callerOf(scope)
    const look = plan.payload.look
    if (look) await authorizeLook(await this.assets.store(), scope, look)
    const inputBytes = await this.platform.downloadInput(
      caller,
      plan.payload.input.asset.versionId,
      plan.whitelist.limits.maxImageBytes,
    )
    verifyInputBytes(plan.payload, inputBytes)
    const rendered = await this.renderer.render({
      ...(look ? { lookMedia: await loadLookMedia(this.platform, scope, look) } : {}),
      mode,
      snapshot: plan.payload,
      recipe: plan.recipe,
      inputBytes,
    })
    if (plan.payload.look) await authorizeLook(await this.assets.store(), scope, plan.payload.look)
    const verification = verifyAnimationRender({
      plan,
      manifest: rendered.manifest,
      outputBytes: rendered.outputBytes,
    })
    assertVerifiedOutput(verification, approvedOutputSha256)
    return { store, animationScope, snapshot, plan, caller, rendered, verification }
  }

  async render(
    scope: AnimationHttpScope,
    snapshotId: string,
    mode: AnimationMode,
    layout?: AnimationRenderPlan['recipe']['layout'],
    approvedOutputSha256?: string,
  ): Promise<AnimationRenderOutcome> {
    const { store, animationScope, snapshot, plan, caller, rendered, verification } = await this.renderLayer(
      scope,
      snapshotId,
      mode,
      layout,
      approvedOutputSha256,
    )
    const renderId = `anr_${randomUUID()}`
    const fileName = rendered.manifest.output.fileName
    const uploaded = await this.platform.uploadOutput(caller, rendered.outputBytes, fileName)
    await this.platform.acquireOutputHold(caller, uploaded.version.versionId, `animation:${renderId}`)
    const record: AnimationRenderRecord = {
      id: renderId,
      scope: animationScope,
      snapshotId: snapshot.id,
      snapshotDigest: plan.snapshotDigest,
      mode,
      recipeDigest: plan.recipeDigest,
      outputVersionId: uploaded.version.versionId,
      outputSha256: verification.outputSha256,
      outputBytes: verification.outputBytes,
      fileName,
      manifest: rendered.manifest,
      verification,
      createdByUserId: scope.userId,
      createdAt: new Date().toISOString(),
    }
    const stored = await store.createRender(record)
    return { snapshot, plan, record: stored }
  }

  async verify(scope: AnimationHttpScope, renderId: string): Promise<AnimationVerifyOutcome> {
    const store = await this.database.store()
    const animationScope = animationScopeOf(scope)
    const record = await store.findRender(animationScope, renderId)
    if (!record) {
      throw new AnimationError('ANIMATION_RENDER_NOT_FOUND', '动画渲染结果不存在或无权访问')
    }
    const snapshot = await store.findSnapshot(animationScope, record.snapshotId)
    if (!snapshot) {
      throw new AnimationError('ANIMATION_RENDER_NOT_FOUND', '动画渲染结果不存在或无权访问')
    }
    const plan = renderPlanForSnapshot(snapshot.snapshot, snapshot.snapshotDigest, record.manifest.layout)
    if (plan.payload.look) await authorizeLook(await this.assets.store(), scope, plan.payload.look)
    const outputBytes = await this.platform.downloadOutput(
      this.platform.callerOf(scope),
      record.outputVersionId,
    )
    const verification = verifyAnimationRender({
      plan,
      manifest: record.manifest,
      outputBytes,
      storedRecord: {
        snapshotDigest: record.snapshotDigest,
        recipeDigest: record.recipeDigest,
        outputSha256: record.outputSha256,
        outputBytes: record.outputBytes,
        verificationOk: record.verification.ok,
      },
    })
    return { record, verification }
  }
}
