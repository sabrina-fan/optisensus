import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { STUDIO_SCRIPT } from '../../api/test/support/book-studio-fixture.mts'
import { submitLoginForm } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startStudioWebServices,
  uploadPdf,
  verifyFilmPlaying,
  type StudioWebServices,
} from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'

test.use({ viewport: { width: 390, height: 844 }, actionTimeout: 15000, trace: 'off' })

async function capture(page: Page, name: string) {
  await page.screenshot({ path: '../../.cache/p0-cy/home/' + name + '.png', animations: 'disabled' })
}

async function createProject(page: Page, s: StudioWebServices) {
  await page.goto(s.webBase + '/login')
  await submitLoginForm(page, s.email, s.password)
  await expect(page).toHaveURL(s.webBase + '/workbench')
  const cy = page.locator('[data-testid="workbench-link"][data-workbench="cy"]')
  await cy.scrollIntoViewIfNeeded()
  await capture(page, 'home')
  await cy.locator('a[href^="/workbench/cy?"]').click()
  await expect(page.getByTestId('detail-permission')).toHaveAttribute('data-can-write', 'true')
  await page.getByRole('button', { name: '新建项目' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('合成图书交付')
  await capture(page, 'create')
  await dialog.getByRole('button', { name: '创建并打开' }).click()
  await expect(page).toHaveURL(/\/cy\/projects\/prj_[\w-]+\/editor\?/u)
  const project = new URL(page.url()).pathname.split('/')[4]
  expect(project).not.toBe(s.projectId)
  await page.getByRole('button', { name: /项目导航/u }).press('Enter')
  const nav = page.getByRole('navigation', { name: '项目导航' })
  await expect(nav.getByRole('link', { name: '图书剪辑' })).toBeVisible()
  await capture(page, 'menu')
  await nav.getByRole('link', { name: '图书剪辑' }).click()
  await expect(page).toHaveURL(
    s.webBase + '/workbench/cy/projects/' + project + '/books?workspaceId=' + s.workspaceId,
  )
}

function verifyMovie(path: string) {
  const streams = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'stream=codec_name,nb_frames,avg_frame_rate', '-of', 'compact', path],
    { encoding: 'utf8', timeout: 10000 },
  )
  console.log(streams)
  expect(streams).toContain('codec_name=aac')
  expect(streams).toMatch(/codec_name=h264.*avg_frame_rate=30\/1.*nb_frames=252/u)
  const frame = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-ss',
      '1.4',
      '-i',
      path,
      '-frames:v',
      '1',
      '-vf',
      'scale=90:160',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { timeout: 10000 },
  )
  expect(frame.length).toBe(90 * 160)
  expect(Math.max(...frame) - Math.min(...frame)).toBeGreaterThan(20)
}

async function checkFiles(page: Page, s: StudioWebServices) {
  const card = page.getByTestId('book-studio-export')
  await verifyFilmPlaying(card, '2', '0')
  const video = card.getByTestId('book-studio-film')
  await video.scrollIntoViewIfNeeded()
  await video.evaluate(async (node) => {
    const player = node as HTMLVideoElement
    await player.play()
    await new Promise<void>((resolve) => player.requestVideoFrameCallback(() => resolve()))
    player.pause()
  })
  await capture(page, 'film')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: '下载 MP4' }).click(),
  ])
  const path = await download.path()
  verifyMovie(path)
  const film = await readFile(path)
  expect(film.subarray(4, 8).toString()).toBe('ftyp')
  for (const kind of ['film', 'srt', 'project']) {
    const link = card.getByTestId('book-studio-' + kind + '-link')
    await expect(link).toBeVisible()
    const url = new URL((await link.getAttribute('href')) ?? '')
    expect(s.allowedOrigins).toContain(url.origin)
    const response = await page.request.get(url.href, { maxRedirects: 0 })
    expect(response.status()).toBe(200)
    const body = await response.body()
    if (kind === 'film') expect(body.equals(film)).toBe(true)
    if (kind === 'srt') expect(body.toString()).toMatch(/-->[\s\S]*今天天气很好/u)
    if (kind === 'project') {
      expect(body.subarray(0, 4).toString('hex')).toBe('504b0304')
      for (const name of ['data.json', 'script.txt', 'audio.wav', 'subtitles.srt'])
        expect(body.includes(Buffer.from(name)), name).toBe(true)
    }
    console.log(kind, body.length)
  }
}

test('CY-010/011/016 从首页新建项目，窄屏重开稿件并交付同一成片', async ({ page }) => {
  const s = await startStudioWebServices()
  const blocked: string[] = []
  const writes: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked, s.allowedOrigins)
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname
      if (r.method() === 'POST' && /\/(projects|one-click)$/u.test(path))
        writes.push(path.split('/').at(-1) ?? '')
    })
    await createProject(page, s)
    await expect(page.getByTestId('book-studio-empty')).toBeVisible()
    await expect(page.getByTestId('book-studio-pdf-input')).toBeEnabled()
    await uploadPdf(page)
    await prepareDraft(page)
    await page.reload()
    await expect(page.getByTestId('book-studio-script-input')).toHaveValue(STUDIO_SCRIPT)
    await expect(page.getByTestId('book-studio-category-select')).toHaveValue('mixed')
    const submit = page.getByTestId('book-studio-one-click')
    await submit.scrollIntoViewIfNeeded()
    await capture(page, 'reopen')
    await submit.click()
    await expect(submit).toBeDisabled()
    await expect(page.getByTestId('book-studio-export')).toHaveCount(1, { timeout: 90000 })
    await page.reload()
    await checkFiles(page, s)
    expect(writes).toEqual(['projects', 'one-click'])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
