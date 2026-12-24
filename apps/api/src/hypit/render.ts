import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchChromium, type ChromiumSession } from './chromium.ts'
import { CdpClient } from './cdp.ts'
import { fail } from './errors.ts'
import { inspectMedia, round3, verifyMediaTools, type MediaDeps, type MediaStreamInfo } from './media-core.ts'
import { runProcess } from './process.ts'
import { buildRenderDocument } from './render-html.ts'
import { withStagedOutput } from './staging.ts'
import type { RenderProgram } from './svml-model.ts'

const DEFAULT_RENDER_TIMEOUT_MS = 120_000
const CJK_FONT = /Noto|CJK|PingFang|Hiragino|YaHei|Heiti|Songti|WenQuanYi|Droid Sans Fallback/u

export type RenderDeps = {
  chromiumPath: string
  ffmpegPath: string
  ffprobePath: string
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

type CdpReply = Record<string, unknown>

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) fail('RENDER_TIMEOUT', '渲染超过时限')
  return Math.min(remaining, 30_000)
}

async function cdpSend(
  client: CdpClient,
  sessionId: string | undefined,
  method: string,
  params: Record<string, unknown>,
  deadline: number,
): Promise<CdpReply> {
  try {
    const reply = await client.send(method, params, sessionId, remainingMs(deadline))
    return typeof reply === 'object' && reply !== null ? (reply as CdpReply) : {}
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('超时') || Date.now() >= deadline) fail('RENDER_TIMEOUT', '渲染超过时限')
    fail('RENDER_FAILED', `渲染命令失败：${method}`, message)
  }
}

async function evaluate(
  client: CdpClient,
  sessionId: string,
  expression: string,
  deadline: number,
): Promise<unknown> {
  const reply = await cdpSend(
    client,
    sessionId,
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    deadline,
  )
  if (reply.exceptionDetails !== undefined) fail('RENDER_FAILED', '渲染页面脚本执行失败')
  const result = reply.result as CdpReply | undefined
  return result?.value
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function openTarget(
  client: CdpClient,
  program: RenderProgram,
  deadline: number,
): Promise<{ sessionId: string; targetId: string }> {
  const html = buildRenderDocument(program)
  const url = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
  const target = await cdpSend(
    client,
    undefined,
    'Target.createTarget',
    { url, width: program.canvas.width, height: program.canvas.height },
    deadline,
  )
  const targetId = target.targetId
  if (typeof targetId !== 'string') fail('RENDER_FAILED', '无法创建渲染目标页')
  const attached = await cdpSend(
    client,
    undefined,
    'Target.attachToTarget',
    { targetId, flatten: true },
    deadline,
  )
  const sessionId = attached.sessionId
  if (typeof sessionId !== 'string') fail('RENDER_FAILED', '无法连接渲染目标页')
  for (const domain of ['Page.enable', 'Runtime.enable', 'DOM.enable', 'CSS.enable']) {
    await cdpSend(client, sessionId, domain, {}, deadline)
  }
  await cdpSend(
    client,
    sessionId,
    'Emulation.setDeviceMetricsOverride',
    {
      width: program.canvas.width,
      height: program.canvas.height,
      deviceScaleFactor: 1,
      mobile: false,
    },
    deadline,
  )
  for (;;) {
    const state = await evaluate(client, sessionId, 'document.readyState', deadline)
    if (state === 'complete') break
    if (Date.now() >= deadline) fail('RENDER_TIMEOUT', '渲染页面加载超时')
    await delay(25)
  }
  await evaluate(
    client,
    sessionId,
    '(async () => { await document.fonts.ready; await window.__hypitRender(0); return true; })()',
    deadline,
  )
  return { sessionId, targetId }
}

type FontInfo = { chineseFontFamily: string; chineseFonts: string[] }

function requireNodeId(value: unknown, message: string): number {
  if (typeof value !== 'number') fail('RENDER_FAILED', message)
  return value
}

async function captionNodeId(client: CdpClient, sessionId: string, deadline: number): Promise<number> {
  const document = await cdpSend(client, sessionId, 'DOM.getDocument', { depth: -1 }, deadline)
  const root = document.root as CdpReply | undefined
  const rootId = requireNodeId(root?.nodeId, '无法读取渲染页面 DOM')
  const queried = await cdpSend(
    client,
    sessionId,
    'DOM.querySelector',
    { nodeId: rootId, selector: '#hypit-caption' },
    deadline,
  )
  const nodeId = requireNodeId(queried.nodeId, '无法定位中文渲染节点')
  if (nodeId === 0) fail('RENDER_FAILED', '无法定位中文渲染节点')
  return nodeId
}

function collectFontFamilies(rawFonts: unknown): string[] {
  if (!Array.isArray(rawFonts)) return []
  const families: string[] = []
  for (const font of rawFonts as CdpReply[]) {
    const family = font.familyName
    const glyphCount = font.glyphCount
    if (typeof family !== 'string' || typeof glyphCount !== 'number') continue
    if (glyphCount <= 0 || families.includes(family)) continue
    families.push(family)
  }
  return families
}

async function readCaptionFonts(client: CdpClient, sessionId: string, deadline: number): Promise<FontInfo> {
  const nodeId = await captionNodeId(client, sessionId, deadline)
  const platform = await cdpSend(client, sessionId, 'CSS.getPlatformFontsForNode', { nodeId }, deadline)
  const families = collectFontFamilies(platform.fonts)
  if (families.length === 0) fail('RENDER_FAILED', 'Chromium 未报告实际使用字体')
  const chinese = families.find((family) => CJK_FONT.test(family)) ?? families[0]
  if (chinese === undefined) fail('RENDER_FAILED', '未读取到字体')
  return { chineseFontFamily: chinese, chineseFonts: families }
}

async function captureFrames(
  client: CdpClient,
  sessionId: string,
  framesDir: string,
  frameCount: number,
  deadline: number,
): Promise<void> {
  for (let frame = 0; frame < frameCount; frame += 1) {
    await evaluate(client, sessionId, `window.__hypitRender(${frame})`, deadline)
    const shot = await cdpSend(
      client,
      sessionId,
      'Page.captureScreenshot',
      { format: 'jpeg', quality: 92, fromSurface: true, captureBeyondViewport: false },
      deadline,
    )
    const data = shot.data
    if (typeof data !== 'string') fail('RENDER_FAILED', `第 ${frame} 帧截图为空`)
    await writeFile(
      join(framesDir, `frame-${String(frame).padStart(5, '0')}.jpg`),
      Buffer.from(data, 'base64'),
    )
  }
}

async function encodeFrames(
  program: RenderProgram,
  framesDir: string,
  stagePath: string,
  deps: RenderDeps,
  deadline: number,
): Promise<void> {
  const fps = program.clock.frameRate
  await runProcess({
    command: deps.ffmpegPath,
    args: [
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
    ],
    timeoutMs: remainingMs(deadline),
    label: 'ffmpeg 渲染编码',
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
}

async function captureProgramFrames(
  program: RenderProgram,
  stageDir: string,
  deps: RenderDeps,
  deadline: number,
): Promise<FontInfo> {
  const framesDir = join(stageDir, 'frames')
  const profileDir = join(stageDir, 'profile')
  await mkdir(framesDir, { recursive: true })
  await mkdir(profileDir, { recursive: true })
  let session: ChromiumSession | undefined
  try {
    session = await launchChromium({
      chromiumPath: deps.chromiumPath,
      profileDir,
      width: program.canvas.width,
      height: program.canvas.height,
      timeoutMs: remainingMs(deadline),
    })
    const { sessionId } = await openTarget(session.client, program, deadline)
    const fonts = await readCaptionFonts(session.client, sessionId, deadline)
    await captureFrames(session.client, sessionId, framesDir, program.timeline.frameCount, deadline)
    return fonts
  } finally {
    if (session !== undefined) await session.close()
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

async function renderProgramUnsafe(
  program: RenderProgram,
  outputPath: string,
  deps: RenderDeps,
): Promise<RenderOutputInfo> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_RENDER_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  const mediaDeps: MediaDeps = {
    ffmpegPath: deps.ffmpegPath,
    ffprobePath: deps.ffprobePath,
    timeoutMs: remainingMs(deadline),
  }
  await verifyMediaTools(mediaDeps, 'RENDER_TIMEOUT')
  return withStagedOutput(outputPath, 'final.mp4', async (stagePath, stageDir) => {
    const fontInfo = await captureProgramFrames(program, stageDir, deps, deadline)
    await encodeFrames(program, join(stageDir, 'frames'), stagePath, deps, deadline)
    const probeDeps = { ...mediaDeps, timeoutMs: remainingMs(deadline) }
    const probed = await inspectMedia(stagePath, probeDeps)
    assertRenderSpec(program, probed)
    return readOutputInfo(program, outputPath, stagePath, probed, fontInfo)
  })
}

export async function renderProgramToMp4(
  program: RenderProgram,
  outputPath: string,
  deps: RenderDeps,
): Promise<RenderOutputInfo> {
  return renderProgramUnsafe(program, outputPath, deps)
}
