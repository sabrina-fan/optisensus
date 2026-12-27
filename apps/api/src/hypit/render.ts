import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  captureSandboxFrames,
  evaluatePage,
  openSandboxPage,
  readRenderedFonts,
  type SandboxChromium,
} from '../render/chromium.ts'
import { resolveTools } from '../render/engine-support.ts'
import { isRenderError } from '../render/errors.ts'
import type { RenderToolPaths } from '../render/engine-types.ts'
import { runSandboxCommand } from '../render/process.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../render/scratch.ts'
import type { SandboxJob } from '../render/sandbox-types.ts'
import { checkInterrupted, fail } from './errors.ts'
import {
  inspectRenderedMp4,
  round3,
  verifyMediaTools,
  type MediaDeps,
  type MediaStreamInfo,
} from './media-core.ts'
import { buildRenderDocument } from './render-html.ts'
import { withStagedOutput } from './staging.ts'
import type { RenderProgram } from './svml-model.ts'

const DEFAULT_RENDER_TIMEOUT_MS = 120_000
const CJK_FONT = /Noto|CJK|PingFang|Hiragino|YaHei|Heiti|Songti|WenQuanYi|Droid Sans Fallback/u
const CAPTION_SELECTOR = '#hypit-caption'

export type RenderDeps = {
  chromiumPath: string
  ffmpegPath: string
  ffprobePath: string
  signal?: AbortSignal
  timeoutMs?: number
}

export type RenderOutputInfo = {
  path: string
  sha256: string
  bytes: number
  width: number
  height: number
  frameRate: number
  frameCount: number
  durationSeconds: number
  hasAudio: boolean
  chineseFontFamily: string
  chineseFonts: string[]
}

type FontInfo = { chineseFontFamily: string; chineseFonts: string[] }

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) fail('RENDER_TIMEOUT', '渲染超过时限')
  return Math.min(remaining, 30_000)
}

function mapRenderFailure(error: unknown): never {
  if (!isRenderError(error)) throw error
  if (error.code === 'RENDER_DEPENDENCY_MISSING') {
    fail('DEPENDENCY_MISSING', error.message, error.detail)
  }
  if (error.code === 'RENDER_TIMEOUT') fail('RENDER_TIMEOUT', error.message, error.detail)
  fail('RENDER_FAILED', error.message, error.detail)
}

function fontInfoOf(families: readonly string[]): FontInfo {
  if (families.length === 0) fail('RENDER_FAILED', 'Chromium 未报告实际使用字体')
  const chinese = families.find((family) => CJK_FONT.test(family)) ?? families[0]
  if (chinese === undefined) fail('RENDER_FAILED', '未读取到字体')
  return { chineseFontFamily: chinese, chineseFonts: [...families] }
}

function encodeArgs(program: RenderProgram, framesDir: string, stagePath: string): string[] {
  const fps = program.clock.frameRate
  return [
    '-y',
    '-v',
    'error',
    '-framerate',
    String(fps),
    '-i',
    join(framesDir, 'frame-%05d.jpg'),
    '-f',
    'lavfi',
    '-i',
    'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-t',
    String(program.timeline.frameCount / fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(fps),
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    stagePath,
  ]
}

type FrameCaptureInput = {
  signal: AbortSignal | undefined
  program: RenderProgram
  scratch: SandboxScratch
  job: SandboxJob
  env: NodeJS.ProcessEnv
  chromiumPath: string
  deadline: number
}

async function captureProgramFrames(input: FrameCaptureInput): Promise<FontInfo> {
  let chromium: SandboxChromium | undefined
  const abort = () => {
    void chromium?.close().catch(() => undefined)
  }
  checkInterrupted(input.signal)
  try {
    chromium = await input.job.launchChromium({
      chromiumPath: input.chromiumPath,
      profileDir: input.scratch.profileDir,
      env: input.env,
      width: input.program.canvas.width,
      height: input.program.canvas.height,
      timeoutMs: remainingMs(input.deadline),
    })
    input.signal?.addEventListener('abort', abort, { once: true })
    checkInterrupted(input.signal)
    const page = await openSandboxPage(chromium, {
      html: buildRenderDocument(input.program),
      width: input.program.canvas.width,
      height: input.program.canvas.height,
      deadline: input.deadline,
    })
    await evaluatePage(
      chromium,
      page.sessionId,
      'Promise.all(Array.from(document.images, image => image.decode()))',
      input.deadline,
    )
    await evaluatePage(chromium, page.sessionId, 'window.__hypitRender(0)', input.deadline)
    const families = await readRenderedFonts(chromium, page.sessionId, CAPTION_SELECTOR, input.deadline)
    const fonts = fontInfoOf(families)
    await captureSandboxFrames(chromium, page.sessionId, {
      framesDir: input.scratch.framesDir,
      count: input.program.timeline.frameCount,
      renderFunction: 'window.__hypitRender',
      deadline: input.deadline,
    })
    if (chromium.blockedRequests.length > 0) {
      fail('RENDER_FAILED', '渲染页面尝试访问外部网络，已拒绝', chromium.blockedRequests[0]?.url)
    }
    return fonts
  } catch (error) {
    return mapRenderFailure(error)
  } finally {
    input.signal?.removeEventListener('abort', abort)
    if (chromium !== undefined) await chromium.close().catch(() => undefined)
  }
}

type EncodeInput = {
  program: RenderProgram
  framesDir: string
  stagePath: string
  ffmpegPath: string
  env: NodeJS.ProcessEnv
  job: SandboxJob
  deadline: number
}

async function encodeFrames(input: EncodeInput): Promise<void> {
  try {
    await runSandboxCommand({
      command: input.ffmpegPath,
      toolRole: 'ffmpeg',
      job: input.job,
      args: encodeArgs(input.program, input.framesDir, input.stagePath),
      env: input.env,
      timeoutMs: remainingMs(input.deadline),
      label: 'ffmpeg 渲染编码',
      missingCode: 'RENDER_DEPENDENCY_MISSING',
      timeoutCode: 'RENDER_TIMEOUT',
      failureCode: 'RENDER_FAILED',
    })
  } catch (error) {
    return mapRenderFailure(error)
  }
}

function assertRenderSpec(program: RenderProgram, probed: MediaStreamInfo): void {
  const video = probed.video
  if (video.width !== program.canvas.width) fail('RENDER_FAILED', '渲染输出规格与编译结果不一致')
  if (video.height !== program.canvas.height) fail('RENDER_FAILED', '渲染输出规格与编译结果不一致')
  if (Math.abs(video.frameRate - program.clock.frameRate) > 0.01) {
    fail('RENDER_FAILED', '渲染输出规格与编译结果不一致')
  }
  if (Math.abs(probed.durationSeconds - program.timeline.durationSeconds) > 0.15) {
    fail('RENDER_FAILED', '渲染输出规格与编译结果不一致')
  }
}

async function readOutputInfo(
  program: RenderProgram,
  outputPath: string,
  stagePath: string,
  probed: MediaStreamInfo,
  fontInfo: FontInfo,
): Promise<RenderOutputInfo> {
  const bytes = await readFile(stagePath)
  return {
    path: outputPath,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    width: probed.video.width,
    height: probed.video.height,
    frameRate: round3(probed.video.frameRate),
    frameCount: program.timeline.frameCount,
    durationSeconds: probed.durationSeconds,
    hasAudio: probed.audio,
    chineseFontFamily: fontInfo.chineseFontFamily,
    chineseFonts: fontInfo.chineseFonts,
  }
}

function sandboxEnvOf(scratch: SandboxScratch): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

function renderToolsOf(paths: RenderToolPaths): {
  ffmpegPath: string
  ffprobePath: string
  chromiumPath: string
} {
  const resolved = resolveTools(paths)
  return {
    ffmpegPath: resolved.ffmpegPath,
    ffprobePath: resolved.ffprobePath,
    chromiumPath: resolved.chromiumPath,
  }
}

async function renderInScratch(
  program: RenderProgram,
  outputPath: string,
  deps: RenderDeps,
  deadline: number,
): Promise<RenderOutputInfo> {
  const scratch = await createSandboxScratch()
  try {
    return await withStagedOutput(
      outputPath,
      'final.mp4',
      async (stagePath) => {
        const job = createSandboxJob(scratch)
        const tools = renderToolsOf({
          chromiumPath: deps.chromiumPath,
          ffmpegPath: deps.ffmpegPath,
          ffprobePath: deps.ffprobePath,
        })
        const env = sandboxEnvOf(scratch)
        const mediaDeps: MediaDeps = {
          ffmpegPath: tools.ffmpegPath,
          ffprobePath: tools.ffprobePath,
          timeoutMs: remainingMs(deadline),
          sandbox: { job, env },
        }
        checkInterrupted(deps.signal)
        await verifyMediaTools(mediaDeps, 'RENDER_TIMEOUT')
        const fontInfo = await captureProgramFrames({
          signal: deps.signal,
          program,
          scratch,
          job,
          env,
          chromiumPath: tools.chromiumPath,
          deadline,
        })
        checkInterrupted(deps.signal)
        await encodeFrames({
          program,
          framesDir: scratch.framesDir,
          stagePath,
          ffmpegPath: tools.ffmpegPath,
          env,
          job,
          deadline,
        })
        checkInterrupted(deps.signal)
        const probed = await inspectRenderedMp4(stagePath, {
          ...mediaDeps,
          timeoutMs: remainingMs(deadline),
        })
        assertRenderSpec(program, probed)
        return readOutputInfo(program, outputPath, stagePath, probed, fontInfo)
      },
      { stageRoot: scratch.stageDir },
    )
  } finally {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  }
}

async function renderProgramUnsafe(
  program: RenderProgram,
  outputPath: string,
  deps: RenderDeps,
): Promise<RenderOutputInfo> {
  try {
    const timeoutMs = deps.timeoutMs ?? DEFAULT_RENDER_TIMEOUT_MS
    return await renderInScratch(program, outputPath, deps, Date.now() + timeoutMs)
  } catch (error) {
    return mapRenderFailure(error)
  }
}

export async function renderProgramToMp4(
  program: RenderProgram,
  outputPath: string,
  deps: RenderDeps,
): Promise<RenderOutputInfo> {
  return renderProgramUnsafe(program, outputPath, deps)
}
