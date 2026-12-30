import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  openStudio,
  startStudioWebServices,
  uploadPdf,
  uploadAudio,
} from './support/cy-011-book-studio-flow.mts'
import { waitForCompare, waitForPrepare, waitForUpload } from './support/cy-002-library-web-flow.mts'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { downloadBytes } from '../../api/test/support/sound-http-media.mts'

const dir = join(import.meta.dirname, '../../../.cache/cyfootage9')
type Services = Awaited<ReturnType<typeof startStudioWebServices>>
const script = '今天天气很好。今天翻书很好。'
async function approve(p: Page, s: Services) {
  const bookId = await p.getByTestId('book-studio-book-select').inputValue()
  const lib = await p.context().newPage()
  await lib.goto(
    s.webBase +
      '/workbench/cy/projects/' +
      s.projectId +
      '/library?workspaceId=' +
      s.workspaceId +
      '#auto-select',
  )
  const get = (id: string) => lib.getByTestId(id)
  await get('upload-book-id').fill(bookId)
  const marker = join(dir, 'qa-flip.mp4')
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=magenta:size=480x640:rate=30:duration=10',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-pix_fmt',
      'yuv420p',
      marker,
    ],
    { timeout: 15000 },
  )
  const start = s.platform.holdEvents.length
  await waitForCompare(lib, () => get('library-file-input').setInputFiles(marker))
  await get('compare-category').selectOption('flip')
  await waitForUpload(lib)
  const versions = new Set(s.platform.holdEvents.slice(start).map((e) => e.versionId))
  expect(versions.size).toBe(1)
  await get('library-item').getByRole('button', { name: '填入选镜条件' }).click()
  await waitForPrepare(lib)
  await expect(get('job-shot')).toContainText('qa-flip.mp4')
  await get('job-commit').click()
  await expect(get('job-card')).toHaveAttribute('data-status', 'committed')
  await get('job-card').screenshot({ path: join(dir, 'commit-shot.png') })
  await lib.close()
  const readStart = s.platform.readGrants.length
  return () => s.platform.readGrants.slice(readStart).filter((e) => versions.has(e.versionId)).length
}

async function save(p: Page, category: string, revision: number) {
  const by = (id: string) => p.getByTestId(id)
  await by('book-studio-category-select').selectOption(category)
  await by('book-studio-save-draft').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', String(revision))
  await p.reload()
  await expect(by('book-studio-category-select')).toHaveValue(category)
  await expect(by('book-studio-script-input')).toHaveValue(script)
}

function markerFrames(path: string) {
  const rgb = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-threads',
      '1',
      '-i',
      path,
      '-vf',
      'scale=18:32',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-',
    ],
    { timeout: 35000 },
  )
  expect(rgb.length).toBe(252 * 1728)
  const frames = []
  for (let i = 0; i < 252; i++) {
    let n = 0
    for (let j = i * 1728; j < (i + 1) * 1728; j += 3)
      if (rgb[j]! > 190 && rgb[j + 1]! < 80 && rgb[j + 2]! > 190) n++
    if (n > 25) frames.push(i)
  }
  return frames
}

async function create(p: Page, batch: boolean) {
  const by = (id: string) => p.getByTestId(id)
  await by('creation-mode-pick').click()
  await by('creation-style-STY-02').locator('input').check()
  await by('creation-sound-profile').selectOption('off')
  await by('creation-plan').click()
  await expect(by('creation-plan-request')).toContainText('"soundProfile":"off"')
  if (batch) {
    await by('creation-batch-add').click()
    await by('creation-batch-enroll').uncheck()
    await by('creation-batch-submit').click()
    await expect(by('creation-batch-summary')).toHaveAttribute('data-status', 'completed', {
      timeout: 100000,
    })
  } else await by('creation-submit').click()
  const card = p.locator('[data-testid="book-studio-export"][data-revision="' + (batch ? 3 : 2) + '"]')
  await expect(card).toHaveCount(1, { timeout: 100000 })
  const url = await card.getByTestId('book-studio-film').getAttribute('src')
  expect(new URL(url!).hostname).toBe('127.0.0.1')
  const bytes = await downloadBytes(url!)
  const hash = createHash('sha256').update(bytes).digest('hex')
  expect(hash).toBe(await card.getAttribute('data-sha256'))
  const path = join(dir, batch ? 'pages.mp4' : 'after.mp4')
  writeFileSync(path, bytes)
  const frames = markerFrames(path)
  expect(frames).toEqual(batch ? [] : Array.from({ length: 72 }, (_, i) => 180 + i))
  await p.reload()
  await expect(card).toHaveAttribute('data-sha256', hash)
  await card.screenshot({ path: join(dir, batch ? 'pages-card.png' : 'mixed-card.png') })
  return { hash, frames }
}

test('CY-002 同稿实拍单次改纯书页批量，刷新后原片留存且新请求不继承选镜', { timeout: 260000 }, async (t) => {
  mkdirSync(dir, { recursive: true })
  const s = await startStudioWebServices()
  t.after(() => s.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' })
  const p = await ctx.newPage()
  const blocked: string[] = []
  await blockExternal(p, s.webBase, blocked, s.allowedOrigins)
  const requests: Record<string, unknown>[] = []
  p.on('request', (req) => {
    if (req.method() === 'POST' && /\/creation(?:\/(?:plan|batch))?$/u.test(new URL(req.url()).pathname)) {
      const body = req.postDataJSON() as { items?: Record<string, unknown>[] }
      requests.push(body.items?.[0] ?? body)
    }
  })
  await openStudio(p, s)
  await uploadPdf(p)
  const by = (id: string) => p.getByTestId(id)
  await by('book-studio-generate-ideas').click()
  await by('book-studio-idea').first().getByTestId('book-studio-select-idea').click()
  await by('book-studio-script-input').fill(script)
  await save(p, 'mixed', 1)
  await uploadAudio(p)
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '2')
  const reads = await approve(p, s)
  const mixed = await create(p, false)
  const grants = reads()
  expect(grants).toBeGreaterThan(0)
  await save(p, 'pages', 3)
  const pages = await create(p, true)
  expect(reads()).toBe(grants)
  expect(requests.map((r) => r.footageProjectId)).toEqual([s.projectId, s.projectId, undefined, undefined])
  await expect(by('book-studio-export')).toHaveCount(2)
  await expect(by('creation-batch-run-item')).toHaveAttribute('data-attempts', '1')
  await expect(by('book-studio-script-input')).toHaveValue(script)
  expect(blocked).toEqual([])
  writeFileSync(
    join(dir, 'web-proof.json'),
    JSON.stringify({ requests, mixed, pages, grants, blocked: blocked.length }, null, 2),
  )
})
