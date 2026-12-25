import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import {
  createMinimalJpeg,
  createMinimalPng,
  createMinimalWebp,
} from '../../../api/test/support/frame-studio-ffmpeg.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { studioPagePath, type FrameStudioWebServices } from './frame-studio-web-services.mts'

export type StudioFixtures = {
  readonly dir: string
  readonly guidePng: string
  readonly secondPng: string
  readonly pastedWebp: string
  readonly webpBase64: string
  readonly emptyPng: string
  readonly fakePng: string
  readonly mislabeledPng: string
  readonly oversizedPng: string
  readonly manyPixelsPng: string
  readonly wrongVideo: string
  cleanup: () => Promise<void>
}

export type StudioShared = {
  readonly projectId: string
  readonly assetId: string
  readonly versionV1: string
  readonly versionV2: string
  readonly jobRed: string
  readonly jobGreen: string
  readonly jobDelayedV1: string
  readonly jobV2: string
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function createStudioFixtures(): Promise<StudioFixtures> {
  const dir = await mkdtemp(join(tmpdir(), 'frame-studio-web-'))
  const guidePng = join(dir, 'guide.png')
  const secondPng = join(dir, 'second.png')
  const pastedWebp = join(dir, 'pasted.webp')
  const emptyPng = join(dir, 'empty.png')
  const fakePng = join(dir, 'fake.png')
  const mislabeledPng = join(dir, 'mislabeled.png')
  const oversizedPng = join(dir, 'oversized.png')
  const manyPixelsPng = join(dir, 'many-pixels.png')
  const wrongVideo = join(dir, 'wrong.mp4')
  const webpBytes = await createMinimalWebp(640, 360)
  await writeFile(guidePng, await createMinimalPng(1920, 1080))
  await writeFile(secondPng, await createMinimalPng(640, 360))
  await writeFile(pastedWebp, webpBytes)
  await writeFile(emptyPng, Buffer.alloc(0))
  await writeFile(fakePng, Buffer.from('not-a-real-image'))
  await writeFile(mislabeledPng, await createMinimalJpeg(64, 36))
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  await writeFile(oversizedPng, Buffer.concat([pngMagic, Buffer.alloc(5_000_000 - pngMagic.length + 1)]))
  await writeFile(manyPixelsPng, await createMinimalPng(6001, 4000))
  await writeFile(wrongVideo, Buffer.from('wrong-video-bytes'))
  return {
    dir,
    guidePng,
    secondPng,
    pastedWebp,
    webpBase64: webpBytes.toString('base64'),
    emptyPng,
    fakePng,
    mislabeledPng,
    oversizedPng,
    manyPixelsPng,
    wrongVideo,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true })
    },
  }
}

export async function openStudio(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
): Promise<void> {
  await loginBrowserAccount(page, services.webBase, services.account.email)
  await page.goto(`${services.webBase}${studioPagePath(services.workspaceId, projectId)}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
}

export function assetsPathOf(services: FrameStudioWebServices, projectId: string): string {
  return `${services.jobApiPath(projectId).replace(/\/frame-jobs$/u, '')}/assets`
}

export function trackBrowserTraffic(page: Page): {
  readonly requests: string[]
  readonly responseTexts: string[]
} {
  const requests: string[] = []
  const responseTexts: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  page.on('response', (response) => {
    const contentType = response.headers()['content-type'] ?? ''
    if (contentType.includes('application/json')) {
      response
        .text()
        .then((text) => responseTexts.push(text))
        .catch(() => undefined)
    }
  })
  return { requests, responseTexts }
}

export async function assertNoBrowserGrantLeak(
  page: Page,
  requests: readonly string[],
  responses: readonly string[],
): Promise<void> {
  for (const url of requests) {
    assert.ok(!url.includes('/v1/cos/grants/'), `浏览器不得直接请求 COS 授权链接: ${url}`)
    assert.ok(!url.includes('/v1/storage/uploads/'), `浏览器不得直接请求中台上传接口: ${url}`)
    assert.ok(!url.includes('partNumber='), `浏览器不得接触带签名的分片参数: ${url}`)
  }
  for (const body of responses) {
    assert.ok(!body.includes('uploadGrant'), '响应不得向前端泄露 uploadGrant')
    assert.ok(!body.includes('/v1/cos/grants/'), '响应不得向前端泄露 COS 授权地址')
    assert.ok(!body.includes('sig='), '响应不得向前端泄露签名')
  }
  const content = await page.content()
  assert.ok(!content.includes('uploadGrant'))
  assert.ok(!content.includes('sig='))
}

export async function imagePixel(locator: Locator): Promise<[number, number, number]> {
  await expect
    .poll(async () =>
      locator.evaluate((element) => {
        const image = element as HTMLImageElement
        return image.complete && image.naturalWidth > 0 && image.naturalHeight > 0
      }),
    )
    .toBe(true)
  return locator.evaluate((element) => {
    const image = element as HTMLImageElement
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no 2d context')
    context.drawImage(image, 0, 0)
    const data = context.getImageData(
      Math.floor(image.naturalWidth / 2),
      Math.floor(image.naturalHeight / 2),
      1,
      1,
    ).data
    return [data[0]!, data[1]!, data[2]!] as [number, number, number]
  })
}

export function assertRed(pixel: readonly number[]): void {
  assert.ok(pixel[0]! > 200 && pixel[1]! < 80 && pixel[2]! < 80, `应为中心红色像素: ${pixel.join(',')}`)
}

export function assertGreen(pixel: readonly number[]): void {
  assert.ok(pixel[0]! < 80 && pixel[1]! > 180 && pixel[2]! < 80, `应为中心绿色像素: ${pixel.join(',')}`)
}

export function assertBlue(pixel: readonly number[]): void {
  assert.ok(pixel[0]! < 80 && pixel[1]! < 80 && pixel[2]! > 200, `应为中心蓝色像素: ${pixel.join(',')}`)
}

export function assertRoleColor(pixel: readonly number[], role: 'red' | 'green' | 'blue'): void {
  if (role === 'red') assertRed(pixel)
  else if (role === 'green') assertGreen(pixel)
  else assertBlue(pixel)
}

export function usagesOf(summary: Record<string, unknown>): Record<string, number> {
  const accounts = Array.isArray(summary.accounts) ? (summary.accounts as Record<string, unknown>[]) : []
  const result: Record<string, number> = {}
  for (const account of accounts) {
    if (typeof account.unit === 'string' && typeof account.settledAmount === 'number') {
      result[account.unit] = account.settledAmount
    }
  }
  return result
}

export { sha256 }
