import type { FreeFilm } from '../books/free-film.ts'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { assertFilmProbe, filmDecodeArgs, filmEncodeArgs } from '../book-studio-film-check.ts'
import { BookError } from '../books/errors.ts'
import { evaluatePage, captureSandboxFrames, openSandboxPage, type SandboxChromium } from './chromium.ts'
import { RenderError, isRenderError, renderFail } from './errors.ts'
import { resolveTools } from './engine-support.ts'
import { buildFreeHtml, type FreeHtmlCaption } from './free-html.ts'
import { probeMediaFile } from './media.ts'
import { runSandboxCommand } from './process.ts'
import { SANDBOX_PROFILE, buildSandboxEnv, buildSandboxPlan, type SandboxPlan } from './sandbox-policy.ts'
import { createSandboxJob } from './sandbox-runtime.ts'
import type { SandboxJob } from './sandbox-types.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from './scratch.ts'

const FREE_RENDER_TIMEOUT_MS = 360_000

export type FreeSandboxInput = {
  film?: FreeFilm
  pages?: ReadonlyMap<number, Buffer>
  title: string
  concept: string
  source: string
  captions: readonly FreeHtmlCaption[]
  frames: number
  fps: number
  width: number
  height: number
  audio: Buffer
  audioContentType: string
  audioFileName: string
}

export type FreeSandboxOptions = {
  scratchRoot?: string
  timeoutMs?: number
}

type FreeSandboxEvidence = {
  sandboxProfile: string
  plan: SandboxPlan
  envKeys: string[]
  chromium: {
    product: string
    userAgent: string
    protocolVersion: string
  }
  blockedRequests: number
  frames: number
  durationSeconds: number
  width: number
  height: number
  fps: number
  scratchCleaned: boolean
  publishableFiles: number
}

export type FreeSandboxOutput = {
  bytes: Buffer
  duration: number
  frames: number
  width: number
  height: number
  fps: number
  evidence: FreeSandboxEvidence
}

function sandboxEnv(scratch: SandboxScratch): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

function audioExtension(contentType: string): string {
  const normalized = contentType.split(';', 1)[0]!.trim().toLowerCase()
  if (normalized === 'audio/wav' || normalized === 'audio/x-wav') return '.wav'
  if (normalized === 'audio/mpeg') return '.mp3'
  if (normalized === 'audio/mp4' || normalized === 'audio/aac') return '.m4a'
  if (normalized === 'audio/ogg' || normalized === 'audio/opus') return '.ogg'
  if (normalized === 'audio/flac') return '.flac'
  if (normalized === 'audio/webm') return '.webm'
  return '.bin'
}

function remainingMs(deadline: number, cap = 30_000): number {
  const left = deadline - Date.now()
  if (left <= 0) renderFail('RENDER_TIMEOUT', '自由创作渲染超过硬超时')
  return Math.min(cap, Math.max(1, left))
}

function checkBlocked(chromium: SandboxChromium): void {
  if (chromium.blockedRequests.length > 0) {
    throw new BookError('BOOK_CREATION_NETWORK_BLOCKED', '自由创作渲染尝试访问外部网络，已拒绝。')
  }
}

function mapFreeFailure(error: unknown): never {
  if (error instanceof BookError) {
    if (error.code === 'BOOK_RENDER_FAILED') {
      throw new BookError('BOOK_CREATION_RENDER_FAILED', '自由创作渲染失败，未生成可发布文件。')
    }
    throw error
  }
  if (isRenderError(error) || error instanceof RenderError) {
    const code = (error as RenderError).code
    if (code === 'RENDER_TIMEOUT') {
      throw new BookError('BOOK_CREATION_TIMEOUT', '自由创作渲染超时，已清理临时目录且未生成可发布文件。')
    }
    if (code === 'RENDER_AST_REJECTED') {
      throw new BookError('BOOK_CREATION_AST_REJECTED', 'TSX 片段未通过白名单校验。')
    }
    if (code === 'RENDER_NETWORK_FORBIDDEN') {
      throw new BookError('BOOK_CREATION_NETWORK_BLOCKED', '自由创作渲染尝试访问外部网络，已拒绝。')
    }
    throw new BookError('BOOK_CREATION_RENDER_FAILED', '自由创作渲染失败，未生成可发布文件。')
  }
  throw new BookError('BOOK_CREATION_RENDER_FAILED', '自由创作渲染失败，未生成可发布文件。')
}

type EncodeContext = {
  scratch: SandboxScratch
  job: SandboxJob
  tools: ReturnType<typeof resolveTools>
  env: NodeJS.ProcessEnv
  deadline: number
  input: FreeSandboxInput
  duration: number
}

async function encodeAndVerify(context: EncodeContext): Promise<{ bytes: Buffer; duration: number }> {
  const { scratch, job, tools, env, deadline, input, duration } = context
  const audioPath = join(scratch.inputDir, `audio${audioExtension(input.audioContentType)}`)
  await writeFile(audioPath, input.audio)
  const outputPath = join(scratch.outputDir, 'free.mp4')
  await runSandboxCommand({
    command: tools.ffmpegPath,
    toolRole: 'ffmpeg',
    args: filmEncodeArgs(input.fps, { framesDir: scratch.framesDir, audioPath, outputPath }, duration),
    env,
    timeoutMs: remainingMs(deadline, FREE_RENDER_TIMEOUT_MS),
    label: 'ffmpeg 自由创作成片编码',
    job,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
  const probed = await probeMediaFile({
    path: outputPath,
    job,
    deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env,
    timeoutMs: remainingMs(deadline, FREE_RENDER_TIMEOUT_MS),
    countFrames: true,
    invalidCode: 'RENDER_OUTPUT_INVALID',
  })
  assertFilmProbe(input, probed, duration)
  await runSandboxCommand({
    command: tools.ffmpegPath,
    toolRole: 'ffmpeg',
    args: filmDecodeArgs(outputPath),
    env,
    timeoutMs: remainingMs(deadline, FREE_RENDER_TIMEOUT_MS),
    label: 'ffmpeg 自由创作成片完整解码校验',
    job,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_OUTPUT_INVALID',
  })
  const bytes = await readFile(outputPath)
  return { bytes, duration: Math.round(probed.durationSeconds * 1000) / 1000 }
}

type FreeCapture = {
  scratch: SandboxScratch
  job: SandboxJob
  tools: ReturnType<typeof resolveTools>
  env: NodeJS.ProcessEnv
  chromiumInfo: FreeSandboxEvidence['chromium']
  blockedRequests: number
}

type FreeSandboxState = {
  scratch?: SandboxScratch
  chromium?: SandboxChromium
}

async function installFreePages(
  input: FreeSandboxInput,
  chromium: SandboxChromium,
  sessionId: string,
  deadline: number,
) {
  // Send only raster bytes over the existing CDP session, outside the navigation URL.
  for (const number of new Set(input.film?.map((shot) => shot.scene.page))) {
    const jpeg = input.pages?.get(number)
    if (!Number.isSafeInteger(number) || !Buffer.isBuffer(jpeg) || jpeg[0] !== 255 || jpeg[1] !== 216)
      renderFail('RENDER_FAILED', '缺少书页像素')
    await evaluatePage(
      chromium,
      sessionId,
      `installFreePage(${number},"${jpeg.toString('base64')}")`,
      deadline,
    )
  }
}

async function captureFreeArtifacts(
  input: FreeSandboxInput,
  deadline: number,
  options: FreeSandboxOptions,
  state: FreeSandboxState,
): Promise<FreeCapture> {
  const html = buildFreeHtml({
    title: input.title,
    concept: input.concept,
    source: input.source,
    captions: input.captions,
    fps: input.fps,
    frames: input.frames,
    film: input.film,
  })
  remainingMs(deadline)
  const scratch = await createSandboxScratch(options.scratchRoot)
  state.scratch = scratch
  const job = createSandboxJob(scratch)
  const env = sandboxEnv(scratch)
  const tools = resolveTools(undefined)
  const chromium = await job.launchChromium({
    chromiumPath: tools.chromiumPath,
    profileDir: scratch.profileDir,
    env,
    width: input.width,
    height: input.height,
    timeoutMs: remainingMs(deadline),
  })
  state.chromium = chromium
  const page = await openSandboxPage(chromium, {
    html,
    width: input.width,
    height: input.height,
    deadline,
  })
  await installFreePages(input, chromium, page.sessionId, deadline)
  await captureSandboxFrames(chromium, page.sessionId, {
    framesDir: scratch.framesDir,
    count: input.frames,
    renderFunction: 'renderFreeFrame',
    deadline,
  })
  checkBlocked(chromium)
  const chromiumInfo = {
    product: chromium.version.product,
    userAgent: chromium.version.userAgent,
    protocolVersion: chromium.version.protocolVersion,
  }
  const blockedRequests = chromium.blockedRequests.length
  await chromium.close()
  delete state.chromium
  if (Date.now() >= deadline) renderFail('RENDER_TIMEOUT', '自由创作渲染超过硬超时')
  return { scratch, job, tools, env, chromiumInfo, blockedRequests }
}

export async function renderFreeSandbox(
  input: FreeSandboxInput,
  options: FreeSandboxOptions = {},
): Promise<FreeSandboxOutput> {
  const timeoutMs = options.timeoutMs ?? FREE_RENDER_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  const state: FreeSandboxState = {}
  try {
    const captured = await captureFreeArtifacts(input, deadline, options, state)
    const verified = await encodeAndVerify({
      scratch: captured.scratch,
      job: captured.job,
      tools: captured.tools,
      env: captured.env,
      deadline,
      input,
      duration: input.frames / input.fps,
    })
    const scratchRoot = captured.scratch.root
    await cleanupSandboxScratch(captured.scratch)
    delete state.scratch
    return {
      bytes: verified.bytes,
      duration: verified.duration,
      frames: input.frames,
      width: input.width,
      height: input.height,
      fps: input.fps,
      evidence: {
        sandboxProfile: SANDBOX_PROFILE,
        plan: buildSandboxPlan(timeoutMs),
        envKeys: Object.keys(captured.env).sort(),
        chromium: captured.chromiumInfo,
        blockedRequests: captured.blockedRequests,
        frames: input.frames,
        durationSeconds: verified.duration,
        width: input.width,
        height: input.height,
        fps: input.fps,
        scratchCleaned: !existsSync(scratchRoot),
        publishableFiles: 0,
      },
    }
  } catch (error) {
    if (Date.now() >= deadline && (!(error instanceof BookError) || error.code === 'BOOK_RENDER_FAILED')) {
      throw new BookError('BOOK_CREATION_TIMEOUT', '自由创作渲染超时，已清理临时目录且未生成可发布文件。')
    }
    return mapFreeFailure(error)
  } finally {
    if (state.chromium !== undefined) await state.chromium.close().catch(() => undefined)
    if (state.scratch !== undefined) await cleanupSandboxScratch(state.scratch).catch(() => undefined)
  }
}
