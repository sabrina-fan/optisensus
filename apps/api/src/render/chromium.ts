import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderFail } from './errors.ts'
import type { SandboxChromium } from './sandbox-types.ts'

export { launchSandboxChromium, sandboxChromiumArgs } from './chromium-launch.ts'
export type { SandboxChromium } from './sandbox-types.ts'

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) renderFail('RENDER_TIMEOUT', '渲染超过时限')
  return Math.min(remaining, 30_000)
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function cdpCall(
  chromium: SandboxChromium,
  sessionId: string | undefined,
  method: string,
  params: Record<string, unknown>,
  deadline: number,
): Promise<Record<string, unknown>> {
  try {
    const reply = await chromium.client.send(method, params, sessionId, remainingMs(deadline))
    return isObject(reply) ? reply : {}
  } catch (error) {
    const failure = chromium.failure()
    if (failure?.code === 'RENDER_TIMEOUT') renderFail('RENDER_TIMEOUT', '渲染超过时限')
    const message = error instanceof Error ? error.message : ''
    if (message.includes('超时') || Date.now() >= deadline) {
      renderFail('RENDER_TIMEOUT', '渲染超过时限')
    }
    return renderFail('RENDER_FAILED', `Chromium 命令失败：${method}`, message)
  }
}

export async function evaluatePage(
  chromium: SandboxChromium,
  sessionId: string,
  expression: string,
  deadline: number,
): Promise<unknown> {
  const reply = await cdpCall(
    chromium,
    sessionId,
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    deadline,
  )
  if (reply.exceptionDetails !== undefined) {
    renderFail('RENDER_FAILED', '渲染页面脚本执行失败', expression.slice(0, 80))
  }
  const result = isObject(reply.result) ? reply.result : {}
  return result.value
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForPageReady(
  chromium: SandboxChromium,
  sessionId: string,
  deadline: number,
): Promise<void> {
  for (;;) {
    const state = await evaluatePage(chromium, sessionId, 'document.readyState', deadline)
    if (state === 'complete') break
    if (Date.now() >= deadline) renderFail('RENDER_TIMEOUT', '渲染页面加载超时')
    await delay(20)
  }
  await evaluatePage(
    chromium,
    sessionId,
    '(async () => { await document.fonts.ready; return true; })()',
    deadline,
  )
}

export type OpenedPage = {
  sessionId: string
  targetId: string
}

async function enablePageDomains(
  chromium: SandboxChromium,
  sessionId: string,
  deadline: number,
): Promise<void> {
  for (const method of ['Page.enable', 'Runtime.enable', 'DOM.enable', 'CSS.enable', 'Network.enable']) {
    await cdpCall(chromium, sessionId, method, {}, deadline)
  }
  await cdpCall(chromium, sessionId, 'Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] }, deadline)
  await cdpCall(chromium, sessionId, 'Fetch.enable', { patterns: [{ urlPattern: '*' }] }, deadline)
}

export async function openSandboxPage(
  chromium: SandboxChromium,
  options: { html: string; width: number; height: number; deadline: number },
): Promise<OpenedPage> {
  const target = await cdpCall(
    chromium,
    undefined,
    'Target.createTarget',
    { url: 'about:blank', width: options.width, height: options.height },
    options.deadline,
  )
  const targetId = target.targetId
  if (typeof targetId !== 'string') renderFail('RENDER_FAILED', '无法创建渲染目标页')
  const attached = await cdpCall(
    chromium,
    undefined,
    'Target.attachToTarget',
    { targetId, flatten: true },
    options.deadline,
  )
  const sessionId = attached.sessionId
  if (typeof sessionId !== 'string') renderFail('RENDER_FAILED', '无法连接渲染目标页')
  await enablePageDomains(chromium, sessionId, options.deadline)
  await cdpCall(
    chromium,
    sessionId,
    'Emulation.setDeviceMetricsOverride',
    { width: options.width, height: options.height, deviceScaleFactor: 1, mobile: false },
    options.deadline,
  )
  const url = `data:text/html;charset=utf-8,${encodeURIComponent(options.html)}`
  await cdpCall(chromium, sessionId, 'Page.navigate', { url }, options.deadline)
  await waitForPageReady(chromium, sessionId, options.deadline)
  return { sessionId, targetId }
}

function collectFontFamilies(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const families: string[] = []
  for (const item of raw) {
    if (!isObject(item)) continue
    const family = item.familyName
    const glyphs = item.glyphCount
    if (typeof family !== 'string' || typeof glyphs !== 'number' || glyphs <= 0) continue
    if (!families.includes(family)) families.push(family)
  }
  return families
}

export async function readRenderedFonts(
  chromium: SandboxChromium,
  sessionId: string,
  selector: string,
  deadline: number,
): Promise<string[]> {
  const document = await cdpCall(chromium, sessionId, 'DOM.getDocument', { depth: -1 }, deadline)
  const root = isObject(document.root) ? document.root : {}
  const nodeId = root.nodeId
  if (typeof nodeId !== 'number') renderFail('RENDER_FAILED', '无法读取渲染页面 DOM')
  const queried = await cdpCall(chromium, sessionId, 'DOM.querySelector', { nodeId, selector }, deadline)
  const targetId = queried.nodeId
  if (typeof targetId !== 'number' || targetId === 0) {
    renderFail('RENDER_FONT_UNSUPPORTED', '无法定位字体校验节点', selector)
  }
  const platform = await cdpCall(
    chromium,
    sessionId,
    'CSS.getPlatformFontsForNode',
    { nodeId: targetId },
    deadline,
  )
  const families = collectFontFamilies(platform.fonts)
  if (families.length === 0) renderFail('RENDER_FONT_UNSUPPORTED', 'Chromium 未报告实际使用字体', selector)
  return families
}

export async function captureSandboxFrames(
  chromium: SandboxChromium,
  sessionId: string,
  options: { framesDir: string; count: number; renderFunction: string; deadline: number },
): Promise<void> {
  for (let frame = 0; frame < options.count; frame += 1) {
    await evaluatePage(chromium, sessionId, `${options.renderFunction}(${frame})`, options.deadline)
    const shot = await cdpCall(
      chromium,
      sessionId,
      'Page.captureScreenshot',
      { format: 'jpeg', quality: 92, fromSurface: true, captureBeyondViewport: false },
      options.deadline,
    )
    if (typeof shot.data !== 'string') renderFail('RENDER_FAILED', `第 ${frame} 帧截图为空`)
    const file = join(options.framesDir, `frame-${String(frame).padStart(5, '0')}.jpg`)
    await writeFile(file, Buffer.from(shot.data, 'base64'))
  }
}
