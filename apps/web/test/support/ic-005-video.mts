import { parseCanvas, asRecord } from '../../lib/canvas-archive-wire.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { directorServices, owner, create } from './ic-005-services.mts'
import { openProject } from './ic-005-migration.mts'
import { root } from './identity-fixtures.mts'
const dir = resolve(root, '.cache/ic-005/videos')

async function exportMovie(page: Page, id: string, width: number, height: number, fps: number) {
  const panel = page.getByTestId('director-movie')
  const button = panel.getByRole('button', { name: '导出 MP4' })
  await expect(panel).toContainText(width + ' × ' + height)
  await button.click()
  const link = panel.getByRole('link', { name: '下载 MP4' })
  await expect(link).toBeVisible({ timeout: 45000 })
  const downloaded = page.waitForEvent('download')
  await link.click()
  const file = resolve(dir, id + '.mp4')
  await (await downloaded).saveAs(file)
  const options = { encoding: 'utf8' as const, timeout: 20000 }
  const result = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-count_frames',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,nb_read_frames,r_frame_rate,duration',
      '-of',
      'default=noprint_wrappers=1',
      file,
    ],
    options,
  )
  for (const value of [
    'width=' + width,
    'height=' + height,
    'nb_read_frames=' + fps,
    'r_frame_rate=' + fps + '/1',
    'duration=1.000000',
  ])
    assert.ok(result.split('\n').includes(value), result)
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-'], options)
  return file
}

test('IC-DIR-VIDEO 正式画布导出、双击回写、刷新仍有可解码的原片和来源', { timeout: 135000 }, async (t) => {
  await mkdir(dir, { recursive: true })
  const services = await directorServices()
  t.after(() => services.close())
  const user = await owner(services.apiBase, 'dirvideo')
  const canvas = await create(user, '分镜画布', false)
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const page = await openProject(browser, services.webBase, user, '分镜画布')
  page.setDefaultTimeout(8000)
  await page.getByTestId('canvas-director-new').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
  await page.getByLabel('时长（秒）').fill('1')
  await page.getByRole('button', { name: '设置时长' }).click()
  await page.getByLabel('分镜播放头').fill('30')
  await page.getByLabel('关键帧位置X').fill('1.8')
  await page.getByRole('button', { name: '添加关键帧' }).click()
  const path = await exportMovie(page, 'wide', 1280, 720, 24)
  await page.getByRole('button', { name: '写回视频节点' }).evaluate((n) => {
    ;(n as HTMLButtonElement).click()
    ;(n as HTMLButtonElement).click()
  })
  await expect(page.getByTestId('director-movie')).toContainText('已写回')
  await page.getByTestId('director-close').click()
  await page.reload()
  await page.getByTestId('canvas-item').filter({ hasText: '分镜画布' }).click()
  await checkReopened(page, path)
  const response = await fetch(user.base + '/' + canvas.id, { headers: user.headers })
  const stored = parseCanvas(asRecord(await response.json())?.canvas)
  assert.ok(stored)
  const films = stored.document.nodes.filter((n) => n.type === 'video')
  assert.equal(films.length, 2)
  assert.notEqual(films[0]!.metadata.sourceDirectorRevision, films[1]!.metadata.sourceDirectorRevision)
  for (const n of films)
    assert.ok(stored.document.edges.some((e) => e.fromNodeId === 'director-1' && e.toNodeId === n.id))
})

async function checkMoreFormats(page: Page) {
  const panel = page.getByTestId('director-movie')
  const write = panel.getByRole('button', { name: '写回视频节点' })
  await panel.getByLabel('分辨率').selectOption('1080')
  await panel.getByLabel('输出画幅').selectOption('9:16')
  await panel.getByLabel('帧率').selectOption('30')
  await exportMovie(page, 'vertical', 1080, 1920, 30)
  await page.getByTestId('camera-fov').fill('52')
  await write.click()
  await expect(panel).toContainText('工程已变化')
  await panel.getByLabel('分辨率').selectOption('720')
  await panel.getByLabel('输出画幅').selectOption('custom')
  await panel.getByLabel('宽比').fill('4')
  await panel.getByLabel('高比').fill('3')
  await exportMovie(page, 'custom', 960, 720, 30)
  await write.click()
  await expect(panel).toContainText('已写回')
}

async function checkReopened(page: Page, path: string) {
  const movie = page.getByTestId('director-movie-node')
  await expect(movie).toHaveCount(1)
  await expect.poll(() => movie.locator('video').evaluate((n) => (n as HTMLVideoElement).duration)).toBe(1)
  await movie.screenshot({ path: resolve(dir, 'reopened.png') })
  const dl = page.waitForEvent('download')
  await movie.getByRole('link').click()
  const copy = resolve(dir, 'copy.mp4')
  await (await dl).saveAs(copy)
  assert.deepEqual(await readFile(path), await readFile(copy))
  await page.getByTestId('canvas-director-director-1').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
  await checkMoreFormats(page)
  await checkEmptyMovie(page)
  await page.getByTestId('director-close').click()
  await expect(movie).toHaveCount(2)
  const downloadAgain = page.waitForEvent('download')
  await movie.first().getByRole('link').click()
  await (await downloadAgain).saveAs(copy)
  assert.deepEqual(await readFile(path), await readFile(copy))
}

async function checkEmptyMovie(page: Page) {
  const panel = page.getByTestId('director-movie')
  const previous = await panel.getByRole('link').getAttribute('href')
  assert.ok(previous)
  await page.evaluate(() => {
    window.Blob = class extends Blob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(options?.type === 'video/mp4' ? [] : parts, options)
      }
    }
  })
  await panel.getByRole('button', { name: '导出 MP4' }).click()
  await expect(panel).toContainText('视频为空', { timeout: 30000 })
  await expect(panel).not.toContainText('导出完成')
  await expect(panel.getByRole('link')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '写回视频节点' })).toHaveCount(0)
  assert.equal(
    await page.evaluate(
      (url) =>
        fetch(url).then(
          () => true,
          () => false,
        ),
      previous,
    ),
    false,
  )
}
