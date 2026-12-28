import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test, expect, type BrowserContext } from '@playwright/test'
import { output, type Row } from './contracts.mts'

const denied = new WeakMap<BrowserContext, string[]>()
test.beforeEach(async ({ context }) => {
  const events: string[] = []
  denied.set(context, events)
  await context.route(/^https?:/i, (route) => {
    events.push(new URL(route.request().url()).hostname)
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/^wss?:/i, async (socket) => {
    events.push(new URL(socket.url()).hostname)
    await socket.close()
  })
})
test.afterEach(({ context }, info) => {
  expect(denied.get(context)).toEqual(info.title.startsWith('@network ') ? ['fixture.invalid'] : [])
})

const url = (file: string) => pathToFileURL(resolve(file)).href

test('离线验收报告按编号和待定状态筛选，展示行为样例', async ({ page }) => {
  await page.goto(url(`${output}/index.html`))
  const rows = page.locator('tbody tr:visible')
  await expect(rows).toHaveCount(78)
  const { rows: results } = JSON.parse(readFileSync(`${output}/results.json`, 'utf8')) as { rows: Row[] }
  const blocked = results.filter((row) => row.state === 'blocked')
  await page.getByLabel('状态').selectOption('blocked')
  await expect(rows).toHaveCount(blocked.length)
  for (const row of blocked) {
    await expect(rows.filter({ hasText: row.id })).toContainText('未回放，待授权')
  }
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
function expectFrames(frames: Buffer[]) {
  for (const content of frames) {
    expect(content.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect([content.readUInt32BE(16), content.readUInt32BE(20)]).toEqual([480, 270])
  }
  const pixels = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      '-i',
      'pipe:0',
      '-fps_mode',
      'passthrough',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { input: Buffer.concat(frames), timeout: 3000, maxBuffer: 2 * 1024 * 1024 },
  )
  const size = 480 * 270
  expect(pixels.length).toBe(size * frames.length)
  for (const offset of frames.keys()) {
    const index = offset + 1
    for (let slot = 0; slot < 8; slot++) {
      const intensity = pixels[offset * size + 12 * 480 + slot * 60 + 30]
      const check = expect(intensity, `第 ${index} 帧，标记位置 ${slot}`)
      if (slot === index) check.toBeGreaterThan(220)
      else check.toBeLessThan(35)
    }
  }
}

test('@player 本地播放器按时间定位，逐张核验 7 帧 PNG 画面并仅保留最近六张', async ({ page }, info) => {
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
  const frames: Buffer[] = []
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
    frames.push(readFileSync(await png.path()))
  }
  expectFrames(frames)
  await expect(shots).toHaveCount(6)
  await expect(shots.last()).toHaveAttribute('alt', '0.50 秒截图')
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${output}/player.png` })
})

test('@network 运行时拦截未授权网页请求，保留本地页面访问', async ({ page }) => {
  await page.setContent('<p>offline fixture</p>')
  const response = await page.evaluate(async () =>
    fetch('https://fixture.invalid/model').then(
      () => true,
      () => false,
    ),
  )
  expect(response).toBe(false)
  expect(denied.get(page.context())).toEqual(['fixture.invalid'])
})

test('合成取帧通过时标明 CY-007 剩余范围', async ({ page }) => {
  const { render } = await import('./report.mts')
  const { catalog } = await import('./contracts.mts')
  const task = catalog().find((t) => t.id === 'CY-007')!
  const sample = {
    scope: 'frame',
    name: '合成样例 · 仅取帧通过',
    input: 0,
    expected: 0,
    behavior: '取帧',
    kind: 'adjusted' as const,
    basis: '合成验证',
  }
  await page.setContent(
    render(
      [{ ...task, count: 1, source: undefined, state: 'partial', missing: ['annotation', 'revision'] }],
      { tree: '合成测试', counts: {} },
      new Date().toISOString(),
      { 'CY-007': [sample] },
    ),
  )
  await page.getByLabel('状态').selectOption('partial')
  await page.locator('summary').click()
  await expect(page.locator('tbody tr:visible')).toHaveCount(1)
  await expect(page.locator('.partial')).toContainText('缺批注、改片')
  await page.screenshot({ path: output + '/partial.png', clip: { x: 0, y: 0, width: 1160, height: 650 } })
})
