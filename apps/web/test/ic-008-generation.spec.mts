import { test, expect, type Page, type Route } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'

const dir = resolve('../../.cache/video-ui/react')
const origin = 'http://127.0.0.1:37810'
const quote = {
  source: 'provider',
  priceVersion: 'test-video-price-v1',
  estimate: 80,
  available: 1_000_000,
  confirmation: 'b'.repeat(64),
}
const generation = {
  kinds: ['video'],
  maxCount: 1,
  maxReferences: 2,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference'],
  aspectRatios: ['adaptive', '9:16'],
  resolutions: ['480p', '720p'],
  workflows: [],
}
const profile = {
  profileKey: 'new-video',
  displayName: '合成视频',
  provider: 'fixture',
  modelId: 'demo',
  purpose: 'media.generate',
  capabilities: ['media.generate'],
  configVersion: 4,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  available: true,
  unavailableReason: null,
  rateLimit: null,
  parameters: {
    prompt: { type: 'string', required: true },
    durationSec: { type: 'integer', required: true, min: -1, max: 30, default: 5 },
  },
  generation,
}
const assets = ['image/png', 'video/mp4'].map((contentType, i) => ({
  id: 'a' + i,
  name: i ? '合成视频' : '合成图片',
  category: 'media',
  status: 'active',
  currentVersion: {
    versionId: 'v' + i,
    versionNumber: 1,
    contentType,
    byteSize: 123,
    fileName: 'sample',
    sha256: 'a'.repeat(64),
  },
}))

function requestBody(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('合成请求体必须是对象')
  }
  return value as Record<string, unknown>
}

test.beforeAll(() => {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    resolve(dir, 'index.html'),
    '<meta charset="utf-8"><div id="root"></div><script type="module" src="/main.tsx"></script>',
  )
  writeFileSync(resolve(dir, 'vite.config.mjs'), "export default {oxc:{jsx:{runtime:'automatic'}}}")
  writeFileSync(
    resolve(dir, 'main.tsx'),
    `
 import '../../../apps/web/node_modules/@optisensus/ui/src/tokens.css'
 import '../../../apps/web/node_modules/@optisensus/ui/src/styles.css'
 import '../../../apps/web/app/globals.css'
 import {createRoot} from 'react-dom/client'
 import {VideoWorkspace} from '../../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/VideoWorkspace.tsx'
 createRoot(document.getElementById('root')).render(<VideoWorkspace storageScope="account-a" workbench="ic" workspaceId="ws" projectId="p" canWrite/>)
 `,
  )
  execFileSync('../../node_modules/.bin/vite', ['build', dir], { timeout: 30000, stdio: 'pipe' })
})

function historyRoute(route: Route, path: string) {
  if (path === '/api/workbench') return route.fulfill({ json: { status: 'ok', user: { id: 'account-a' } } })
  if (path.endsWith('/generation-history/visibility'))
    return route.fulfill({ json: { status: 'ok', excludedIds: [] } })
  return route.fulfill({ json: { status: 'ok', canManage: true, items: [], nextCursor: null } })
}

function preflightResponse(body: Record<string, unknown>) {
  return {
    status: 'ok',
    preflight: {
      profileKey: profile.profileKey,
      configVersion: 4,
      kind: 'video',
      count: 1,
      aspectRatio: body.aspectRatio,
      resolution: body.resolution,
      parameters: body.parameters,
      references: [{ role: 'first_frame', assetId: 'a0', versionId: 'v0', mediaType: 'image/png' }],
    },
  }
}
async function setup(page: Page) {
  const checks: Record<string, unknown>[] = [],
    quotes: Record<string, unknown>[] = [],
    posts: unknown[] = [],
    blocked: string[] = []
  await page.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname
    if (url.origin !== origin) {
      blocked.push(url.origin)
      return route.abort()
    }
    if (path === '/') return route.fulfill({ path: resolve(dir, 'dist/index.html') })
    if (/^\/assets\/[\w.-]+$/u.test(path)) return route.fulfill({ path: resolve(dir, 'dist' + path) })
    if (path.endsWith('/capabilities'))
      return route.fulfill({
        json: {
          status: 'ok',
          profiles: [
            { ...profile, profileKey: 'still', generation: { ...generation, kinds: ['image'] } },
            profile,
          ],
        },
      })
    if (path.endsWith('/system-prompts'))
      return route.fulfill({
        json: {
          status: 'ok',
          systemPrompts: { video: '统一', text: '', image: '', workflow: '', workflowAgent: '' },
        },
      })
    if (path === '/api/workbench' || path.includes('/generation-history')) return historyRoute(route, path)
    if (path.endsWith('/assets')) return route.fulfill({ json: { status: 'ok', assets } })
    return handleGeneration(route, path)
  })

  function handleGeneration(route: Route, path: string) {
    const req = route.request()
    if (req.method() === 'GET' && path.endsWith('/models/generate/video/orders'))
      return route.fulfill({ json: { status: 'ok', orders: [] } })
    if (req.method() === 'POST' && path.endsWith('/models/generate/video/quote')) {
      quotes.push(requestBody(req.postDataJSON()))
      return route.fulfill({ json: { status: 'ok', quote } })
    }
    if (req.method() === 'POST' && path.endsWith('/models/generate/preflight')) {
      const body = requestBody(req.postDataJSON())
      checks.push(body)
      return route.fulfill({ json: preflightResponse(body) })
    }
    if (req.method() === 'POST' && path.endsWith('/models/generate')) {
      posts.push(requestBody(req.postDataJSON()))
      return route.fulfill({ status: 422, json: { code: 'TEST_STOP', message: '合成拒绝' } })
    }
    blocked.push(path)
    return route.abort()
  }
  await page.goto(origin)
  return { checks, quotes, posts, blocked }
}

test('IC-008 手选分辨率，帧与参考混用零请求，原单刷新仍显示原参数', async ({ page }) => {
  const { checks, quotes, posts, blocked } = await setup(page)
  const field = (id: string) => page.getByTestId('video-' + id)
  await expect(field('model-select')).toHaveValue('new-video')
  await expect(field('model-select').locator('option')).toHaveCount(1)
  await field('param-prompt').fill('树影')
  await field('resolution').selectOption('720p')
  await field('aspect-ratio').selectOption('9:16')
  await field('reference-add').click()
  await field('reference-role').first().selectOption('first_frame')
  await field('reference-asset').first().selectOption('a0')
  await field('submit').click()
  await expect(field('model-panel')).toContainText('自适应')
  await field('aspect-ratio').selectOption('adaptive')
  await field('reference-add').click()
  await field('reference-role').last().selectOption('video_reference')
  await field('reference-asset').last().selectOption('a1')
  await field('submit').click()
  await expect(field('model-panel')).toContainText('不能混用')
  expect(checks).toEqual([])
  expect(quotes).toEqual([])
  expect(posts).toEqual([])
  await field('reference-remove').last().click()
  await field('submit').click()
  await expect(field('cost-confirm')).toContainText('渠道报价 ¥0.00008')
  await field('cost-confirm').screenshot({ path: resolve(dir, '../quote.png') })
  expect(posts).toEqual([])
  await expect(field('task-item')).toHaveCount(0)
  expect(quotes).toEqual(checks)
  expect(checks).toHaveLength(1)
  expect(checks[0]).toEqual({
    expectedModel: { modelId: 'demo', configVersion: 4 },
    purpose: 'media.generate',
    profileKey: 'new-video',
    kind: 'video',
    aspectRatio: 'adaptive',
    resolution: '720p',
    count: 1,
    idempotencyKey: expect.any(String),
    parameters: { prompt: '统一\n\n树影', durationSec: 5 },
    references: [{ role: 'first_frame', assetId: 'a0', versionId: 'v0' }],
  })
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts).toEqual([{ ...checks[0], confirmation: quote.confirmation }])
  await expect(field('task-status')).toHaveAttribute('data-status', 'failed')
  await field('workspace').screenshot({ path: resolve(dir, '../form.png') })
  await page.reload()
  await expect(field('task-item')).toContainText('720p')
  await expect(field('task-item')).toContainText('首帧')
  await expect(field('task-item')).toContainText('adaptive')
  expect(blocked).toEqual([])
})

test('IC-008 预检尺寸冲突或非法时不创建订单', async ({ page }) => {
  const { quotes, posts, blocked } = await setup(page)
  await page.getByTestId('video-param-prompt').fill('雨景')
  await page.getByTestId('video-resolution').selectOption('720p')
  for (const resolution of ['480p', 720]) {
    await page.route(
      '**/generate/preflight',
      (route) => {
        const body = requestBody(route.request().postDataJSON())
        return route.fulfill({
          json: { status: 'ok', preflight: { ...body, configVersion: 4, references: [], resolution } },
        })
      },
      { times: 1 },
    )
    await page.getByTestId('video-submit').click()
    await expect(page.getByTestId('video-form-errors')).toContainText(
      typeof resolution === 'string' ? '不一致' : '响应异常',
      { timeout: 3000 },
    )
    expect(quotes).toEqual([])
    expect(posts).toEqual([])
    await expect(page.getByTestId('video-task-item')).toHaveCount(0)
  }
  expect(blocked).toEqual([])
})

test('IC-008 一次选择项目素材，保留参考角色和分项计数，不触发计费', async ({ page }) => {
  const { checks, quotes, posts, blocked } = await setup(page)
  const quick = page.getByRole('combobox', { name: '从项目素材添加' })
  await expect(quick).toBeVisible()
  await quick.selectOption('a0')
  await quick.selectOption('a1')
  const rows = page.getByTestId('video-reference-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toHaveAttribute('data-role', 'reference')
  await expect(rows.last()).toHaveAttribute('data-role', 'video_reference')
  await expect(rows.last()).toHaveAttribute('data-asset-id', 'a1')
  await expect(page.getByTestId('video-reference-section')).toContainText('图片 1 · 视频 1 · 音频 0')
  await expect(quick).toBeDisabled()
  await page.getByTestId('video-reference-remove').last().click()
  await expect(quick).toBeEnabled()
  await page.getByTestId('video-reference-role').selectOption('first_frame')
  await expect(quick).toBeDisabled()
  expect([...checks, ...quotes, ...posts, ...blocked]).toEqual([])
})

test('IC-008 模型选择与画面比例用可读名称，配置标识按需查看', async ({ page }) => {
  const { blocked } = await setup(page)
  await expect(page.getByTestId('video-model-select').locator('option:checked')).toHaveText('合成视频 · 可用')
  await expect(page.getByTestId('video-aspect-ratio').locator('option:checked')).toHaveText('自适应')
  const info = page.getByTestId('video-model-info')
  await info.locator('summary').press('Enter')
  await expect(info).toContainText('new-video')
  expect(blocked).toEqual([])
})

test('IC-008 连点核价只打开一次确认，取消保留长提示词', async ({ page }) => {
  const { checks, quotes, posts, blocked } = await setup(page)
  const text = '合成镜头 4K • 环绕镜头 🎬 '.repeat(10)
  const prompt = page.getByTestId('video-param-prompt')
  await prompt.fill(text)
  await page.getByTestId('video-resolution').selectOption('720p')
  const submit = page.getByTestId('video-submit')
  await page.getByTestId('video-reference-add').click()
  await page.getByTestId('video-reference-role').selectOption('first_frame')
  await page.getByTestId('video-reference-asset').selectOption('a0')
  await submit.dblclick()
  await expect(page.getByRole('dialog', { name: '确认视频费用' })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(submit).toBeFocused()
  await expect(prompt).toHaveValue(text)
  expect(checks).toHaveLength(1)
  expect(quotes).toHaveLength(1)
  expect([...posts, ...blocked]).toEqual([])
})

test('IC-008 帧率标清中文单位并保留模型声明的数字输入', async ({ page }) => {
  const { checks, quotes, posts, blocked } = await setup(page)
  const parameters = { ...profile.parameters, fps: { type: 'integer', required: false, min: 1, max: 60 } }
  await page.route('**/models/capabilities**', (route) =>
    route.fulfill({ json: { status: 'ok', profiles: [{ ...profile, parameters }] } }),
  )
  await page.reload()
  const fps = page.getByTestId('video-param-fps')
  await expect(fps).toHaveAccessibleName(/帧率（帧\/秒）/u)
  await fps.fill('24')
  await fps.press('ArrowUp')
  await expect(fps).toHaveValue('25')
  expect([...checks, ...quotes, ...posts, ...blocked]).toEqual([])
})
