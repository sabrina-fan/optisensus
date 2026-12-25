import { createHash, randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { SOUND_MAX_ASSET_BYTES } from './sound/constants.js'
import { SoundError } from './sound/errors.js'
import { validateSoundSnapshot } from './sound/plan.js'
import type {
  SoundComparison,
  SoundExportRecord,
  SoundRevisionRecord,
  SoundScope,
  SoundSnapshot,
  SoundVerification,
} from './sound/types.js'
import { comparisonOf } from './sound/verify.js'
import { SoundDatabaseService } from './sound-database.service.js'
import { SoundMediaService } from './sound-media.service.js'
import { sameFrames, sameOutputProbe } from './sound-media-support.js'
import { SoundPlatformService } from './sound-platform.service.js'

type SoundServiceScope = SoundScope & { userId: string }

type VerifiedStored = {
  verification: SoundVerification
  output: Awaited<ReturnType<SoundMediaService['verifyStored']>>['output']
  frames: Awaited<ReturnType<SoundMediaService['verifyStored']>>['frames']
}

function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function verifyDownloadedBytes(
  label: string,
  bytes: Buffer,
  expected: { sha256: string; byteSize: number },
): void {
  if (bytes.length !== expected.byteSize || sha256Of(bytes) !== expected.sha256) {
    throw new SoundError('SOUND_INPUT_MISMATCH', `${label}与方案记录不一致`)
  }
}

function checkedPlan(revision: SoundRevisionRecord): SoundSnapshot {
  const { plan } = validateSoundSnapshot(revision.snapshot)
  return plan
}

@Injectable()
export class SoundRenderService {
  constructor(
    @Inject(SoundDatabaseService) private readonly database: SoundDatabaseService,
    @Inject(SoundPlatformService) private readonly platform: SoundPlatformService,
    @Inject(SoundMediaService) private readonly media: SoundMediaService,
  ) {}

  async export(scope: SoundServiceScope, revision: SoundRevisionRecord): Promise<SoundExportRecord> {
    const plan = checkedPlan(revision)
    const caller = this.platform.callerOf(scope)
    const sourceBytes = await this.platform.downloadInput(
      caller,
      plan.timeline.versionId,
      SOUND_MAX_ASSET_BYTES,
    )
    verifyDownloadedBytes('混音源素材', sourceBytes, plan.timeline)
    const externalBytes = await this.downloadExternal(scope, plan)
    const rendered = await this.media.render({ plan, sourceBytes, externalBytes })
    const exportId = `sne_${randomUUID()}`
    const fileName = `sound-mix-r${revision.revision}-${plan.profile}-${exportId.slice(-6)}.mp4`
    const uploaded = await this.platform.uploadOutput(caller, rendered.outputBytes, fileName)
    await this.platform.acquireOutputHold(caller, uploaded.version.versionId, `sound:${exportId}`)
    const record: SoundExportRecord = {
      id: exportId,
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId: scope.projectId,
      },
      revision: revision.revision,
      revisionId: revision.id,
      editorRevision: revision.editorRevision,
      planDigest: plan.planDigest,
      outputVersionId: uploaded.version.versionId,
      outputSha256: sha256Of(rendered.outputBytes),
      outputBytes: rendered.outputBytes.length,
      fileName,
      result: rendered.result,
      createdByUserId: scope.userId,
      createdAt: new Date().toISOString(),
    }
    const store = await this.database.store()
    return store.createExport(record)
  }

  private async downloadExternal(
    scope: SoundServiceScope,
    plan: SoundSnapshot,
  ): Promise<Map<string, Buffer>> {
    const needed = [...new Set(plan.cues.filter((cue) => !cue.builtin).map((cue) => cue.actionId))]
    const result = new Map<string, Buffer>()
    const caller = this.platform.callerOf(scope)
    for (const actionId of needed) {
      const resolved = plan.externalSounds.find((entry) => entry.actionId === actionId)
      if (!resolved) {
        throw new SoundError('SOUND_RENDER_FAILED', `缺少外部音效登记：${actionId}`)
      }
      const bytes = await this.platform.downloadInput(caller, resolved.versionId, SOUND_MAX_ASSET_BYTES)
      if (bytes.length !== resolved.byteSize || sha256Of(bytes) !== resolved.sha256) {
        throw new SoundError('SOUND_INPUT_MISMATCH', '外部音效素材与授权登记不一致')
      }
      result.set(actionId, bytes)
    }
    return result
  }

  async verify(scope: SoundServiceScope, record: SoundExportRecord): Promise<VerifiedStored> {
    const store = await this.database.store()
    const revision = await store.findRevision({ ...record.scope }, record.revision)
    if (!revision) throw new SoundError('SOUND_REVISION_NOT_FOUND', '音效修订不存在或无权访问')
    const plan = checkedPlan(revision)
    const bytes = await this.platform.downloadOutput(this.platform.callerOf(scope), record.outputVersionId)
    if (bytes.length !== record.outputBytes || sha256Of(bytes) !== record.outputSha256) {
      throw new SoundError('SOUND_OUTPUT_VERSION_MISMATCH', '混音输出结果与导出清单不一致')
    }
    const checked = await this.media.verifyStored({
      plan,
      timeline: plan.timeline,
      mix: record.result.mix,
      outputBytes: bytes,
    })
    const checks = {
      ...checked.verification.checks,
      storedOutputMatches: sameOutputProbe(checked.output, record.result.output),
      storedFramesMatches: sameFrames(checked.frames, record.result.frames),
    }
    const failures = checked.verification.failures.filter(
      (entry) => checked.verification.checks[entry] !== true,
    )
    if (!checks.storedOutputMatches) failures.push('storedOutputMatches')
    if (!checks.storedFramesMatches) failures.push('storedFramesMatches')
    return {
      verification: { ok: failures.length === 0, failures, checks },
      output: checked.output,
      frames: checked.frames,
    }
  }

  async compare(
    scope: SoundServiceScope,
    left: SoundExportRecord,
    right: SoundExportRecord,
  ): Promise<SoundComparison> {
    const store = await this.database.store()
    const leftRevision = await store.findRevision({ ...left.scope }, left.revision)
    const rightRevision = await store.findRevision({ ...right.scope }, right.revision)
    if (!leftRevision || !rightRevision) {
      throw new SoundError('SOUND_REVISION_NOT_FOUND', '音效修订不存在或无权访问')
    }
    const leftPlan = checkedPlan(leftRevision)
    checkedPlan(rightRevision)
    const caller = this.platform.callerOf(scope)
    const leftBytes = await this.downloadOutputChecked(caller, left)
    const rightBytes = await this.downloadOutputChecked(caller, right)
    const leftPcm = await this.media.decodeOutputAudio(leftBytes)
    const rightPcm = await this.media.decodeOutputAudio(rightBytes)
    return comparisonOf({
      left: { id: left.id, revision: left.revision, result: left.result },
      right: { id: right.id, revision: right.revision, result: right.result },
      leftPcm,
      rightPcm,
      plan: leftPlan,
    })
  }

  private async downloadOutputChecked(
    caller: ReturnType<SoundPlatformService['callerOf']>,
    record: SoundExportRecord,
  ): Promise<Buffer> {
    const bytes = await this.platform.downloadOutput(caller, record.outputVersionId)
    if (bytes.length !== record.outputBytes || sha256Of(bytes) !== record.outputSha256) {
      throw new SoundError('SOUND_OUTPUT_VERSION_MISMATCH', '混音输出结果与导出清单不一致')
    }
    return bytes
  }
}
