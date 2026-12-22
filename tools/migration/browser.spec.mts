import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test, expect } from '@playwright/test'
import { output } from './contracts.mts'

const url = (file: string) => pathToFileURL(resolve(file)).href

test('离线验收报告按编号和待定状态筛选，展示行为样例', async ({ page }) => {
  await page.goto(url(`${output}/index.html`))
  const rows = page.locator('tbody tr:visible')
  await expect(rows).toHaveCount(78)
  await page.getByLabel('状态').selectOption('pending')
  await expect(rows).toHaveCount(4)
  await expect(rows.first()).toContainText('CY-017')
  await page.getByLabel('状态').selectOption('')
  await page.getByLabel('搜索').fill('jm-005')
  await expect(rows).toHaveCount(1)
  await rows.locator('summary').click()
  await expect(rows.locator('details')).toContainText('整句分段')
  await rows.locator('summary').click()
  await page.getByLabel('搜索').clear()
  await page.getByLabel('搜索').blur()
  await expect(rows).toHaveCount(78)
  await page.screenshot({ path: `${output}/report.png` })
})

// 样片顶部每帧只有一个白色标记。直接解码下载文件，检查它所在的位置。
function expectFrame(content: Buffer, index: number) {
  expect(content.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect([content.readUInt32BE(16), content.readUInt32BE(20)]).toEqual([480, 270])
  const pixels = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'],
    { input: content, timeout: 3000 },
  )
  for (let slot = 0; slot < 8; slot++) {
    const intensity = pixels[12 * 480 + slot * 60 + 30]
    const check = expect(intensity, `第 ${index} 帧，标记位置 ${slot}`)
    if (slot === index) check.toBeGreaterThan(220)
    else check.toBeLessThan(35)
  }
}

test('本地播放器按时间定位，逐张核验 7 帧 PNG 画面并仅保留最近六张', async ({ page }, info) => {
  const clip = info.outputPath('sample.webm')
  const markers = Array.from(
    { length: 8 },
    (_, i) => `drawbox=x=${i * 60 + 4}:y=4:w=52:h=16:color=white:t=fill:enable='eq(n,${i})'`,
  )
  execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=480x270:rate=4:duration=2',
      '-vf',
      ['drawbox=x=0:y=0:w=480:h=24:color=black:t=fill', ...markers].join(','),
      '-threads',
      '2',
      '-c:v',
      'libvpx',
      clip,
    ],
    { timeout: 8000 },
  )
  await page.goto(url('devices/media/player.html'))
  const capture = page.getByRole('button', { name: '截取当前帧' })
  await expect(capture).toBeDisabled()
  await page.locator('input[type=file]').setInputFiles(clip)
  await expect(capture).toBeEnabled()
  const shots = page.locator('#shots img')
  for (let i = 1; i <= 7; i++) {
    const time = i / 4
    await page.locator('video').evaluate((video: HTMLVideoElement, time) => {
      return new Promise<void>((resolve) => {
        video.addEventListener('seeked', () => resolve(), { once: true })
        video.currentTime = time
      })
    }, time)
    await expect(capture).toBeEnabled()
    await capture.click()
    await expect(shots.first()).toHaveAttribute('alt', `${time.toFixed(2)} 秒截图`)
    const download = page.waitForEvent('download')
    await shots.first().click()
    const png = await download
    expect(png.suggestedFilename()).toBe(`frame-${time.toFixed(2)}.png`)
    expectFrame(readFileSync(await png.path()), i)
  }
  await expect(shots).toHaveCount(6)
  await expect(shots.last()).toHaveAttribute('alt', '0.50 秒截图')
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${output}/player.png` })
})
