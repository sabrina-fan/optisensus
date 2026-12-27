import { fileURLToPath } from 'node:url'
import { galleryBasePath } from '../lib/gallery-model.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { openStudio, uploadPdf, startStudioWebServices } from './support/cy-011-book-studio-flow.mts'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'

test('CY-011 同页上传、开关、重开、清除与重新选择参考视频', async (t) => {
  const services = await startStudioWebServices()
  t.after(() => services.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const blocked: string[] = []
  await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
  await openStudio(page, services)
  await seedStyle(page, services)
  await uploadPdf(page)
  await page.getByTestId('book-studio-generate-ideas').click()
  await page.getByTestId('book-studio-select-idea').first().click()
  const toggle = page.getByRole('button', { name: '视觉参考' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  const upload = page.getByLabel('上传自有视频')
  const select = page.getByLabel('项目参考视频')
  await upload.setInputFiles({
    name: '合成参考.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticVideo({ width: 320, height: 180, seconds: 4, color: 'blue' }),
  })
  await expect(select).toHaveValue(/.+/u, { timeout: 60000 })
  const id = await select.inputValue()
  await toggle.click()
  await expect(select).toBeHidden()
  await page.reload()
  await toggle.click()
  await expect(select).toHaveValue(id)
  await expect(select.locator('option:checked')).toContainText('合成参考')
  const style = page.getByRole('checkbox', { name: '纸感留白' })
  await style.check()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '2')
  await page.reload()
  await toggle.click()
  await expect(style).toBeChecked()
  await expect(select.locator('option:checked')).toContainText('合成参考')
  await toggle.scrollIntoViewIfNeeded()
  await page.getByTestId('book-visual-reference').screenshot({
    path: fileURLToPath(new URL('../../../.cache/book-studio-check/reference.png', import.meta.url)),
  })
  await select.selectOption('')
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '3')
  await page.reload()
  await toggle.click()
  await expect(select).toHaveValue('')
  await select.selectOption(id)
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '4')
  await page.getByRole('button', { name: '清除全部参考' }).click()
  await expect(style).not.toBeChecked()
  await expect(select).toHaveValue('')
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '5')
  await chooseGallery(page, toggle)
  await checkIdeaVideo(page, services.projectId, id)
  assert.deepEqual(blocked, [])
})

async function seedStyle(
  page: import('@playwright/test').Page,
  services: import('./support/cy-011-book-studio-flow.mts').StudioWebServices,
) {
  const response = await page.request.post(
    services.webBase + galleryBasePath(services.workspaceId) + '/entries',
    {
      data: {
        entryKey: 'LOCAL-BOOK',
        kind: 'style',
        name: '纸感留白',
        family: 'LOCAL',
        note: '合成风格',
        library: 'local',
        coverSource: 'illustration',
        previewSource: null,
        authorization: { status: 'authorized', scope: '合成测试', licenseId: 'LIC-BOOK', expiresAt: null },
      },
    },
  )
  assert.equal(response.status(), 201)
  const template = await page.request.post(
    services.webBase + galleryBasePath(services.workspaceId) + '/templates',
    { data: { name: '纸书方案', entryId: 'LOCAL-BOOK' } },
  )
  assert.equal(template.status(), 201)
}
async function chooseGallery(
  page: import('@playwright/test').Page,
  toggle: import('@playwright/test').Locator,
) {
  const template = page.getByLabel('图鉴模板与关联')
  await template.selectOption({ label: '模板 · 纸书方案 v1' })
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '6')
  await page.reload()
  await toggle.click()
  await expect(template.locator('option:checked')).toContainText('纸书方案 v1')
  await expect(page.getByText('生效风格 · 纸感留白')).toBeVisible()
  await page.getByTestId('book-visual-reference').screenshot({
    path: fileURLToPath(new URL('../../../.cache/book-studio-check/gallery.png', import.meta.url)),
  })
  await page.getByRole('button', { name: '清除全部参考' }).click()
  await expect(template).toHaveValue('')
}

test('CY-011 手动登记选题参考，复核后保存，同书去重并在重开后保留', { timeout: 180000 }, async (t) => {
  const services = await startStudioWebServices()
  t.after(() => services.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const blocked: string[] = []
  await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
  await openStudio(page, services)
  await uploadPdf(page)
  await checkManualReferences(page)
  assert.deepEqual(blocked, [])
})

async function checkManualReferences(page: import('@playwright/test').Page) {
  const panel = page.getByTestId('book-idea-references')
  const toggle = panel.getByRole('button', { name: /选题参考/u })
  await toggle.click()
  await expect(panel).toContainText('最近 10 条')
  const save = panel.getByRole('button', { name: '确认登记' })
  await expect(save).toBeDisabled()
  await panel.getByLabel('参考账号').fill(' 合成甲 ')
  await panel.getByLabel('参考文案').fill('自拟标题')
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/references'))
  await save.click()
  assert.deepEqual((await request).postDataJSON(), { account: '合成甲', caption: '自拟标题' })
  const rows = panel.getByRole('article')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('待核')
  await page.reload()
  await toggle.click()
  await expect(rows).toContainText('合成甲')
  await expect(rows).toContainText('自拟标题')
  await checkFileReview(page)
  await checkUnicodeEntry(page)
  await checkUnicodeFile(page)
  await checkInvalidText(page)
}

async function checkFileReview(page: import('@playwright/test').Page) {
  const panel = page.getByTestId('book-idea-references')
  const save = panel.getByRole('button', { name: '确认登记' })
  const rows = panel.getByRole('article')
  const file = panel.getByLabel('导入 JSON')
  const pick = (buffer: Buffer) =>
    file.setInputFiles({ name: '手动.json', mimeType: 'application/json', buffer })
  const input = manualFileSample()
  let posts = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/references')) posts++
  })
  const json = Buffer.from('\ufeff' + JSON.stringify(input))
  for (const bytes of [
    Buffer.from('[]'),
    Buffer.concat([Buffer.from('{"account":"甲","caption":"'), Buffer.from([255]), Buffer.from('"}')]),
    ...[true, 'false', 0, null].map((verified) => Buffer.from(JSON.stringify({ ...input, verified }))),
    Buffer.from(JSON.stringify({ ...input, researchRun: '伪造' })),
    Buffer.from(JSON.stringify({ ...input, referenceVideo: { assetId: '旧' } })),
    Buffer.from(JSON.stringify(input)).subarray(0, 5),
    Buffer.concat([json, Buffer.alloc(100001 - json.length, 32)]),
  ]) {
    await pick(bytes)
    await expect(panel.getByRole('alert')).toBeVisible()
    await expect(save).toBeDisabled()
  }
  await pick(Buffer.concat([json, Buffer.alloc(100000 - json.length, 32)]))
  await expect(panel.getByLabel('参考账号')).toHaveValue('合成甲')
  await expect(panel.getByLabel('点赞')).toHaveValue('0')
  await expect(panel).toContainText('重新选择')
  await expect(save).toBeDisabled()
  await panel.getByLabel('备注').fill('复核后')
  await panel.getByRole('button', { name: '不关联旧视频' }).click()
  await expect(panel).toContainText('将替换原记录')
  assert.equal(posts, 0)
  const update = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/references'))
  await save.click()
  assert.deepEqual((await update).postDataJSON(), {
    account: '合成甲',
    caption: '自拟标题',
    category: 'pages',
    note: '复核后',
    likes: '0',
    url: 'https://example.invalid/test',
  })
  await expect(rows).toContainText('复核后')
  await expect(rows).toHaveCount(1)
  await expect(rows.getByRole('link')).toHaveCount(0)
  await expect(rows).toContainText('https://example.invalid/test')
  assert.equal(posts, 1)
}

async function checkIdeaVideo(page: import('@playwright/test').Page, projectId: string, versionId: string) {
  const panel = page.getByTestId('book-idea-references')
  await panel.getByRole('button', { name: /选题参考/u }).click()
  const video = panel.getByLabel('选题参考视频')
  const boundary = {
    account: '合成乙' + '📚'.repeat(117),
    caption: '𠀀'.repeat(2000),
    shares: '🌿'.repeat(30),
  }
  await video.selectOption(versionId)
  await panel.getByLabel('导入 JSON').setInputFiles({
    name: '参考.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...boundary, video: '旧视频', verified: false })),
  })
  await expect(panel).toContainText('重新选择')
  await expect(video).toHaveValue('')
  await video.selectOption(versionId)
  const pending = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/references'))
  await panel.getByRole('button', { name: '确认登记' }).click()
  const body: unknown = (await pending).postDataJSON()
  assert.ok(body && typeof body === 'object' && 'referenceVideo' in body)
  const videoRef = body.referenceVideo
  assert.ok(
    videoRef &&
      typeof videoRef === 'object' &&
      'projectId' in videoRef &&
      'assetId' in videoRef &&
      'versionId' in videoRef,
  )
  assert.equal(videoRef.projectId, projectId)
  assert.equal(videoRef.versionId, versionId)
  assert.ok(videoRef.assetId)
  assert.deepEqual(body, { ...boundary, referenceVideo: { projectId, assetId: videoRef.assetId, versionId } })
  await expect(panel.getByRole('article').filter({ hasText: '合成乙' })).toContainText('已关联视频')
}

async function checkUnicodeEntry(page: import('@playwright/test').Page) {
  const panel = page.getByTestId('book-idea-references')
  const save = panel.getByRole('button', { name: '确认登记' })
  const account = panel.getByLabel('参考账号')
  const caption = panel.getByLabel('参考文案')
  await caption.fill('文案')
  await panel.getByText('补充信息（选填）').click()
  for (const [field, limit] of [
    [account, 120],
    [caption, 2000],
    [panel.getByLabel('搜索词'), 150],
    [panel.getByLabel('链接（仅文本）'), 2000],
    [panel.getByLabel('观察时间'), 80],
    [panel.getByLabel('点赞'), 30],
    [panel.getByLabel('分享'), 30],
    [panel.getByLabel('销量'), 60],
    [panel.getByLabel('备注'), 2000],
  ] as const) {
    const value = '𠀀'.repeat(limit - 1) + '📚'
    await field.fill(value)
    assert.equal(Array.from(await field.inputValue()).length, limit)
    await expect(field).toHaveValue(value)
    await expect(save).toBeEnabled()
    await field.fill(value + '多')
    await expect(field).toHaveValue(value + '多')
    await expect(panel.getByRole('alert')).toContainText(String(limit))
    await expect(save).toBeDisabled()
    await field.fill(value)
  }
  await expect(save).toBeEnabled()
}

async function checkUnicodeFile(page: import('@playwright/test').Page) {
  const panel = page.getByTestId('book-idea-references')
  const save = panel.getByRole('button', { name: '确认登记' })
  const pick = (value: object) =>
    panel.getByLabel('导入 JSON').setInputFiles({
      name: '码点.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(value)),
    })
  const input = {
    account: '📚'.repeat(120),
    caption: '𠀀'.repeat(2000),
    shares: '🌿'.repeat(30),
    note: '📝'.repeat(2000),
  }
  await pick(input)
  await expect(panel.getByRole('status')).toContainText('已载入')
  await expect(panel.getByLabel('参考账号')).toHaveValue(input.account)
  await expect(panel.getByLabel('参考文案')).toHaveValue(input.caption)
  await expect(panel.getByLabel('分享')).toHaveValue(input.shares)
  await expect(panel.getByLabel('备注')).toHaveValue(input.note)
  await expect(save).toBeEnabled()
  for (const [key, value] of Object.entries(input)) {
    await pick({ ...input, [key]: value + '多' })
    await expect(panel.getByRole('alert')).toContainText('最多')
    await expect(save).toBeDisabled()
  }
}

async function checkInvalidText(page: import('@playwright/test').Page) {
  const panel = page.getByTestId('book-idea-references')
  const save = panel.getByRole('button', { name: '确认登记' })
  const caption = panel.getByLabel('参考文案')
  for (const value of ['坏\u0000字', '坏\ud800字', '坏\udfff字']) {
    // Playwright 的 fill 会将孤立代理替换为 U+FFFD，直接在浏览器内构造输入。
    const code = value.charCodeAt(1)
    const actual = await caption.evaluate((field: HTMLTextAreaElement, unit) => {
      field.setRangeText('坏' + String.fromCharCode(unit) + '字', 0, field.value.length)
      field.dispatchEvent(new Event('input', { bubbles: true }))
      return field.value.charCodeAt(1)
    }, code)
    assert.equal(actual, code)
    await expect(save).toBeDisabled()
    await expect(panel.getByRole('alert')).toContainText('无效字符')
    await caption.fill('完整文案')
    await expect(save).toBeEnabled()
    for (const key of ['account', 'caption', 'note', 'video']) {
      const row = { account: '甲', caption: '标题', [key]: value }
      await panel.getByLabel('导入 JSON').setInputFiles({
        name: '非法.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(row)),
      })
      await expect(panel.getByRole('alert')).toContainText('无效字符')
      await expect(save).toBeDisabled()
      await expect(caption).toHaveValue('完整文案')
      await caption.fill('重新复核')
      await expect(save).toBeEnabled()
      await caption.fill('完整文案')
    }
  }
}

function manualFileSample() {
  return {
    account: '合成甲',
    caption: '自拟标题',
    category: 'pages',
    note: '复核前',
    likes: 0,
    url: 'https://example.invalid/test',
    video: '旧视频',
    verified: false,
  }
}
