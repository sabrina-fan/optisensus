import { join } from 'node:path'
import {
  CARD_FONT_SELECTOR,
  CARD_RENDER_FUNCTION,
  buildCardHtml,
  verifyRenderedFonts,
  type FontCheckResult,
} from './card-template.ts'
import { captureSandboxFrames, openSandboxPage, readRenderedFonts, type SandboxChromium } from './chromium.ts'
import { renderFail } from './errors.ts'
import type { MediaToolDeps } from './media.ts'
import { runSandboxCommand } from './process.ts'
import type { RenderRecipe } from './recipe.ts'
import type { SandboxJob } from './sandbox-types.ts'
import type { SandboxScratch } from './scratch.ts'

type CardTools = MediaToolDeps & { chromiumPath: string }

export type CardRenderInput = {
  recipe: RenderRecipe
  title: string
  fontFamily: string
  inputDataUrl: string
  scratch: SandboxScratch
  stagePath: string
  env: NodeJS.ProcessEnv
  tools: CardTools
  deadline: number
  job: SandboxJob
}

export type CardRenderOutput = {
  font: FontCheckResult
  chromiumVersion: string
  networkBlocked: string[]
  stagePath: string
}

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) renderFail('RENDER_TIMEOUT', '渲染超过时限')
  return remaining
}

function cardEncodeArgs(recipe: RenderRecipe, framesDir: string, stagePath: string): string[] {
  const fps = recipe.output.fps
  const duration = (recipe.output.frames / fps).toFixed(6)
  return [
    '-y',
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-framerate',
    String(fps),
    '-i',
    join(framesDir, 'frame-%05d.jpg'),
    '-f',
    'lavfi',
    '-i',
    'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-t',
    duration,
    '-vf',
    'scale=in_range=full:out_range=limited,format=yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(fps),
    '-threads',
    '1',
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

type CaptureResult = {
  font: FontCheckResult
  chromiumVersion: string
  networkBlocked: string[]
}

async function captureCardPage(input: CardRenderInput, html: string): Promise<CaptureResult> {
  let chromium: SandboxChromium | undefined
  try {
    chromium = await input.job.launchChromium({
      chromiumPath: input.tools.chromiumPath,
      profileDir: input.scratch.profileDir,
      env: input.env,
      width: input.recipe.output.width,
      height: input.recipe.output.height,
      timeoutMs: Math.min(remainingMs(input.deadline), 30_000),
    })
    const page = await openSandboxPage(chromium, {
      html,
      width: input.recipe.output.width,
      height: input.recipe.output.height,
      deadline: input.deadline,
    })
    const rendered = await readRenderedFonts(chromium, page.sessionId, CARD_FONT_SELECTOR, input.deadline)
    const font = verifyRenderedFonts(input.fontFamily, rendered)
    await captureSandboxFrames(chromium, page.sessionId, {
      framesDir: input.scratch.framesDir,
      count: input.recipe.output.frames,
      renderFunction: CARD_RENDER_FUNCTION,
      deadline: input.deadline,
    })
    return {
      font,
      chromiumVersion: chromium.version.product,
      networkBlocked: chromium.blockedRequests.map((request) => request.url),
    }
  } finally {
    if (chromium !== undefined) await chromium.close()
  }
}

export async function renderCard(input: CardRenderInput): Promise<CardRenderOutput> {
  const html = buildCardHtml({
    width: input.recipe.output.width,
    height: input.recipe.output.height,
    frames: input.recipe.output.frames,
    fontFamily: input.fontFamily,
    title: input.title,
    layout: input.recipe.layout,
    dataUrl: input.inputDataUrl,
  })
  const captured = await captureCardPage(input, html)
  if (captured.networkBlocked.length > 0) {
    renderFail('RENDER_NETWORK_FORBIDDEN', '渲染页面尝试访问外部网络，已拒绝', captured.networkBlocked[0])
  }
  const stagePath = input.stagePath
  await runSandboxCommand({
    command: input.tools.ffmpegPath,
    toolRole: 'ffmpeg',
    args: cardEncodeArgs(input.recipe, input.scratch.framesDir, stagePath),
    env: input.env,
    timeoutMs: remainingMs(input.deadline),
    label: 'ffmpeg 静态配方编码',
    job: input.job,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
  return {
    font: captured.font,
    chromiumVersion: captured.chromiumVersion,
    networkBlocked: captured.networkBlocked,
    stagePath,
  }
}
