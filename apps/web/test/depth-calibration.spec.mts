import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const dir = resolve('../../.cache/depth-ui')
const origin = 'http://127.0.0.1:38123'
const source = {
  assetVersionId: 'v1',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 0,
  durationPts: 30,
  timeBaseNumerator: 1,
  timeBaseDenominator: 30,
  endConfirmed: true,
}
const singleSource = { ...source, durationPts: 1, durationSeconds: '0.033' }
const profile = {
  profileKey: 'kit',
  purpose: 'vision.depth',
  provider: 'volcengine-mediakit',
  displayName: '逐帧深度',
  modelId: 'depth-synthetic',
  configVersion: 2,
  available: true,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  parameters: {},
  rateLimit: null,
  capabilities: ['vision.depth'],
  unavailableReason: null,
}
let bytes: Buffer
let oneFrame: Buffer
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
 import {DepthJobPanel} from '../../apps/web/app/depth/DepthJobPanel.tsx'
 const trigger=location.pathname==='/remake'?'remake':'canvas'
 const target=trigger==='canvas'?{trigger,canvasId:'board',expectedVersion:4,sources:['1','2'].map(n=>({nodeId:'node'+n,title:'合成视频 '+n,assetId:'a'+n,versionId:'v'+n}))}:{trigger,referenceId:'ref',assetId:'a1',versionId:'v1',sourceLabel:'合成参考片'}
 document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'
 createRoot(document.getElementById('root')).render(<DepthJobPanel testId="panel" heading="深度捕捉" hint="合成视频" workspaceId="ws" workbench="ic" projectId="p" canWrite target={target}/>)
 `,
  )
  execFileSync('../../node_modules/.bin/vite', ['build', dir], { timeout: 30000 })
  bytes = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      "testsrc2=size=1920x1080:rate=30:duration=1,drawbox=x=60:y=60:w=140:h=120:color=white:t=fill:enable='gte(n,15)'",
      '-threads',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { maxBuffer: 16000000, timeout: 20000 },
  )
  oneFrame = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1920x1080:rate=30:duration=1',
      '-frames:v',
      '1',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { maxBuffer: 4000000, timeout: 20000 },
  )
})

async function intercept(page: Page, mediaBytes = bytes) {
  const posts: unknown[] = []
  const blocked: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname
    if (url.origin !== origin) {
      blocked.push(url.origin)
      return route.abort()
    }
    if (path === '/canvas' || path === '/remake')
      return route.fulfill({ path: resolve(dir, 'dist/index.html') })
    if (/^\/assets\/[\w.-]+$/u.test(path)) return route.fulfill({ path: resolve(dir, 'dist' + path) })
    if (path.endsWith('/depth-jobs')) {
      if (request.method() === 'GET') return route.fulfill({ json: { status: 'ok', jobs: [] } })
      posts.push(request.postDataJSON())
      return route.fulfill({ status: 409, json: { code: 'TEST_STOP', message: '测试不派单' } })
    }
    if (path.endsWith('/models/capabilities'))
      return route.fulfill({
        json: {
          status: 'ok',
          profiles: [
            profile,
            { ...profile, available: false, profileKey: 'off' },
            { ...profile, profileKey: 'other', provider: 'other' },
          ],
        },
      })
    if (['/assets', '/preview', '/read-grants', '/clip'].some((s) => path.endsWith(s)))
      return media(route, path, mediaBytes)
    blocked.push(path)
    return route.abort()
  })
  return { posts, blocked }
}

test('单帧工作片只需同帧近远点对并提交 1 帧任务', async ({ page }) => {
  const { posts, blocked } = await intercept(page, oneFrame)
  await page.goto(origin + '/remake')
  await page.getByRole('button', { name: 'MediaKit 逐帧校准' }).click({ timeout: 4500 })
  await page.getByLabel('深度档案').selectOption('kit')
  await page.locator('input[type=file]').setInputFiles({
    name: '单帧.mp4',
    mimeType: 'video/mp4',
    buffer: oneFrame,
  })
  const canvas = page.getByTestId('depth-picture')
  await expect(canvas).toBeVisible()
  await expect(canvas).toHaveAttribute('data-frame', '0')
  await expect(page.getByTestId('panel')).toContainText('单帧工作片只需在 0 号帧选择')
  await mark(page)
  const submit = page.getByRole('button', { name: '提交逐帧深度任务' })
  await expect(submit).toBeEnabled()
  mkdirSync(resolve('../../.scratch/delivery/evidence/mp-depth'), { recursive: true })
  await page.getByTestId('panel').screenshot({
    path: resolve('../../.scratch/delivery/evidence/mp-depth/01-single-frame-calibration.png'),
  })
  await submit.click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0]).toMatchObject({
    trigger: 'remake',
    frameCount: 1,
    parameters: { videoDepth: { calibration: [{ frame: 0 }] } },
  })
  expect(blocked).toEqual([])
})

for (const trigger of ['canvas', 'remake'] as const)
  test('深度校准 ' + trigger, async ({ page }) => {
    const { posts, blocked } = await intercept(page)
    await page.goto(origin + '/' + trigger)
    await page.getByRole('button', { name: 'MediaKit 逐帧校准' }).click({ timeout: 4500 })
    const select = page.getByLabel('深度档案')
    await expect(select.locator('option')).toHaveCount(2)
    await select.selectOption('kit')
    await page.getByRole('button', { name: '载入原片' }).click()
    const canvas = page.getByTestId('depth-picture')
    await expect(canvas).toBeVisible()
    const submit = page.getByRole('button', { name: '提交逐帧深度任务' })
    await expect(submit).toBeDisabled()
    await page.getByLabel('工作帧号').fill('15')
    await expect(canvas).toHaveAttribute('data-frame', '15')
    await page.getByRole('button', { name: '添加切点' }).click()
    expect(await pixel(page)).toBeGreaterThan(240)
    const last = await mark(page)
    await expect(submit).toBeDisabled()
    await page.getByLabel('工作帧号').fill('0')
    await expect(canvas).toHaveAttribute('data-frame', '0')
    expect(await pixel(page)).toBeLessThan(80)
    const first = await mark(page)
    await expect(submit).toBeEnabled()
    await screenshots(page, trigger)
    await expect(canvas).toHaveAttribute('width', '1440')
    await expect(canvas).toHaveAttribute('height', '810')
    expect(posts).toHaveLength(0)
    await submit.click()
    await expect.poll(() => posts.length).toBe(1)
    expect(posts[0]).toMatchObject({
      trigger,
      assetId: 'a1',
      versionId: 'v1',
      profileKey: 'kit',
      expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
      parameters: {
        videoDepth: {
          cuts: [15],
          calibration: [
            { frame: 0, ...first },
            { frame: 15, ...last },
          ],
        },
      },
    })
    if (trigger === 'canvas') {
      await page.getByTestId('depth-source-select').selectOption('node2')
      await page.getByRole('button', { name: 'MediaKit 逐帧校准' }).click()
      await select.selectOption('kit')
      await page.getByRole('button', { name: '载入原片' }).click()
      await expect(page.getByRole('alert').first()).toContainText('读取授权已失效')
      await expect(canvas).toHaveCount(0)
    }
    expect(blocked).toEqual([])
  })

async function mark(page: Page) {
  const canvas = page.getByTestId('depth-picture')
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  if (!box) throw Error('缺少画面')
  expect(box.width).toBe(640)
  expect(box.height).toBe(360)
  async function sample(x: number, y: number) {
    const top = box!.y
    const left = box!.x
    const px = Math.round(left + x),
      py = Math.round(top + y)
    await page.mouse.click(px, py)
    // 1920 × 1080 → 1440 × 810，640 × 360 CSS 中每像素对应 2.25 工作像素。
    return [Math.floor((px - left) * 2.25), Math.floor((py - top) * 2.25)]
  }
  return { near: await sample(160, 90), far: await sample(480, 270) }
}
async function screenshots(page: Page, trigger: string) {
  for (const width of [390, 1100])
    for (const theme of ['dark', 'light']) {
      await page.setViewportSize({ width, height: 960 })
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page
        .getByTestId('panel')
        .screenshot({ path: resolve(dir, trigger + '-' + theme + '-' + width + '.png') })
    }
}

test('不可用来源和跨域授权不显示替代画面，普通复刻保留原参数', async ({ page }) => {
  const { posts, blocked } = await intercept(page)
  await page.goto(origin + '/remake')
  await page.getByTestId('depth-parameters').fill('{"custom":1}')
  await page.getByRole('button', { name: 'MediaKit 逐帧校准' }).click()
  await page.getByLabel('深度档案').selectOption('kit')
  await page.route('**/read-grants', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        grant: {
          versionId: 'v1',
          method: 'GET',
          purpose: 'preview',
          url: 'https://invalid.example/blocked',
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        },
      },
    }),
  )
  await page.getByRole('button', { name: '载入原片' }).click()
  await expect(page.getByRole('alert')).toContainText('同源')
  const file = page.locator('input[type=file]')
  await file.setInputFiles({ name: 'wrong.mp4', mimeType: 'video/mp4', buffer: Buffer.from('wrong') })
  await expect(page.getByRole('alert')).toContainText('不符')
  await expect(page.getByTestId('depth-picture')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '提交逐帧深度任务' })).toHaveCount(0)
  expect(posts).toEqual([])
  await page.getByRole('button', { name: '原参数 · 高级' }).click()
  await page.getByTestId('depth-submit-button').click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0]).toMatchObject({
    trigger: 'remake',
    referenceId: 'ref',
    profileKey: 'depth-track',
    frameCount: 5,
    parameters: { custom: 1 },
  })
  expect(blocked).toEqual([])
})

async function media(route: import('@playwright/test').Route, path: string, mediaBytes: Buffer) {
  if (path.endsWith('/assets'))
    return route.fulfill({
      json: {
        status: 'ok',
        assets: [1, 2].map((n) => ({
          id: 'a' + n,
          category: 'video',
          status: 'active',
          name: '原片',
          currentVersion: {
            fileName: 'clip.mp4',
            versionId: 'v' + n,
            versionNumber: 1,
            contentType: 'video/mp4',
            sha256: createHash('sha256').update(mediaBytes).digest('hex'),
            byteSize: mediaBytes.length,
          },
        })),
      },
    })
  if (path.endsWith('/preview'))
    return route.fulfill({
      json: {
        status: 'pending',
        preview: {
          state: 'pending',
          assetId: 'a1',
          sourceVersionId: 'v1',
          source: mediaBytes === oneFrame ? singleSource : source,
          lease: null,
        },
      },
    })
  if (path.endsWith('/read-grants'))
    return route.fulfill({
      json: {
        status: 'ok',
        grant: {
          versionId: 'v1',
          method: 'GET',
          purpose: 'preview',
          url: origin + '/clip',
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        },
      },
    })
  if (path === '/clip') return route.fulfill({ body: mediaBytes, contentType: 'video/mp4' })
}

async function pixel(page: Page) {
  return page
    .getByTestId('depth-picture')
    .evaluate((el) => (el as HTMLCanvasElement).getContext('2d')!.getImageData(80, 80, 1, 1).data[1]!)
}

test('本地原件摘要匹配后可以标定，提交时档案变更须阻断，切换节点清空旧参数', async ({ page }) => {
  const { posts, blocked } = await intercept(page)
  await page.goto(origin + '/canvas')
  await page.getByTestId('depth-parameters').fill('{"old":1}')
  await page.getByRole('button', { name: 'MediaKit 逐帧校准' }).click()
  await page.getByLabel('深度档案').selectOption('kit')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: '原片.mp4', mimeType: 'video/mp4', buffer: bytes })
  const canvas = page.getByTestId('depth-picture')
  await expect(canvas).toHaveAttribute('data-frame', '0')
  await mark(page)
  await page.getByRole('button', { name: '下一帧' }).click()
  await expect(canvas).toHaveAttribute('data-frame', '1')
  await mark(page)
  const submit = page.getByRole('button', { name: '提交逐帧深度任务' })
  await expect(submit).toBeEnabled()
  await page.route('**/models/capabilities?*', (route) =>
    route.fulfill({ json: { status: 'ok', profiles: [{ ...profile, configVersion: 3 }] } }),
  )
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('档案已变化')
  expect(posts).toEqual([])
  expect(blocked).toEqual([])
  await page.getByTestId('depth-source-select').selectOption('node2')
  await expect(page.getByTestId('depth-parameters')).toHaveValue('{}')
  await expect(canvas).toHaveCount(0)
})

test('超出工作片边界时不请求预览和下载', async ({ page }) => {
  const { posts, blocked } = await intercept(page)
  await page.goto(origin + '/remake')
  await page.getByRole('button', { name: 'MediaKit 逐帧校准' }).click()
  await page.getByLabel('深度档案').selectOption('kit')
  const requests: string[] = []
  page.on('request', (request) => {
    if (/\/(?:read-grants|preview)$/u.test(request.url())) requests.push(request.url())
  })
  const asset = { id: 'a1', category: 'video', name: '原片', status: 'active' }
  const version = { versionId: 'v1', versionNumber: 1, fileName: 'test.mp4', sha256: 'a'.repeat(64) }
  for (const [contentType, byteSize, reason] of [
    ['video/mp4', 67108865, '64 MiB'],
    ['video/webm', 100, 'MP4'],
  ] as const) {
    await page.route('**/assets', (route) =>
      route.fulfill({
        json: { status: 'ok', assets: [{ ...asset, currentVersion: { ...version, contentType, byteSize } }] },
      }),
    )
    await page.getByRole('button', { name: '载入原片' }).click()
    await expect(page.getByRole('alert')).toContainText(reason)
  }
  expect([...requests, ...posts, ...blocked]).toEqual([])
})
