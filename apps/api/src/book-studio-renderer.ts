import { creationSignal, checkCreation } from './book-creation-control.js'
import { captureBookFrames } from './book-studio-footage-render.js'
import { installPages } from './book-studio-page-render.js'
import type { StudioPages } from './book-studio-pages.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildBookHtml } from './book-studio-html.js'
import { assertFilmProbe, filmDecodeArgs, filmEncodeArgs } from './book-studio-film-check.js'
import { BookError } from './books/errors.js'
import { PALETTES, type StudioCaption, type StudioPalette, type StudioScene } from './books/studio.js'
import { openSandboxPage, type SandboxChromium } from './render/chromium.js'
import { RenderError, isRenderError } from './render/errors.js'
import { resolveTools } from './render/engine-support.js'
import {
  renderFreeSandbox,
  type FreeSandboxInput,
  type FreeSandboxOptions,
  type FreeSandboxOutput,
} from './render/free-sandbox.js'
import { probeMediaFile } from './render/media.js'
import { runSandboxCommand } from './render/process.js'
import { buildSandboxEnv } from './render/sandbox-policy.js'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from './render/scratch.js'
import { createSandboxJob } from './render/sandbox-runtime.js'
import type { SandboxJob } from './render/sandbox-types.js'

type StudioLayoutColors = Omit<StudioPalette, 'option' | 'label'>
type BookFrames = {
  footage?: ReadonlyMap<string, Buffer>
  pages?: StudioPages
  scenes: readonly StudioScene[]
  captions: readonly StudioCaption[]
  frames: number
  fps: number
  width: number
  height: number
}
export type LayoutPreviewInput = BookFrames & {
  title?: string
  previewFrame: number
  previewFrames?: number[]
  colors?: StudioLayoutColors
}

export type LayoutPreviewOutput = {
  option: 0 | 1 | 2
  bytes: Buffer
}

export type FilmRenderInput = BookFrames & {
  variant?: 0 | 1 | 2
  title: string
  palette: StudioPalette
  audio: Buffer
  audioContentType: string
  audioFileName: string
}

export type FilmRenderOutput = {
  bytes: Buffer
  duration: number
  frames: number
  width: number
  height: number
  fps: number
}

export type AudioProbeResult = {
  duration: number
}

const PREVIEW_TIMEOUT_MS = 120_000
const FILM_TIMEOUT_MS = 360_000
const AUDIO_PROBE_TIMEOUT_MS = 30_000
function previewHtml(input: LayoutPreviewInput, entry: StudioPalette): string {
  return buildBookHtml({
    title: input.title ?? '排版预览',
    ...(input.colors ? { variant: input.previewFrames?.length ? 0 : entry.option } : {}),
    slots: input.pages?.slots ?? [],
    scenes: input.scenes,
    captions: input.captions,
    frames: input.frames,
    fps: input.fps,
    width: input.width,
    height: input.height,
    palette: input.colors ?? entry,
  })
}

function renderFailure(error: unknown): never {
  if (error instanceof BookError) throw error
  if (isRenderError(error)) {
    if (error.code === 'RENDER_TIMEOUT') {
      throw new BookError('BOOK_RENDER_FAILED', '成片渲染超时，请稍后重试。')
    }
    if (error.code === 'RENDER_NETWORK_FORBIDDEN') {
      throw new BookError('BOOK_RENDER_FAILED', '渲染页面尝试访问外部网络，已拒绝。')
    }
    if (error.code === 'RENDER_DEPENDENCY_MISSING') {
      throw new BookError('BOOK_RENDER_FAILED', '渲染依赖缺失，请检查本机渲染工具。')
    }
    throw new BookError('BOOK_RENDER_FAILED', '成片渲染失败，请稍后重试。')
  }
  if (error instanceof RenderError) {
    throw new BookError('BOOK_RENDER_FAILED', '成片渲染失败，请稍后重试。')
  }
  throw new BookError('BOOK_RENDER_FAILED', '成片渲染失败，请稍后重试。')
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

function checkBlocked(chromium: SandboxChromium): void {
  if (chromium.blockedRequests.length > 0) {
    throw new BookError('BOOK_RENDER_FAILED', '渲染页面尝试访问外部网络，已拒绝。')
  }
}

async function captureFilmFrames(
  chromium: SandboxChromium,
  input: FilmRenderInput,
  scratch: SandboxScratch,
  deadline: number,
  job: SandboxJob,
): Promise<void> {
  const html = buildBookHtml({
    title: input.title,
    slots: input.pages?.slots ?? [],
    scenes: input.scenes,
    captions: input.captions,
    frames: input.frames,
    fps: input.fps,
    width: input.width,
    height: input.height,
    palette: input.palette,
    ...(input.variant === undefined ? {} : { variant: input.variant }),
  })
  const page = await openSandboxPage(chromium, {
    html,
    width: input.width,
    height: input.height,
    deadline,
  })
  await installPages(chromium, page.sessionId, input.pages, deadline)
  await captureBookFrames({
    input,
    chromium,
    sessionId: page.sessionId,
    scratch,
    deadline,
    job,
    env: sandboxEnv(scratch),
    framesDir: scratch.framesDir,
  })
  checkBlocked(chromium)
}

type FilmEncodeContext = {
  input: FilmRenderInput
  scratch: SandboxScratch
  job: SandboxJob
  env: NodeJS.ProcessEnv
  tools: ReturnType<typeof resolveTools>
  deadline: number
}

async function encodeFilm(context: FilmEncodeContext): Promise<{ outputPath: string; duration: number }> {
  const { input, scratch, job, env, tools, deadline } = context
  const audioPath = join(scratch.inputDir, `audio${audioExtension(input.audioContentType)}`)
  await writeFile(audioPath, input.audio)
  const outputPath = join(scratch.outputDir, 'film.mp4')
  const duration = input.frames / input.fps
  await runSandboxCommand({
    command: tools.ffmpegPath,
    toolRole: 'ffmpeg',
    job,
    args: filmEncodeArgs(input.fps, { framesDir: scratch.framesDir, audioPath, outputPath }, duration),
    env,
    timeoutMs: Math.max(1_000, deadline - Date.now()),
    label: 'ffmpeg 图书成片编码',
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
  return { outputPath, duration }
}

async function verifyFilm(
  input: FilmRenderInput,
  job: SandboxJob,
  tools: ReturnType<typeof resolveTools>,
  env: NodeJS.ProcessEnv,
  output: { outputPath: string; duration: number; deadline: number },
): Promise<{ bytes: Buffer; duration: number }> {
  const probed = await probeMediaFile({
    path: output.outputPath,
    job,
    deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env,
    timeoutMs: Math.max(1_000, output.deadline - Date.now()),
    countFrames: true,
    invalidCode: 'RENDER_OUTPUT_INVALID',
  })
  assertFilmProbe(input, probed, output.duration)
  await runSandboxCommand({
    command: tools.ffmpegPath,
    toolRole: 'ffmpeg',
    job,
    args: filmDecodeArgs(output.outputPath),
    env,
    timeoutMs: Math.max(1_000, output.deadline - Date.now()),
    label: 'ffmpeg 成片完整解码校验',
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_OUTPUT_INVALID',
  })
  const bytes = await readFile(output.outputPath)
  return { bytes, duration: Math.round(probed.durationSeconds * 1000) / 1000 }
}

export class BookStudioRenderer {
  async resizeReference(
    bytes: Buffer,
    width: 480 | 400,
    format: 'jpeg' | 'png' | 'webp' = 'jpeg',
  ): Promise<Buffer> {
    const scratch = await createSandboxScratch()
    try {
      const path = join(scratch.inputDir, 'source.jpg')
      const out = join(scratch.workDir, 'scaled.jpg')
      await writeFile(path, bytes)
      await runSandboxCommand({
        command: resolveTools(undefined).ffmpegPath,
        toolRole: 'ffmpeg',
        job: createSandboxJob(scratch),
        args: [
          '-nostdin',
          '-v',
          'error',
          '-f',
          { jpeg: 'mjpeg', png: 'png_pipe', webp: 'webp_pipe' }[format],
          '-i',
          path,
          '-frames:v',
          '1',
          '-vf',
          'scale=' + width + ':-2',
          out,
        ],
        env: sandboxEnv(scratch),
        timeoutMs: 60000,
        label: '参考画面缩放',
        missingCode: 'RENDER_DEPENDENCY_MISSING',
        timeoutCode: 'RENDER_TIMEOUT',
        failureCode: 'RENDER_OUTPUT_INVALID',
      })
      return await readFile(out)
    } catch (error) {
      return renderFailure(error)
    } finally {
      await cleanupSandboxScratch(scratch)
    }
  }

  async probeAudio(bytes: Buffer): Promise<AudioProbeResult> {
    let scratch: SandboxScratch | undefined
    try {
      scratch = await createSandboxScratch()
      const job = createSandboxJob(scratch)
      const env = sandboxEnv(scratch)
      const tools = resolveTools(undefined)
      const audioPath = join(scratch.inputDir, 'audio.bin')
      await writeFile(audioPath, bytes)
      const probed = await probeMediaFile({
        path: audioPath,
        job,
        deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
        env,
        timeoutMs: AUDIO_PROBE_TIMEOUT_MS,
        countFrames: false,
        invalidCode: 'RENDER_AUDIO_INVALID',
      })
      if (probed.audio === null || probed.durationSeconds <= 0) {
        throw new BookError('BOOK_AUDIO_INVALID', '读不到有效音轨，请换一个可播放的音频文件。')
      }
      return { duration: Math.round(probed.durationSeconds * 1000) / 1000 }
    } catch (error) {
      if (error instanceof BookError) throw error
      if (isRenderError(error)) {
        if (error.code === 'RENDER_DEPENDENCY_MISSING' || error.code === 'RENDER_TIMEOUT') {
          throw new BookError('BOOK_RENDER_FAILED', '音频探测失败，请稍后重试。')
        }
        throw new BookError('BOOK_AUDIO_INVALID', '读不到有效音轨，请换一个可播放的音频文件。')
      }
      throw new BookError('BOOK_AUDIO_INVALID', '读不到有效音轨，请换一个可播放的音频文件。')
    } finally {
      if (scratch !== undefined) await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  }

  async renderLayoutPreviews(input: LayoutPreviewInput): Promise<LayoutPreviewOutput[]> {
    let scratch: SandboxScratch | undefined
    let chromium: SandboxChromium | undefined
    try {
      scratch = await createSandboxScratch()
      const job = createSandboxJob(scratch)
      const env = sandboxEnv(scratch)
      const tools = resolveTools(undefined)
      const deadline = Date.now() + PREVIEW_TIMEOUT_MS
      chromium = await job.launchChromium({
        chromiumPath: tools.chromiumPath,
        profileDir: scratch.profileDir,
        env,
        width: input.width,
        height: input.height,
        timeoutMs: 30_000,
      })
      const output: LayoutPreviewOutput[] = []
      const context = { input, chromium, scratch, deadline, job, env }
      for (const entry of PALETTES) {
        checkCreation()
        if (Date.now() >= deadline) {
          throw new BookError('BOOK_RENDER_FAILED', '排版预览生成超时，请稍后重试。')
        }
        const page = await openSandboxPage(chromium, {
          html: previewHtml(input, entry),
          width: input.width,
          height: input.height,
          deadline,
        })
        const framesDir = join(scratch.workDir, `preview-${entry.option}`)
        await mkdir(framesDir, { recursive: true })
        const frame = input.previewFrames?.[entry.option] ?? input.previewFrame
        const index = input.scenes.findIndex((scene) => scene.from <= frame && frame < scene.to)
        await installPages(chromium, page.sessionId, input.pages, deadline, input.pages?.slots[index])
        await captureBookFrames({ ...context, sessionId: page.sessionId, framesDir, preview: frame })
        checkBlocked(chromium)
        const bytes = await readFile(join(framesDir, 'frame-00000.jpg'))
        output.push({ option: entry.option, bytes })
        await chromium.client
          .send('Target.closeTarget', { targetId: page.targetId }, undefined, 5_000)
          .catch(() => undefined)
      }
      return output
    } catch (error) {
      return renderFailure(error)
    } finally {
      if (chromium !== undefined) await chromium.close().catch(() => undefined)
      if (scratch !== undefined) await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  }

  renderFreeFragment(input: FreeSandboxInput, options?: FreeSandboxOptions): Promise<FreeSandboxOutput> {
    return renderFreeSandbox(input, options)
  }

  async renderFilm(input: FilmRenderInput): Promise<FilmRenderOutput> {
    let scratch: SandboxScratch | undefined
    let chromium: SandboxChromium | undefined
    try {
      scratch = await createSandboxScratch()
      const job = createSandboxJob(scratch)
      const env = sandboxEnv(scratch)
      const tools = resolveTools(undefined)
      const deadline = Date.now() + FILM_TIMEOUT_MS
      chromium = await job.launchChromium({
        chromiumPath: tools.chromiumPath,
        profileDir: scratch.profileDir,
        env,
        width: input.width,
        height: input.height,
        timeoutMs: Math.min(30_000, Math.max(1_000, deadline - Date.now())),
      })
      checkCreation()
      const browser = chromium
      const abort = () => {
        void browser.close().catch(() => undefined)
      }
      const signal = creationSignal()
      signal?.addEventListener('abort', abort, { once: true })
      try {
        await captureFilmFrames(chromium, input, scratch, deadline, job)
      } finally {
        signal?.removeEventListener('abort', abort)
      }
      checkCreation()
      await chromium.close()
      chromium = undefined
      const encoded = await encodeFilm({ input, scratch, job, env, tools, deadline })
      checkCreation()
      const verified = await verifyFilm(input, job, tools, env, {
        ...encoded,
        deadline,
      })
      return {
        bytes: verified.bytes,
        duration: verified.duration,
        frames: input.frames,
        width: input.width,
        height: input.height,
        fps: input.fps,
      }
    } catch (error) {
      return renderFailure(error)
    } finally {
      if (chromium !== undefined) await chromium.close().catch(() => undefined)
      if (scratch !== undefined) await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  }
}
