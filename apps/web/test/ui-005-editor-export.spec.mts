import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { downloadExportItem } from './support/editor-delivery-web-verify.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import {
  openEditor,
  initializeRevisionZero,
  fillRevisionOneDraft,
  saveRevisionOne,
} from './support/cy-001-editor-flow.mts'

async function downloadProject(page: Page, revision: number) {
  const button = page.getByRole('button', { name: '下载工程 JSON' })
  await expect(button).toBeEnabled()
  const pending = page.waitForEvent('download')
  await button.click()
  const download = await pending
  expect(download.suggestedFilename()).toMatch(new RegExp('r' + revision + '\\.json$', 'u'))
  const raw = await readFile(await download.path(), 'utf8')
  expect(raw).not.toMatch(/https?:|file:|\/Users\/|preview|token|cookie|renderLog/iu)
  return JSON.parse(raw) as unknown
}

async function startProject(page: Page, services: EditorWebServices) {
  const blocked: string[] = []
  await blockExternal(
    page,
    services.webBase,
    blocked,
    [services.platform.url, services.simulator.url].map((url) => new URL(url).origin),
  )
  await openEditor(page, services)
  await initializeRevisionZero(page)
  return blocked
}

test('UI-005 独立下载当前修订与旧版工程 JSON，不发起渲染', async ({ page }) => {
  const services = await startEditorWebServices()
  try {
    const blocked = await startProject(page, services)
    await fillRevisionOneDraft(page, services)
    await saveRevisionOne(page)
    const posts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/exports'))
        posts.push(request.url())
    })
    expect(await downloadProject(page, 1)).toMatchObject({
      revision: 1,
      snapshot: {
        source: { asset: { assetId: services.sourceAssetId } },
        audio: { preserved: true },
        replacements: [{ fromFrame: 0, toFrame: 30, asset: { assetId: services.imageAssetId } }],
        subtitles: [{ text: '修订一：首秒替换字幕' }, { text: '修订一：后段保留原音轨' }],
      },
    })
    await page.getByTestId('editor-export-panel').screenshot({ path: '../../.cache/export.png' })
    await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
    await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
    expect(await downloadProject(page, 0)).toMatchObject({
      revision: 0,
      snapshot: { replacements: [], subtitles: [{ text: '初版字幕：保留原音轨' }] },
    })
    expect(posts).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('UI-005 390 像素历史标题完整分行，返回当前项目继续编辑', async ({ page }) => {
  const services = await startEditorWebServices()
  try {
    const blocked = await startProject(page, services)
    const editor = page.url()
    await page.setViewportSize({ width: 390, height: 1300 })
    const list = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith('/history') &&
        response.request().resourceType() === 'fetch',
    )
    await page.getByRole('link', { name: '历史成片', exact: true }).click()
    const history = page.getByTestId('project-history-page')
    await expect(history).toHaveAttribute('data-project-id', services.projectId)
    expect((await list).ok()).toBe(true)
    await expect(history.getByTestId('history-empty')).toBeVisible()
    await page.screenshot({ path: '../../.cache/history.png' })
    const filter = history.getByRole('heading', { name: '查找成片', level: 2, exact: true })
    await expect(filter).toBeVisible()
    await expect(history.getByRole('tablist', { name: '历史成片筛选' })).toBeVisible()
    expect
      .soft(
        await filter.evaluate((node) => {
          const range = document.createRange()
          range.selectNodeContents(node)
          return range.getClientRects().length
        }),
      )
      .toBe(1)
    const title = history.getByRole('heading', { name: '历史成片', level: 1, exact: true })
    const lines = await title.evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return Array.from(range.getClientRects(), (rect) => rect.width)
    })
    expect.soft(lines.length).toBeLessThanOrEqual(2)
    expect.soft(Math.min(...lines)).toBeGreaterThan(100)
    await expect(history.getByRole('link', { name: '继续编辑本项目' })).toBeVisible()
    await history.getByRole('link', { name: '继续编辑本项目' }).click()
    await expect(page).toHaveURL(editor)
    await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('UI-005 选择成片规格，下载真实 MP4 与 SRT 并回访导出历史', async ({ page }) => {
  const services = await startEditorWebServices()
  try {
    const blocked = await startProject(page, services)
    const panel = page.getByTestId('editor-export-panel')
    const choice = panel.getByRole('combobox', { name: '成片规格' })
    await expect(choice).toHaveValue('source')
    for (const [resolution, width, height] of [
      ['720p', 720, 1280],
      ['1080p', 1080, 1920],
    ] as const) {
      await choice.selectOption(resolution)
      await panel.getByTestId('editor-export-create').click()
      const record = panel.getByTestId('editor-export-record').filter({ hasText: resolution })
      await expect(record).toContainText(width + ' × ' + height, { timeout: 45000 })
      const video = await downloadExportItem(page, record, 'video')
      expect(video.fileName).toContain(resolution + '.mp4')
      const file = '../../.cache/cy-' + resolution + '.mp4'
      await writeFile(file, video.bytes)
      const probe = execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file], {
        timeout: 15000,
        encoding: 'utf8',
      })
      expect(JSON.parse(probe)).toMatchObject({
        streams: [
          { codec_name: 'h264', width, height, nb_frames: '60', avg_frame_rate: '30/1', pix_fmt: 'yuv420p' },
          { codec_name: 'aac', sample_rate: '48000', channels: 2 },
        ],
      })
      const srt = await downloadExportItem(page, record, 'subtitle')
      expect(srt.bytes.toString()).toBe('1\n00:00:00,000 --> 00:00:01,000\n初版字幕：保留原音轨\n')
    }
    await page.reload()
    await expect(panel.getByTestId('editor-export-record')).toHaveCount(2)
    await expect(panel.getByTestId('editor-export-history')).toContainText('720 × 1280')
    await expect(panel.getByTestId('editor-export-history')).toContainText('1080 × 1920')
    await choice.selectOption('1080p')
    await page.setViewportSize({ width: 1180, height: 1600 })
    await panel.screenshot({ path: '../../.cache/export-spec.png' })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
