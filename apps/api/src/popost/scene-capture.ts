import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyRenderedFonts, type FontCheckResult } from '../render/card-template.js'
import {
  captureSandboxFrames,
  launchSandboxChromium,
  openSandboxPage,
  readRenderedFonts,
  type SandboxChromium,
} from '../render/chromium.js'
import { remainingMs } from '../render/engine-support.ts'
import { renderFail } from '../render/errors.ts'
import { captureOverlayFrames, captureSinglePng, setTransparentBackground } from './chromium-capture.ts'
import { composeGraphicPage } from './graphic-page.ts'
import type { MediaContext } from './media-run.ts'
import { buildSceneHtml, POPOST_FONT_SELECTOR, POPOST_RENDER_FUNCTION } from './scene-html.ts'
import type { PopostSpec } from './types.ts'
import type { VisualPlan } from './visual-plan.ts'
import type { VoicePlan } from './voice-plan.ts'

export type SceneCaptureInput = {
  spec: PopostSpec
  voices: readonly VoicePlan[]
  visuals: readonly (VisualPlan | null)[]
  projectRoot: string
  workDir: string
  profileDir: string
  chromiumPath: string
  env: NodeJS.ProcessEnv
  ctx: MediaContext
}

export type SceneCapture = {
  index: number
  htmlRelative: string
  overlay: boolean
  font: FontCheckResult
  framesDir: string | null
  overlayDir: string | null
  pagePath: string | null
}

export type SceneCaptureResult = {
  scenes: SceneCapture[]
  chromiumVersion: string
}

async function closeTarget(chromium: SandboxChromium, targetId: string): Promise<void> {
  await chromium.client.send('Target.closeTarget', { targetId }, undefined, 5_000).catch(() => undefined)
}

async function captureVideoScene(input: {
  chromium: SandboxChromium
  sessionId: string
  scene: SceneCaptureInput['spec']['scenes'][number]
  index: number
  count: number
  overlay: boolean
  workDir: string
  deadline: number
}): Promise<{ framesDir: string | null; overlayDir: string | null }> {
  if (!input.overlay) {
    const framesDir = join(input.workDir, `frames-${input.index}`)
    await mkdir(framesDir, { recursive: true })
    await captureSandboxFrames(input.chromium, input.sessionId, {
      framesDir,
      count: input.count,
      renderFunction: POPOST_RENDER_FUNCTION,
      deadline: input.deadline,
    })
    return { framesDir, overlayDir: null }
  }
  const overlayDir = join(input.workDir, `overlays-${input.index}`)
  await mkdir(overlayDir, { recursive: true })
  await setTransparentBackground(input.chromium, input.sessionId, input.deadline)
  await captureOverlayFrames(input.chromium, input.sessionId, {
    framesDir: overlayDir,
    count: input.count,
    deadline: input.deadline,
  })
  return { framesDir: null, overlayDir }
}

async function captureGraphicScene(input: {
  chromium: SandboxChromium
  sessionId: string
  index: number
  spec: PopostSpec
  visual: VisualPlan | null
  workDir: string
  deadline: number
  ctx: MediaContext
}): Promise<string> {
  const pagePath = join(input.workDir, `p${input.index + 1}.png`)
  if (input.visual === null) {
    await captureSinglePng(input.chromium, input.sessionId, pagePath, input.deadline)
    return pagePath
  }
  const overlayPng = join(input.workDir, `overlay-${input.index}.png`)
  await setTransparentBackground(input.chromium, input.sessionId, input.deadline)
  await captureSinglePng(input.chromium, input.sessionId, overlayPng, input.deadline)
  await composeGraphicPage({
    spec: input.spec,
    visual: input.visual,
    overlayPng,
    outputPng: pagePath,
    ctx: input.ctx,
  })
  return pagePath
}

async function captureOne(input: {
  chromium: SandboxChromium
  sceneInput: SceneCaptureInput
  index: number
  htmlDir: string
}): Promise<SceneCapture> {
  const { spec, voices, visuals, workDir, ctx } = input.sceneInput
  const { chromium, index, htmlDir } = input
  const visual = visuals[index] ?? null
  const overlay = visual !== null
  const video = spec.format === 'video'
  const count = video ? (voices[index]?.frames ?? renderFail('RENDER_FAILED', '缺少镜头帧数')) : 1
  const scene = spec.scenes[index]!
  const htmlRelative = `${video ? 'scenes' : 'pages'}/p${index + 1}.html`
  const html = buildSceneHtml({ spec, scene, index, count, overlay, total: spec.scenes.length })
  await writeFile(join(htmlDir, `p${index + 1}.html`), html, 'utf8')
  const opened = await openSandboxPage(chromium, {
    html,
    width: spec.width,
    height: spec.height,
    deadline: ctx.deadline,
  })
  try {
    const rendered = await readRenderedFonts(chromium, opened.sessionId, POPOST_FONT_SELECTOR, ctx.deadline)
    const font = verifyRenderedFonts(spec.fontFamily, rendered)
    if (video) {
      const dirs = await captureVideoScene({
        chromium,
        sessionId: opened.sessionId,
        scene,
        index,
        count,
        overlay,
        workDir,
        deadline: ctx.deadline,
      })
      return { index, htmlRelative, overlay, font, ...dirs, pagePath: null }
    }
    const pagePath = await captureGraphicScene({
      chromium,
      sessionId: opened.sessionId,
      index,
      spec,
      visual,
      workDir,
      deadline: ctx.deadline,
      ctx,
    })
    return { index, htmlRelative, overlay, font, framesDir: null, overlayDir: null, pagePath }
  } finally {
    await closeTarget(chromium, opened.targetId)
  }
}

export async function captureScenes(input: SceneCaptureInput): Promise<SceneCaptureResult> {
  const folder = input.spec.format === 'video' ? 'scenes' : 'pages'
  const htmlDir = join(input.projectRoot, folder)
  await mkdir(htmlDir, { recursive: true })
  const chromium = await launchSandboxChromium({
    chromiumPath: input.chromiumPath,
    profileDir: input.profileDir,
    env: input.env,
    width: input.spec.width,
    height: input.spec.height,
    timeoutMs: remainingMs(input.ctx.deadline, 'Chromium 启动'),
  })
  try {
    const scenes: SceneCapture[] = []
    for (let index = 0; index < input.spec.scenes.length; index += 1) {
      scenes.push(await captureOne({ chromium, sceneInput: input, index, htmlDir }))
    }
    if (chromium.blockedRequests.length > 0) {
      renderFail('RENDER_NETWORK_FORBIDDEN', '渲染沙箱拦截了外部网络请求', chromium.blockedRequests[0]?.url)
    }
    return { scenes, chromiumVersion: chromium.version.product }
  } finally {
    await chromium.close().catch(() => undefined)
  }
}
