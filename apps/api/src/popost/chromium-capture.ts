import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { evaluatePage, type SandboxChromium } from '../render/chromium.js'
import { remainingMs } from '../render/engine-support.ts'
import { renderFail } from '../render/errors.ts'
import { POPOST_RENDER_FUNCTION } from './scene-html.ts'

type RecordValue = Record<string, unknown>

function isObject(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function cdp(
  chromium: SandboxChromium,
  sessionId: string,
  method: string,
  params: Record<string, unknown>,
  deadline: number,
): Promise<RecordValue> {
  try {
    const reply = await chromium.client.send(
      method,
      params,
      sessionId,
      Math.min(remainingMs(deadline), 30_000),
    )
    return isObject(reply) ? reply : {}
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('超时') || Date.now() >= deadline) {
      renderFail('RENDER_TIMEOUT', '渲染超过时限')
    }
    return renderFail('RENDER_FAILED', `Chromium 命令失败：${method}`, message)
  }
}

export async function setTransparentBackground(
  chromium: SandboxChromium,
  sessionId: string,
  deadline: number,
): Promise<void> {
  await cdp(
    chromium,
    sessionId,
    'Emulation.setDefaultBackgroundColorOverride',
    { color: { r: 0, g: 0, b: 0, a: 0 } },
    deadline,
  )
}

async function capturePng(chromium: SandboxChromium, sessionId: string, deadline: number): Promise<Buffer> {
  const shot = await cdp(
    chromium,
    sessionId,
    'Page.captureScreenshot',
    { format: 'png', fromSurface: true, captureBeyondViewport: false },
    deadline,
  )
  if (typeof shot.data !== 'string') return renderFail('RENDER_FAILED', '场景截图为空')
  return Buffer.from(shot.data, 'base64')
}

export async function captureSinglePng(
  chromium: SandboxChromium,
  sessionId: string,
  filePath: string,
  deadline: number,
): Promise<void> {
  await evaluatePage(chromium, sessionId, `${POPOST_RENDER_FUNCTION}(0)`, deadline)
  const bytes = await capturePng(chromium, sessionId, deadline)
  await writeFile(filePath, bytes)
}

export async function captureOverlayFrames(
  chromium: SandboxChromium,
  sessionId: string,
  options: { framesDir: string; count: number; deadline: number },
): Promise<void> {
  for (let frame = 0; frame < options.count; frame += 1) {
    await evaluatePage(chromium, sessionId, `${POPOST_RENDER_FUNCTION}(${frame})`, options.deadline)
    const bytes = await capturePng(chromium, sessionId, options.deadline)
    const file = join(options.framesDir, `frame-${String(frame).padStart(5, '0')}.png`)
    await writeFile(file, bytes)
  }
}
