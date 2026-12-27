import { musicIdentity, externalTrackIds } from './sound/plan.js'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { REQUEST } from '@nestjs/core'
import type { FastifyRequest } from 'fastify'
import { requestHeader, routeParam } from './http-result.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { BookStudioPlatformService, type BookStudioCaller } from './book-studio-platform.service.js'
import { handoffVoice, unavailableVoice, type CreationVoice } from './book-creation-voice.js'
import { verifiedSourceAudio } from './book-studio-finalize-support.js'
import { Inject, Injectable } from '@nestjs/common'
import type { ProbedMedia } from './render/media.js'
import { mixSound } from './sound/mix.js'
import { SoundError } from './sound/errors.js'
import type {
  SoundFrameSignature,
  SoundMixAnalysis,
  SoundOutputProbe,
  SoundRenderResult,
  SoundSnapshot,
  SoundTimeline,
  SoundVerification,
} from './sound/types.js'
import { verifySoundOutput } from './sound/verify.js'
import { encodeWavPcm16 } from './sound/wav.js'
import { audioExtensionOf, outputProbeOf, validateSourceProbe } from './sound-media-support.js'
import {
  CHANNELS,
  decodePcm,
  frameSignature,
  closeMediaWorkspace,
  mapRenderError,
  MAX_PCM_STDOUT_BYTES,
  MIN_STDOUT_BYTES,
  muxOutput,
  openMediaWorkspace,
  pcmCap,
  probe,
  SAMPLE_RATE,
  type MediaEnv,
} from './sound-media-tools.js'

export type SoundMediaRenderInput = {
  plan: SoundSnapshot
  sourceBytes: Buffer
  externalBytes: ReadonlyMap<string, Buffer>
}

export type SoundMediaRenderResult = {
  outputBytes: Buffer
  result: SoundRenderResult
}

export type SoundStoredVerifyResult = {
  output: SoundOutputProbe
  frames: SoundFrameSignature
  verification: SoundVerification
}

async function decodeExternalTracks(
  media: MediaEnv,
  plan: SoundSnapshot,
  externalBytes: ReadonlyMap<string, Buffer>,
): Promise<Map<string, Float32Array>> {
  const tracks = new Map<string, Float32Array>()
  const needed = externalTrackIds(plan)
  for (let index = 0; index < needed.length; index++) {
    const actionId = needed[index]!
    if (tracks.has(actionId)) continue
    const bytes = externalBytes.get(actionId)
    const resolved = plan.externalSounds.find((entry) => entry.actionId === actionId)
    if (!bytes || !resolved) {
      throw new SoundError('SOUND_RENDER_FAILED', `缺少外部音效素材：${actionId}`)
    }
    const path = join(media.workRoot, `external-${index}${audioExtensionOf(resolved.contentType)}`)
    await writeFile(path, bytes, { mode: 0o444 })
    const pcm = await decodePcm(media, path, {
      label: `外部音效 ${actionId}`,
      maxOutputBytes: Math.max(MIN_STDOUT_BYTES, Math.min(MAX_PCM_STDOUT_BYTES, bytes.length * 8)),
      errorCode: 'SOUND_RENDER_FAILED',
    })
    tracks.set(actionId, pcm)
  }
  return tracks
}

function musicSummary(plan: SoundSnapshot): SoundRenderResult['music'] {
  const { id, ...identity } = musicIdentity(plan)
  return {
    specId: id,
    ...identity,
    frames: plan.music.frames,
    fps: plan.music.fps,
    samples: plan.music.samples,
    durationSeconds: plan.music.durationSeconds,
  }
}

function buildResult(input: {
  plan: SoundSnapshot
  mix: SoundMixAnalysis
  output: SoundOutputProbe
  frames: SoundFrameSignature
}): SoundRenderResult {
  const { plan, mix, output, frames } = input
  const verification = verifySoundOutput({
    plan,
    output,
    frames,
    mix,
    timeline: plan.timeline,
  })
  if (!verification.ok) {
    throw new SoundError('SOUND_OUTPUT_INVALID', `混音输出校验失败：${verification.failures.join(',')}`)
  }
  return {
    formatVersion: 1,
    editorRevision: plan.editorRevision,
    planDigest: plan.planDigest,
    profile: plan.profile,
    timeline: plan.timeline,
    shots: plan.shots,
    music: musicSummary(plan),
    mix,
    output,
    frames,
    verification,
  }
}

@Injectable()
export class SoundMediaService {
  @Inject(REQUEST) private readonly request?: FastifyRequest
  @Inject(WorkbenchAccessService) private readonly access!: WorkbenchAccessService
  @Inject(EditorDeliveryDatabaseService) private readonly delivery!: EditorDeliveryDatabaseService
  @Inject(BookStudioPlatformService) private readonly books!: BookStudioPlatformService

  private async authorizeProject(request: FastifyRequest) {
    const authorized = await this.access.authorizeProjectScope(
      {
        workspaceId: routeParam(request, 'workspaceId'),
        workbench: routeParam(request, 'workbench'),
        projectId: routeParam(request, 'projectId'),
        cookieHeader: requestHeader(request, 'cookie'),
        action: 'export_project_sound',
      },
      true,
    )
    if (authorized.workbench !== 'cy') unavailableVoice()
    return authorized
  }

  private async originalVoice(timeline: SoundTimeline) {
    const request = this.request
    if (!request) {
      if (timeline.bookShotEnds) unavailableVoice()
      return null
    }
    const authorized = await this.authorizeProject(request)
    const scope = {
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      workbench: 'cy' as const,
    }
    const store = await this.delivery.store()
    const handoff = await store.findHandoffByTarget(scope, authorized.project.id)
    if (handoff?.sourceKind !== 'book-draft') {
      if (timeline.bookShotEnds) unavailableVoice()
      return null
    }
    const bookId = handoff.metadata.book?.bookId
    if (!bookId) unavailableVoice()
    const origin = await this.delivery.bookSource(scope, bookId)
    if (!origin) unavailableVoice()
    const audio = handoffVoice(handoff, timeline, origin.drafts)
    if (!audio) return null
    const caller = { ownerNamespace: authorized.ownerNamespace, actorId: authorized.userId }
    return this.readOriginal(caller, audio)
  }

  private async readOriginal(caller: BookStudioCaller, audio: CreationVoice) {
    const version = await this.books.getVersion(caller, audio.versionId).catch(unavailableVoice)
    if (
      version.status !== 'ready' ||
      version.versionId !== audio.versionId ||
      version.sha256 !== audio.sha256 ||
      version.contentType !== audio.contentType ||
      version.byteSize !== audio.byteSize
    )
      unavailableVoice()
    return verifiedSourceAudio(this.books, caller, audio).catch(unavailableVoice)
  }

  async render(input: SoundMediaRenderInput): Promise<SoundMediaRenderResult> {
    const workspace = await openMediaWorkspace()
    try {
      return await this.renderIn(workspace.media, input)
    } finally {
      await closeMediaWorkspace(workspace)
    }
  }

  private async renderIn(media: MediaEnv, input: SoundMediaRenderInput): Promise<SoundMediaRenderResult> {
    const { plan, sourceBytes, externalBytes } = input
    const sourcePath = join(media.inputRoot, 'source.mp4')
    await writeFile(sourcePath, sourceBytes, { mode: 0o444 })
    let probeResult: ProbedMedia
    try {
      probeResult = await probe(media, sourcePath, false)
    } catch (error) {
      if (error instanceof SoundError) throw error
      return mapRenderError(error, 'SOUND_MEDIA_INVALID', '源视频探测')
    }
    validateSourceProbe(probeResult, plan.timeline)
    const original = await this.originalVoice(plan.timeline)
    const voicePath = original ? join(media.inputRoot, 'voice.bin') : sourcePath
    if (original) await writeFile(voicePath, original, { mode: 0o444 })
    const voice = await decodePcm(media, voicePath, {
      label: '解码口播',
      maxOutputBytes: pcmCap(probeResult.durationSeconds),
      errorCode: 'SOUND_VOICE_MISSING',
    })
    const tracks = await decodeExternalTracks(media, plan, externalBytes)
    const mixed = mixSound({ plan, voice, externalTracks: tracks })
    const wavPath = join(media.workRoot, 'mix.wav')
    await writeFile(wavPath, encodeWavPcm16(mixed.mixed, SAMPLE_RATE, CHANNELS), { mode: 0o444 })
    const outputPath = join(media.workRoot, 'output.mp4')
    await muxOutput(media, sourcePath, wavPath, outputPath)
    const outputProbe = outputProbeOf(await probe(media, outputPath, true))
    const frames = await frameSignature(media, outputPath, plan.timeline.frameCount)
    const outputBytes = await readFile(outputPath)
    const result = buildResult({ plan, mix: mixed.analysis, output: outputProbe, frames })
    return { outputBytes, result }
  }

  async verifyStored(input: {
    plan: SoundSnapshot
    timeline: SoundTimeline
    mix: SoundMixAnalysis
    outputBytes: Buffer
  }): Promise<SoundStoredVerifyResult> {
    const workspace = await openMediaWorkspace()
    try {
      const media = workspace.media
      const outputPath = join(media.inputRoot, 'output.mp4')
      await writeFile(outputPath, input.outputBytes, { mode: 0o444 })
      const output = outputProbeOf(await probe(media, outputPath, true))
      const frames = await frameSignature(media, outputPath, input.timeline.frameCount)
      const verification = verifySoundOutput({
        plan: input.plan,
        output,
        frames,
        mix: input.mix,
        timeline: input.timeline,
      })
      return { output, frames, verification }
    } finally {
      await closeMediaWorkspace(workspace)
    }
  }

  async decodeOutputAudio(outputBytes: Buffer): Promise<Float32Array> {
    const workspace = await openMediaWorkspace()
    try {
      const media = workspace.media
      const outputPath = join(media.inputRoot, 'output.mp4')
      await writeFile(outputPath, outputBytes, { mode: 0o444 })
      return await decodePcm(media, outputPath, {
        label: '解码导出音轨',
        maxOutputBytes: MAX_PCM_STDOUT_BYTES,
        errorCode: 'SOUND_RENDER_FAILED',
      })
    } finally {
      await closeMediaWorkspace(workspace)
    }
  }
}
