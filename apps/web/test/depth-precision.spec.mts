import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
const dir = resolve('../../.cache/depth-precision')
const origin = 'http://127.0.0.1:38124'
test.beforeAll(() => {
  mkdirSync(dir, { recursive: true })
  writeFileSync(resolve(dir, 'vite.config.mjs'), "export default {oxc:{jsx:{runtime:'automatic'}}}")
  writeFileSync(
    resolve(dir, 'index.html'),
    '<meta charset="utf-8"><div id="root"></div><script type="module" src="/main.tsx"></script>',
  )
  writeFileSync(
    resolve(dir, 'main.tsx'),
    `
 import {createRoot} from 'react-dom/client'
 import {DepthCalibration} from '../../apps/web/app/depth/DepthCalibration.tsx'
 const source={workspaceId:'ws',projectId:'p',assetId:'a1',versionId:'v1'}
 createRoot(document.getElementById('root')).render(<DepthCalibration source={source} trigger="canvas" disabled={false} onSubmit={()=>{throw Error('unexpected')}}/>)
 `,
  )
  execFileSync('../../node_modules/.bin/vite', ['build', dir], { timeout: 30000 })
})
const profile = {
  profileKey: 'kit',
  purpose: 'vision.depth',
  provider: 'volcengine-mediakit',
  displayName: '深度校准',
  modelId: 'test',
  configVersion: 1,
  available: true,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  parameters: {},
  rateLimit: null,
  capabilities: ['vision.depth'],
  unavailableReason: null,
}
async function open(page: Page, path: string, source: object) {
  const bytes = readFileSync(resolve(path, 'source.mp4'))
  const currentVersion = {
    fileName: 'original.mp4',
    versionId: 'v1',
    versionNumber: 1,
    contentType: 'video/mp4',
    byteSize: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') return route.fulfill({ path: resolve(dir, 'dist/index.html') })
    if (/^\/assets\/[\w.-]+$/u.test(url.pathname))
      return route.fulfill({ path: resolve(dir, 'dist' + url.pathname) })
    if (url.pathname.endsWith('/models/capabilities'))
      return route.fulfill({ json: { status: 'ok', profiles: [profile] } })
    if (url.pathname.endsWith('/assets'))
      return route.fulfill({
        json: {
          status: 'ok',
          assets: [{ id: 'a1', name: '合成片', category: 'video', status: 'active', currentVersion }],
        },
      })
    if (url.pathname.endsWith('/preview'))
      return route.fulfill({
        json: {
          status: 'pending',
          preview: { state: 'pending', assetId: 'a1', sourceVersionId: 'v1', source, lease: null },
        },
      })
    return route.abort()
  })
  await page.goto(origin)
  await page.getByLabel('深度档案').selectOption('kit')
  await page.locator('input[type=file]').setInputFiles(resolve(path, 'source.mp4'))
}
type Sample = { id: number; near: number; far: number }
async function clickTarget(page: Page, { id, near, far }: Sample) {
  const canvas = page.getByTestId('depth-picture')
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  if (!box) throw Error('没有原片')
  const { width, height, level, background } = await canvas.evaluate(
    (el, x) => {
      const c = el as HTMLCanvasElement
      return {
        width: c.width,
        height: c.height,
        level: c.getContext('2d')!.getImageData(x, 80, 1, 1).data[0]!,
        background: c.getContext('2d')!.getImageData(20, 125, 1, 1).data[0]!,
      }
    },
    id * 2 + 12,
  )
  expect(level).toBeGreaterThan(200)
  expect(Math.abs(level - near)).toBeLessThanOrEqual(6)
  expect(Math.abs(background - far)).toBeLessThanOrEqual(6)
  async function mark(label: string, x: number, y: number) {
    const left = Math.round(box!.x + (box!.width * (x + 0.5)) / width)
    const top = Math.round(box!.y + (box!.height * (y + 0.5)) / height)
    await page.mouse.click(left, top)
    await expect(page.getByRole('button', { name: label + ' ' + x + ', ' + y, exact: true })).toBeVisible()
  }
  await mark('近景', id * 2 + 12, 80)
  await mark('远景', 20, 125)
}

for (const name of [
  '25',
  '24-bf',
  '30-bf',
  '60-bf',
  '60-vfr-bf',
  '25-offset',
  '30-portrait',
  '24-bf-tail',
  '30-fragment',
  '30-fragment-many',
  '30-bf-fragment',
  '60-vfr-bf-fragment',
  '30-tick-fine-fragment',
  '30-bf-rotate',
  '30-tick',
  '30-tick-fine',
  '30-bf-offset',
  '60-vfr-bf-offset',
]) {
  test('MP-DEPTH 校准逐帧对照 ' + name, async ({ page }) => {
    const path = resolve(dir, name)
    mkdirSync(path, { recursive: true })
    rmSync(resolve(path, 'work.mp4'), { force: true })
    execFileSync(process.execPath, ['test/support/depth-precision.mts', path, name], {
      cwd: '../api',
      timeout: 35000,
    })
    const { source, expected, work, b, sample } = JSON.parse(
      readFileSync(resolve(path, 'frames.json'), 'utf8'),
    ) as {
      source: object
      expected: number[]
      work: number[]
      b: number
      sample: Sample
    }
    if (name.includes('bf')) expect(b).toBeGreaterThan(0)
    expect(work).toEqual(expected)
    await open(page, path, source)
    const canvas = page.getByTestId('depth-picture')
    await expect(canvas).toBeVisible({ timeout: 2500 })
    const frames: number[] = []
    const jumps = [work.length - 1, 2, 17, 12, 1, ...work.keys()]
    for (const i of jumps) {
      await page.getByLabel('工作帧号').fill(String(i))
      await expect(canvas).toHaveAttribute('data-frame', String(i))
      frames.push(
        await canvas.evaluate((el) => {
          const ctx = (el as HTMLCanvasElement).getContext('2d')!
          let id = 0
          for (let bit = 0; bit < 6; bit++)
            if (ctx.getImageData(10 + 20 * bit, 16, 1, 1).data[0]! > 128) id |= 1 << bit
          return id
        }),
      )
    }
    console.log(name, 'web', frames.slice(-work.length).join(','), 'ffmpeg', work.join(','))
    await clickTarget(page, sample)

    if (name === '60-vfr-bf' || name === '30-portrait' || name === '30-bf-rotate')
      await page.screenshot({ fullPage: true, path: resolve(dir, name + '.png') })
    expect(frames).toEqual(jumps.map((i) => work[i]))
  })
}
