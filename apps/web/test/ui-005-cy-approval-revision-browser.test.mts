import { readFile } from 'node:fs/promises'
import { seedApproval, startApprovalRuntime } from './ui-005-cy-approval-revision-seed.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'
import { waitVideo } from './support/cy-006-original-real-flow.mts'
import { generateProxyBytes, uploadCyAsset } from './support/editor-web-infra.mts'
import { detailOf } from './support/edit-approval-model-fixtures.mts'

type Source = { assetId: string; versionId: string }
const dir = resolve(root, '.cache/cy-approval-revision')
async function open(
  page: Page,
  s: Pick<EditApprovalWebServices, 'webBase' | 'email' | 'password' | 'workspaceId' | 'projectId'>,
  source: Source,
) {
  await page.goto(s.webBase + '/login')
  await page.getByTestId('login-email').fill(s.email)
  await page.getByTestId('login-password').fill(s.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/edit-approvals?workspaceId=' + s.workspaceId,
  )
  await page.getByLabel('审批类型').selectOption('original')
  await page.getByTestId('edit-original-select').selectOption(source.assetId + ':' + source.versionId)
  await waitVideo(page)
}

function summaries(source: Source) {
  const valid = {
    revision: 2,
    description: '剪去停顿',
    source,
    fps: 10,
    frameCount: 140,
    audio: { preserved: true },
    replacementCount: 0,
    pauseTrim: {
      enabled: true,
      appliedCutCount: 1,
      removedFrames: 20,
      outputFrameCount: 140,
      sourceFrameCount: 160,
    },
  }
  return [
    valid,
    { ...valid, revision: 3, source: { ...source, versionId: 'other' } },
    { ...valid, revision: 4, replacementCount: 1 },
    { ...valid, revision: 5, audio: { preserved: false } },
    { ...valid, revision: 6, pauseTrim: { ...valid.pauseTrim, appliedCutCount: 0 } },
    {
      ...valid,
      revision: 7,
      frameCount: 120,
      pauseTrim: { ...valid.pauseTrim, removedFrames: 40, outputFrameCount: 120 },
    },
  ]
}

test('CY-003/006 原片默认，显式选旧修订，拒绝错版回执与撤权降级', async (t) => {
  const s = await startEditApprovalWebServices()
  t.after(() => s.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  const blocked: string[] = []
  await blockExternal(page, new URL(s.webBase).origin, blocked, [
    new URL(s.platform.url).origin,
    new URL(s.apiBase).origin,
  ])
  const { assetId, versionId } = await uploadCyAsset(s.apiBase, s.cookie, s.workspaceId, s.projectId, {
    bytes: await generateProxyBytes({ durationSeconds: 16, width: 320, height: 180, fps: 10 }),
    fileName: 'speech.mp4',
    name: '合成口播',
    contentType: 'video/mp4',
    category: 'video',
    purpose: 'source',
  })
  const source = { assetId, versionId }
  let reads = 0
  await page.route('**/projects/*/editor', (route) => {
    reads++
    return route.fulfill({
      json: { status: 'ok', editor: { initialized: true, currentRevision: 7, revisions: summaries(source) } },
    })
  })
  await open(page, s, source)
  assert.equal(reads, 0)
  const mode = page.getByRole('combobox', { name: '审批片源', exact: true })
  await expect(mode).toHaveValue('original')
  await mode.selectOption('editor')
  const revision = page.getByRole('combobox', { name: '工程修订', exact: true })
  await expect(revision.locator('option')).toHaveCount(3)
  await expect(revision).toHaveValue('')
  await expect(page.getByTestId('edit-original-create')).toBeDisabled()
  await revision.selectOption('2')
  await exerciseRange(page, source)
  assert.deepEqual(blocked, [])
})

async function exerciseRange(page: Page, source: Source) {
  const sent: unknown[] = []
  await page.route('**/projects/*/edits', (route) => {
    const req = route.request()
    if (req.method() !== 'POST') return route.fallback()
    sent.push(req.postDataJSON())
    if (sent.length === 1) return route.fulfill({ json: { status: 'ok', edit: detailOf() } })
    return route.fulfill({ status: 403, json: { code: 'PERMISSION_DENIED', message: '权限已变更' } })
  })
  const start = page.getByLabel('剪后起点（秒）')
  const end = page.getByLabel('剪后终点（秒）')
  const create = page.getByTestId('edit-original-create')
  await start.fill('1.01')
  await end.fill('11')
  await expect(create).toBeDisabled()
  await expect(page.getByText('代表段起止时间须对齐视频帧。')).toBeVisible()
  await start.fill('1.1')
  await end.fill('15')
  await expect(create).toBeDisabled()
  await end.fill('11.1')
  await expect(create).toBeEnabled()
  await create.press('Enter')
  await expect(page.getByTestId('edit-error')).toContainText('片源不一致')
  await expect(page.getByTestId('edit-detail-empty')).toBeVisible()
  await expect(page.getByTestId('edit-flow-count')).toHaveText('0 个流程')
  await expect(start).toHaveValue('1.1')
  const payload = { version: 2, ...source, editorRevision: 2, range: { startSeconds: 1.1, endSeconds: 11.1 } }
  assert.equal(sent.length, 1)
  assert.deepEqual((sent[0] as { original: unknown }).original, payload)
  await page.getByRole('combobox', { name: '工程修订', exact: true }).selectOption('7')
  await expect(start).toHaveCount(0)
  await expect(page.getByText(/剪后时长 12.00 秒/u)).toBeVisible()
  await create.press('Enter')
  await expect(page.getByTestId('edit-error')).toContainText('权限已变更')
  await expect(page.getByRole('combobox', { name: '工程修订', exact: true })).toHaveValue('7')
  assert.deepEqual((sent[1] as { original: unknown }).original, { version: 2, ...source, editorRevision: 7 })
  assert.equal(sent.length, 2)
  await create.scrollIntoViewIfNeeded()
  await page.screenshot({ path: resolve(dir, 'twelve.png') })
}

async function matrix(page: Page, id: string, scene: string) {
  const target = page.getByTestId(id)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await target.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.screenshot({ path: resolve(dir, scene + '-' + colorScheme + '-' + width + '.png') })
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        0,
        scene + ' ' + width,
      )
    }
  }
  await page.setViewportSize({ width: 390, height: 900 })
}

async function download(page: Page, title: string) {
  const button = page.getByRole('button', { name: '下载' + title + '字幕 SRT' })
  const pending = page.waitForEvent('download')
  await button.press('Enter')
  const file = await pending
  try {
    assert.equal(file.suggestedFilename(), title + '.srt')
    return await readFile(await file.path(), 'utf8')
  } finally {
    await file.delete()
  }
}

async function approvedClip(page: Page, kind: string, seconds: number) {
  const video = page.getByTestId('edit-' + kind + '-video')
  await expect(page.getByTestId('edit-' + kind + '-verification')).toHaveAttribute('data-ok', 'true')
  await expect
    .poll(
      () => video.evaluate((e, expected) => Math.abs((e as HTMLVideoElement).duration - expected), seconds),
      { timeout: 15000 },
    )
    .toBeLessThan(0.2)
}

async function approveBoth(page: Page) {
  const detail = page.getByTestId('edit-detail')
  const layout = page.locator('[data-testid="edit-select-layout"][data-slot="B"]')
  await expect(layout).toBeEnabled()
  await layout.press('Enter')
  await expect(detail).toHaveAttribute('data-stage', 'sample', { timeout: 90000 })
  await approvedClip(page, 'sample', 10)
  const sample = '1\n00:00:01,233 --> 00:00:02,233\n后段口播\n'
  assert.equal(await download(page, '样片'), sample)
  await page.getByTestId('edit-approve-sample-button').press('Enter')
  await expect(detail).toHaveAttribute('data-stage', 'final', { timeout: 90000 })
  await approvedClip(page, 'final', 13.9)
  const full = '1\n00:00:00,000 --> 00:00:01,000\n开场口播\n\n2\n00:00:02,233 --> 00:00:03,233\n后段口播\n'
  assert.equal(await download(page, '成片'), full)
  await page.reload()
  await expect(detail).toHaveAttribute('data-stage', 'final')
  assert.equal(await download(page, '样片'), sample)
  assert.equal(await download(page, '成片'), full)
  await approvedClip(page, 'final', 13.9)
  await matrix(page, 'edit-final-video', 'final')
}

async function changeSource(page: Page) {
  const panel = page.getByTestId('edit-revise-panel')
  const mode = panel.getByRole('combobox', { name: '换版片源' })
  await expect(mode).toHaveValue('keep')
  await mode.selectOption('editor')
  await panel.getByRole('combobox', { name: '工程修订' }).selectOption('2')
  await panel.getByLabel('剪后起点（秒）').fill('1')
  await panel.getByLabel('剪后终点（秒）').fill('11')
  await matrix(page, 'edit-revise-button', 'revise')
  await page.getByTestId('edit-revise-button').press('Enter')
  await expect(page.getByTestId('edit-original-binding')).toContainText('工程第 2 版', { timeout: 20000 })
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-stage', 'screenshots')
  await expect(page.getByTestId('edit-approval-invalidation')).toHaveCount(2)
  await expect(page.getByTestId('edit-bound-revision')).toContainText('工程第 2 版')
  await expect(page.getByRole('button', { name: /下载.*字幕 SRT/u })).toHaveCount(0)
  await expect(page.getByTestId('edit-approve-sample-button')).toBeDisabled()
  await mode.selectOption('original')
  await panel.getByLabel('原片起点（秒）').fill('4')
  await panel.getByLabel('原片终点（秒）').fill('16')
  await page.getByTestId('edit-revise-button').press('Enter')
  await expect(page.getByTestId('edit-original-binding')).toContainText('原片 4.00 秒–16.00 秒', {
    timeout: 20000,
  })
}

test('CY-003/006 正式 HTTP 剪后双时钟、重开与换版重审', async (t) => {
  const s = await startApprovalRuntime()
  t.after(() => s.close())
  const source = await seedApproval(s)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(15000)
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [new URL(s.platform.url).origin, new URL(s.apiBase).origin])
  await open(page, s, source)
  const mode = page.getByRole('combobox', { name: '审批片源' })
  await expect(mode).toHaveValue('original')
  page.on('response', (res) => {
    if (/\/(editor|edits|revise|approvals)$/.test(res.url()))
      console.log(res.request().method(), new URL(res.url()).pathname.split('/').at(-1), res.status())
  })
  await mode.selectOption('editor')
  await expect(mode).toHaveValue('editor')
  const revision = page.getByRole('combobox', { name: '工程修订' })
  await expect(revision).toBeEnabled()
  await mode.press('Tab')
  await expect(revision).toBeFocused()
  await revision.selectOption('1')
  await page.getByLabel('剪后起点（秒）').fill('1')
  await page.getByLabel('剪后终点（秒）').fill('11')
  await matrix(page, 'edit-original-create', 'create')
  await page.getByTestId('edit-original-create').press('Enter')
  await expect(page.getByTestId('edit-original-binding')).toContainText('工程第 1 版', { timeout: 20000 })
  await expect(page.getByTestId('edit-original-binding')).toContainText('剪去 63 帧')
  await expect(page.getByTestId('edit-bound-revision')).toContainText('剪后 13.90 秒')
  await approveBoth(page)
  await changeSource(page)
  assert.deepEqual(blocked, [])
})
