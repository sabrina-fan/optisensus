import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'

const dir = resolve('../../.cache/video-ui/react')
const origin = 'http://127.0.0.1:37810'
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
 createRoot(document.getElementById('root')).render(<VideoWorkspace workspaceId="ws" projectId="p" canWrite/>)
 `,
  )
  execFileSync('../../node_modules/.bin/vite', ['build', dir], { timeout: 30000, stdio: 'pipe' })
})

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
  const checks: unknown[] = [],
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
    if (path.endsWith('/assets')) return route.fulfill({ json: { status: 'ok', assets } })
    if (path.endsWith('/generate/preflight')) {
      const body = requestBody(req.postDataJSON())
      checks.push(body)
      return route.fulfill({ json: preflightResponse(body) })
    }
    if (path.endsWith('/generate')) {
      posts.push(requestBody(req.postDataJSON()))
      return route.fulfill({ status: 422, json: { code: 'TEST_STOP', message: '合成拒绝' } })
    }
    blocked.push(path)
    return route.abort()
  })
  await page.goto(origin)
  return { checks, posts, blocked }
}

test('IC-008 手选分辨率，帧与参考混用零请求，原单刷新仍显示原参数', async ({ page }) => {
  const { checks, posts, blocked } = await setup(page)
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
  await field('reference-remove').last().click()
  await field('submit').click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts).toEqual(checks)
  expect(posts[0]).toEqual({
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
  await expect(field('task-status')).toHaveAttribute('data-status', 'failed')
  await field('workspace').screenshot({ path: resolve(dir, '../form.png') })
  await page.reload()
  await expect(field('task-item')).toContainText('720p')
  await expect(field('task-item')).toContainText('首帧')
  await expect(field('task-item')).toContainText('adaptive')
  expect(blocked).toEqual([])
})

test('IC-008 预检尺寸冲突或非法时不创建订单', async ({ page }) => {
  const { posts, blocked } = await setup(page)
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
    expect(posts).toEqual([])
    await expect(page.getByTestId('video-task-item')).toHaveCount(0)
  }
  expect(blocked).toEqual([])
})
