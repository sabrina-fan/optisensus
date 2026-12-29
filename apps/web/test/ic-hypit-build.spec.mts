import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import type { Page, Route } from '@playwright/test'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'
import { observePosts } from './support/qa-ica-browser.mts'
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fixturePath } from '../../api/test/support/hypit-fixtures.mts'
import { withAssistant } from './support/qa-ica-browser.mts'
import { openBoard } from './support/hypit-board.mts'
import { captureClientActionLayouts } from './support/client-action-lifecycle-evidence.mts'

async function applyTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if ((await page.locator('html').getAttribute('data-theme')) === theme) return
    await page.getByTestId('theme-toggle').first().click()
  }
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}

test('IC-013 校验通过后独立预检', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { field, ask, grant, project, canvas, workspace, reopen } = await openBoard(page, h, origin)
    await field('grant-tool-hypit_build_svml').check()
    const grantId = await grant()
    const confirmations = observePosts(page, '/media/confirm')
    const mock = await mockBuild(page, origin, workspace, project, canvas.id)
    await expect(field('hypit-build')).toBeVisible()
    await expect(page.getByRole('button', { name: '预检构建' })).toHaveCount(0)
    const files = Object.fromEntries(
      ['one-clip.svml', 'recipes.svs'].map((n) => [n, readFileSync(fixturePath('project/' + n), 'utf8')]),
    )
    await ask(
      'hypit_build_svml',
      { checkOnly: true, entryFile: 'one-clip.svml', files, projectName: '河畔短片' },
      '仅校验工程',
    )
    await field('media-project').selectOption(project)
    await field('media-image').selectOption('image')
    await field('media-confirm').click()
    await expect(field('media-result')).toContainText('校验通过')
    await expect(page.getByRole('button', { name: '预检构建' })).toBeVisible()
    const turnKey = confirmations[0]?.turnKey
    expect(confirmations).toEqual([
      { turnKey, expectedVersion: 1, projectId: project, images: { 'rounded.png': 'image' } },
    ])
    await blocked(page, mock)
    expect(mock.prepared[0]).toEqual({
      canvasId: canvas.id,
      expectedVersion: 1,
      proposalTurnKey: turnKey,
      images: [{ name: 'rounded.png', nodeId: 'image' }],
    })
    await reopen()
    await submit(page, mock)
    await reopen()
    await recover(page, mock)
    await verifyDownload(page, mock)
    await page.getByTestId('assistant-tab-grant').click()
    await field('grant-revoke-' + grantId).click({ timeout: 5000 })
    await expect(field('hypit-build')).toHaveCount(0)
  })
})
function draft(canvasId: string) {
  return {
    draftId: 'run-1',
    canvasId,
    canvasVersion: 1,
    snapshotSha256: 'a'.repeat(64),
    target: '河畔短片',
    width: 320,
    height: 180,
    frameRate: 24,
    frameCount: 12,
    durationSeconds: 0.5,
    canSubmit: false,
    blockedCode: 'HYPIT_PRICE_UNKNOWN' as string | null,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  }
}
function fixture(canvasId: string) {
  const video = syntheticVideo({ width: 320, height: 180, seconds: 0.5, color: 'green', audioHz: 440 })
  const output = {
    assetId: 'asset',
    versionId: 'version',
    bytes: video.length,
    fileName: '河畔.mp4',
    sha256: createHash('sha256').update(video).digest('hex'),
  }
  return {
    video,
    output,
    draft: draft(canvasId),
    prepared: [] as unknown[],
    submitted: [] as unknown[],
    cancelled: [] as unknown[],
    state: 'prepared',
    transfers: 0,
    denied: false,
    invalid: true,
    gets: 0,
  }
}
type Fixture = ReturnType<typeof fixture>
function run(f: Fixture) {
  const now = new Date().toISOString()
  return {
    ...f.draft,
    runId: f.draft.draftId,
    revision: 3,
    attempt: 1,
    createdAt: now,
    updatedAt: now,
    state: f.state,
    code: null,
    message: null,
    output: f.state === 'succeeded' ? f.output : null,
  }
}
async function mockBuild(page: Page, origin: string, workspace: string, project: string, canvasId: string) {
  const base =
    '/api/workbench/workspaces/' + workspace + '/workbenches/ic/projects/' + project + '/hypit/builds'
  const f = fixture(canvasId)
  const url = origin + '/v1/cos/grants/test?sig=synthetic'
  await page.route(url, (route) => {
    const headers = route.request().headers()
    expect(headers.cookie).toBeUndefined()
    expect(headers.referer).toBeUndefined()
    f.gets++
    return route.fulfill({ body: f.video, contentType: 'video/mp4' })
  })
  await page.route(origin + base + '**', (route) => {
    const req = route.request()
    const path = req.url().slice((origin + base).length)
    const ok = (json: object) => route.fulfill({ json: { status: 'ok', ...json } })
    if (f.denied) return route.fulfill({ status: 403, json: { code: 'HYPIT_FORBIDDEN', message: 'private' } })
    if (req.method() === 'GET') {
      if (path === '/run-1') return ok({ run: run(f) })
      expect(path).toBe('?canvasId=' + canvasId)
      return ok({ runs: [run(f)] })
    }
    return post(route, f, path, url)
  })
  return f
}
function post(route: Route, f: Fixture, path: string, url: string) {
  const body: unknown = route.request().postDataJSON()
  expect(route.request().method()).toBe('POST')
  const ok = (json: object) => route.fulfill({ json: { status: 'ok', ...json } })
  if (path === '/prepare') {
    f.prepared.push(body)
    return ok({ draft: f.draft })
  }
  if (!path) {
    f.submitted.push(body)
    if (f.submitted.length === 1) return route.abort()
    f.state = 'queued'
    return route.fulfill({ status: 202, json: { status: 'ok', run: run(f) } })
  }
  if (path === '/run-1/cancel') {
    f.cancelled.push(body)
    f.state = 'cancel_requested'
    return ok({ run: run(f) })
  }
  expect(path).toBe('/run-1/transfer')
  expect(body).toEqual({})
  f.transfers++
  return ok({
    fileName: f.output.fileName,
    grant: {
      method: 'GET',
      purpose: 'transfer',
      versionId: f.invalid ? 'other' : 'version',
      expiresAt: f.draft.expiresAt,
      url,
    },
  })
}
function controls(page: Page) {
  const card = page.getByTestId('hypit-build')
  const button = (name: string) => card.getByRole('button', { name })
  const click = (name: string) => button(name).click({ timeout: 6000 })
  return { card, button, click }
}
async function blocked(page: Page, f: Fixture) {
  const { card, button, click } = controls(page)
  for (const [code, hint] of [
    ['HYPIT_PRICE_UNKNOWN', '核价'],
    ['HYPIT_RUNTIME_UNAVAILABLE', '隔离运行'],
    ['HYPIT_LICENSE_BLOCKED', '构建许可'],
  ] as const) {
    f.draft.blockedCode = code
    await click('预检构建')
    await expect(card.getByRole('alert')).toContainText(hint)
    await expect(button('确认构建')).toBeDisabled()
  }
  const expiry = f.draft.expiresAt
  f.draft.expiresAt = new Date(0).toISOString()
  f.draft.blockedCode = null
  f.draft.canSubmit = true
  await click('预检构建')
  await expect(card.getByRole('alert')).toContainText('过期')
  await expect(button('确认构建')).toBeDisabled()
  f.draft.expiresAt = expiry
  expect(f.submitted).toEqual([])
}
async function submit(page: Page, f: Fixture) {
  const { card, button, click } = controls(page)
  f.draft.blockedCode = null
  f.draft.canSubmit = true
  await click('预检构建')
  await expect(card).toContainText('320 × 180')
  await expect(card).not.toContainText(f.draft.draftId)
  await button('确认构建').focus()
  await expect(button('确认构建')).toBeFocused()
  await card.screenshot({ path: resolve('../../.cache/hypit-web/build.png') })
  expect(f.submitted).toHaveLength(0)
  await page.keyboard.press('Enter')
  await expect(card.getByRole('alert')).toContainText('原单')
  expect(f.submitted).toEqual([
    {
      draftId: 'run-1',
      snapshotSha256: f.draft.snapshotSha256,
      requestKey: expect.stringMatching(/^[a-f\d-]{36}$/u),
    },
  ])
}
async function recover(page: Page, f: Fixture) {
  const { card, button, click } = controls(page)
  await click('最近构建')
  await expect(button('待确认')).toContainText('河畔短片')
  await expect(card).not.toContainText(f.draft.draftId)
  await click('待确认')
  await expect(button('确认构建')).toBeEnabled()
  expect(f.submitted).toHaveLength(1)
  await click('确认构建')
  await expect(card).toContainText('排队中')
  expect(f.submitted).toEqual([f.submitted[0], f.submitted[0]])
  await click('取消构建')
  await expect(card).toContainText('取消请求处理中')
  expect(f.cancelled).toEqual([{ revision: 3 }])
  for (const [state, text] of [
    ['cancelled', '已取消'],
    ['reconcile_required', '请勿重复提交'],
  ] as const) {
    f.state = state
    await click('刷新原单')
    await expect(card).toContainText(text)
    await expect(button('确认构建')).toHaveCount(0)
    await expect(button('下载')).toHaveCount(0)
  }
  expect(f.submitted).toHaveLength(2)
  f.denied = true
  await click('刷新原单')
  await expect(card.getByRole('alert')).toContainText('权限')
  await expect(card).not.toContainText('private')
  f.denied = false
}
async function verifyDownload(page: Page, f: Fixture) {
  const { card, click } = controls(page)
  f.state = 'succeeded'
  await click('最近构建')
  await click('发布成功')
  await expect(card).toContainText('下载 MP4')
  expect(f.transfers).toBe(0)
  await click('下载 MP4')
  await expect(card.getByRole('alert')).toContainText('校验失败')
  expect(f.gets).toBe(0)
  f.invalid = false
  await click('最近构建')
  await click('发布成功')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of ['light', 'dark']) {
    await page.getByTestId('theme-toggle').first().click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await card.screenshot({ path: resolve('../../.cache/hypit-web/published.png') })
  await captureClientActionLayouts(page, {
    targetTestId: 'hypit-build',
    filenamePrefix: 'hypit',
    applyTheme,
  })
  const event = page.waitForEvent('download', { timeout: 7000 })
  await click('下载 MP4')
  const download = await event
  expect(download.suggestedFilename()).toBe(f.output.fileName)
  expect(readFileSync(await download.path()).equals(f.video)).toBe(true)
  expect(f.gets).toBe(1)
  expect(f.submitted).toHaveLength(2)
}
