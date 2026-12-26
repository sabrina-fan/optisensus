import type { SpeechOrders } from './speech-orders.ts'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Inject, Injectable } from '@nestjs/common'
import { isRenderError, type RenderError } from '../render/errors.ts'
import { readToolVersions } from '../render/media.ts'
import { buildSandboxEnv, buildSandboxPlan, SANDBOX_PROFILE } from '../render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../render/scratch.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import { resolveTools } from '../render/engine-support.ts'
import { sha256Hex } from './canonical.ts'
import { PopostError } from './errors.ts'
import { engineNotice, requirePopostEngine, type PopostEngineAccess } from './license.ts'
import { buildManifest, type ManifestVersions } from './manifest.ts'
import { buildRenderZip } from './package.ts'
import { PopostPlatformService } from './platform.service.ts'
import { buildPreviewSheet } from './preview-sheet.ts'
import { captureScenes, type SceneCapture } from './scene-capture.ts'
import type { PopostEngineId, PopostHttpScope, PopostRenderKind, PopostSpec } from './types.ts'
import { encodeVideo, type EncodedMovie, type EncodedPage } from './video-encode.ts'
import { planVisuals, type VisualPlan } from './visual-plan.ts'
import { planVoiceScenes, type VoicePlanResult } from './voice-plan.ts'
import { PopostSpeechService } from './speech.service.ts'

const RENDER_BUDGET_MS = 115_000
const TOOL_VERSION_TIMEOUT_MS = 10_000

export type RenderJob = {
  kind: PopostRenderKind
  engine: PopostEngineId
  name: string
  spec: PopostSpec
  snapshotDigest: string
  planDigest: string
  orders: SpeechOrders
  recordId: string
  actor: { ownerNamespace: string; userId: string }
  scope: PopostHttpScope
}

export type RenderOutcome = {
  manifest: Record<string, unknown>
  bytes: Buffer
  fileName: string
  contentType: string
}

type MediaOutput = {
  pages: EncodedPage[]
  movie: EncodedMovie | null
}

type WorkingSet = {
  scratch: SandboxScratch
  projectRoot: string
  voices: VoicePlanResult
  visuals: (VisualPlan | null)[]
  captures: Awaited<ReturnType<typeof captureScenes>>
  media: MediaOutput
  versions: ManifestVersions
}

function pngMagicOk(bytes: Buffer): boolean {
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  return bytes.length > magic.length && magic.every((value, index) => bytes[index] === value)
}

function mapRenderError(error: RenderError): PopostError {
  if (error.code === 'RENDER_FONT_FORBIDDEN' || error.code === 'RENDER_FONT_UNSUPPORTED') {
    return new PopostError('POPOST_FONT_UNAVAILABLE', error.message)
  }
  if (error.code === 'RENDER_LICENSE_BLOCKED') {
    return new PopostError('POPOST_LICENSE_BLOCKED', error.message)
  }
  if (error.code === 'RENDER_TIMEOUT') {
    return new PopostError('POPOST_TIMEOUT', error.message || '渲染超时，请缩短内容后重试')
  }
  return new PopostError('POPOST_RENDER_FAILED', error.message || '沙箱渲染失败，请稍后重试')
}

function mapFailure(error: unknown): PopostError {
  if (error instanceof PopostError) return error
  if (isRenderError(error)) return mapRenderError(error)
  if (error instanceof Error && error.message.length > 0) {
    return new PopostError('POPOST_RENDER_FAILED', error.message.slice(0, 400))
  }
  return new PopostError('POPOST_RENDER_FAILED', '沙箱渲染失败，请稍后重试')
}

async function readGraphicPages(captures: readonly SceneCapture[]): Promise<EncodedPage[]> {
  const pages: EncodedPage[] = []
  for (const capture of captures) {
    if (capture.pagePath === null) throw new PopostError('POPOST_RENDER_FAILED', '缺少图文页面')
    const bytes = await readFile(capture.pagePath)
    if (!pngMagicOk(bytes)) throw new PopostError('POPOST_RENDER_FAILED', '图文页面图像无效')
    pages.push({ id: `p${capture.index + 1}`, fileName: `p${capture.index + 1}.png`, bytes })
  }
  return pages
}

async function stageBytes(scratch: SandboxScratch, bytes: Buffer): Promise<void> {
  const path = join(scratch.stageDir, 'output.bin')
  await writeFile(path, bytes)
  const readBack = await readFile(path)
  if (readBack.length !== bytes.length || sha256Hex(readBack) !== sha256Hex(bytes)) {
    throw new PopostError('POPOST_RENDER_FAILED', '暂存输出校验失败')
  }
}

async function cleanupAndVerify(scratch: SandboxScratch): Promise<void> {
  await cleanupSandboxScratch(scratch)
  if (existsSync(scratch.root) || existsSync(scratch.stageDir)) {
    throw new PopostError('POPOST_RENDER_FAILED', '临时目录清理失败')
  }
}

function versionsOf(input: {
  job: RenderJob
  access: PopostEngineAccess
  chromiumVersion: string
  tools: { ffmpeg: string; ffprobe: string }
}): ManifestVersions {
  return {
    engine: input.job.engine,
    engineVersion: input.access.license.approvedVersion ?? '1.0.0',
    template: 'popost-scenes@1',
    sandbox: SANDBOX_PROFILE,
    ffmpeg: input.tools.ffmpeg,
    ffprobe: input.tools.ffprobe,
    chromium: input.chromiumVersion,
    node: process.version,
  }
}

@Injectable()
export class PopostRenderer {
  constructor(
    @Inject(PopostPlatformService) private readonly platform: PopostPlatformService,
    @Inject(PopostSpeechService) private readonly speech: PopostSpeechService,
  ) {}

  private runtimeOf(scratch: SandboxScratch) {
    const tools = resolveTools(undefined)
    const env = buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    })
    const job = createSandboxJob(scratch)
    const ctx = {
      deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
      env,
      deadline: Date.now() + RENDER_BUDGET_MS,
      job,
    }
    return { tools, env, ctx, job }
  }

  private async planSceneMedia(
    job: RenderJob,
    scratch: SandboxScratch,
    assetsDir: string,
    ctx: ReturnType<PopostRenderer['runtimeOf']>['ctx'],
  ) {
    const caller = this.platform.callerOf(job.actor)
    const voices = await planVoiceScenes({
      spec: job.spec,
      snapshotDigest: job.snapshotDigest,
      caller,
      scope: job.scope,
      platform: this.platform,
      speech: this.speech,
      orders: job.orders,
      assetsDir,
      workDir: scratch.workDir,
      ctx,
    })
    const visuals = await planVisuals({
      spec: job.spec,
      sceneSeconds: voices.scenes.map((voice) => voice.seconds),
      caller,
      platform: this.platform,
      assetsDir,
      workDir: scratch.workDir,
      ctx,
    })
    return { voices, visuals }
  }

  private async captureAndEncode(
    job: RenderJob,
    scratch: SandboxScratch,
    inputs: { voices: WorkingSet['voices']; visuals: WorkingSet['visuals'] },
    runtime: ReturnType<PopostRenderer['runtimeOf']>,
  ) {
    const projectRoot = join(scratch.stageDir, 'project')
    const captures = await captureScenes({
      spec: job.spec,
      voices: inputs.voices.scenes,
      visuals: inputs.visuals,
      projectRoot,
      workDir: scratch.workDir,
      profileDir: scratch.profileDir,
      chromiumPath: runtime.tools.chromiumPath,
      env: runtime.env,
      ctx: runtime.ctx,
    })
    const media: MediaOutput =
      job.spec.format === 'video'
        ? await encodeVideo({
            spec: job.spec,
            voices: inputs.voices.scenes,
            visuals: inputs.visuals,
            captures: captures.scenes,
            workDir: scratch.workDir,
            ctx: runtime.ctx,
          })
        : { pages: await readGraphicPages(captures.scenes), movie: null }
    return { projectRoot, captures, media }
  }

  private async runPipeline(
    job: RenderJob,
    access: PopostEngineAccess,
    scratch: SandboxScratch,
  ): Promise<WorkingSet> {
    const runtime = this.runtimeOf(scratch)
    const toolVersions = await readToolVersions(
      runtime.ctx.deps,
      runtime.env,
      TOOL_VERSION_TIMEOUT_MS,
      runtime.job,
    )
    const projectRoot = join(scratch.stageDir, 'project')
    const assetsDir = join(projectRoot, 'assets')
    await mkdir(assetsDir, { recursive: true })
    const inputs = await this.planSceneMedia(job, scratch, assetsDir, runtime.ctx)
    const encoded = await this.captureAndEncode(job, scratch, inputs, runtime)
    return {
      scratch,
      projectRoot: encoded.projectRoot,
      voices: inputs.voices,
      visuals: inputs.visuals,
      captures: encoded.captures,
      media: encoded.media,
      versions: versionsOf({
        job,
        access,
        chromiumVersion: encoded.captures.chromiumVersion,
        tools: toolVersions,
      }),
    }
  }

  private manifestBase(job: RenderJob, access: PopostEngineAccess, work: WorkingSet) {
    return {
      kind: job.kind,
      spec: job.spec,
      name: job.name,
      engine: job.engine,
      snapshotDigest: job.snapshotDigest,
      planDigest: job.planDigest,
      voices: work.voices.scenes,
      visuals: work.visuals,
      captures: work.captures.scenes,
      access,
      tool: engineNotice(job.engine),
      versions: work.versions,
      sandboxPlan: buildSandboxPlan(RENDER_BUDGET_MS),
    }
  }

  private async previewOutcome(
    job: RenderJob,
    access: PopostEngineAccess,
    work: WorkingSet,
  ): Promise<RenderOutcome> {
    const jpeg = await buildPreviewSheet({
      name: job.name,
      spec: job.spec,
      voices: work.voices.scenes,
      pages: work.media.pages,
    })
    const fileName = `popost-${job.recordId}-preview.jpg`
    const manifest = buildManifest({
      ...this.manifestBase(job, access, work),
      output: {
        kind: 'preview',
        fileName,
        contentType: 'image/jpeg',
        sha256: sha256Hex(jpeg),
        bytes: jpeg.length,
      },
    })
    await stageBytes(work.scratch, jpeg)
    return { manifest, bytes: jpeg, fileName, contentType: 'image/jpeg' }
  }

  private outputOf(job: RenderJob, work: WorkingSet): Record<string, unknown> {
    if (job.spec.format !== 'video' || work.media.movie === null) {
      return {
        kind: 'graphic',
        pages: work.media.pages.map((page) => ({
          id: page.id,
          fileName: page.fileName,
          sha256: sha256Hex(page.bytes),
          bytes: page.bytes.length,
          width: job.spec.width,
          height: job.spec.height,
        })),
      }
    }
    const movie = work.media.movie
    return {
      kind: 'video',
      movie: {
        fileName: 'movie.mp4',
        sha256: sha256Hex(movie.bytes),
        bytes: movie.bytes.length,
        width: movie.width,
        height: movie.height,
        fps: 30,
        frames: movie.frames,
        durationSeconds: movie.durationSeconds,
        audio: movie.audio,
      },
      pages: work.media.pages.map((page) => ({
        id: page.id,
        fileName: page.fileName,
        sha256: sha256Hex(page.bytes),
        bytes: page.bytes.length,
      })),
    }
  }

  private async renderOutcome(
    job: RenderJob,
    access: PopostEngineAccess,
    work: WorkingSet,
  ): Promise<RenderOutcome> {
    const manifest = buildManifest({
      ...this.manifestBase(job, access, work),
      output: this.outputOf(job, work),
    })
    const bytes = await buildRenderZip({
      manifest,
      spec: job.spec,
      voices: work.voices.scenes,
      visuals: work.visuals,
      captures: work.captures.scenes,
      projectRoot: work.projectRoot,
      pages: work.media.pages,
      movieBytes: work.media.movie?.bytes ?? null,
    })
    await stageBytes(work.scratch, bytes)
    return {
      manifest,
      bytes,
      fileName: `popost-${job.recordId}.zip`,
      contentType: 'application/zip',
    }
  }

  async render(job: RenderJob): Promise<RenderOutcome> {
    const access = requirePopostEngine(job.engine)
    const scratch = await createSandboxScratch()
    let outcome: RenderOutcome | undefined
    let failure: unknown
    try {
      const work = await this.runPipeline(job, access, scratch)
      outcome =
        job.kind === 'preview'
          ? await this.previewOutcome(job, access, work)
          : await this.renderOutcome(job, access, work)
    } catch (error) {
      failure = error
    }
    try {
      await cleanupAndVerify(scratch)
    } catch (error) {
      if (failure === undefined) failure = error
    }
    if (failure !== undefined) throw mapFailure(failure)
    if (outcome === undefined) throw new PopostError('POPOST_RENDER_FAILED', '沙箱渲染失败，请稍后重试')
    return outcome
  }
}
