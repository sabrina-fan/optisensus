import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Download, type Page } from '@playwright/test'
import type { HistoryKind } from '../lib/generation-history-client.ts'
import { base, fixture } from './ic-generation-history-routes.mts'
import { prepareHarness, grantPayload, deferred } from './ui-project-video-foundation-fixtures.mts'
import { setupHarness } from './ui-project-video-foundation-harness.mts'

test.beforeAll(() => prepareHarness())

function sample(kind: HistoryKind) {
  const names = kind === 'image' ? ['cfr25-frame-18.png', 'cfr25-frame-19.png'] : ['cuts.mp4', 'cfr25.mp4']
  const bytes = names.map((name) => readFileSync('public/ic-013/fixtures/' + name))
  const files = ['青山', '溪水', '海岸'].map((name, index) => ({
    assetId: 'asset-' + index,
    versionId: 'version-' + index,
    fileName: name + (kind === 'image' ? '.png' : '.mp4'),
    byteSize: bytes[index % 2]!.length,
    contentType: kind === 'image' ? 'image/png' : 'video/mp4',
  }))
  const item = {
    mine: false,
    version: 2,
    createdAt: '2026-12-27T10:00:00Z',
    state: 'succeeded',
    trashedAt: null,
    reviewAfter: null,
    protectedReason: null,
  }
  const items = [
    { ...item, id: 'first', model: '项目成员作品', outputs: files.slice(0, 2) },
    { ...item, id: 'second', model: '已引用作品', protectedReason: 'referenced', outputs: files.slice(2) },
    { ...item, id: 'pending', model: '待核', state: 'pending', protectedReason: 'pending', outputs: [] },
  ]
  return { bytes, files, items }
}

function corruptGrant(grant: ReturnType<typeof grantPayload>['grant'], invalid: string) {
  if (invalid === '过期') grant.expiresAt = '2000-01-01T00:00:00Z'
  if (invalid === '旧版本') grant.versionId = 'old-version'
  if (invalid === '不安全地址') grant.url = 'data:text/plain,wrong'
}

function fileIndex(files: ReturnType<typeof sample>['files'], url: URL) {
  return files.findIndex(
    (file) =>
      url.pathname ===
      base.replace(
        '/generation-history',
        '/assets/' + file.assetId + '/versions/' + file.versionId + '/read-grants',
      ),
  )
}

async function openBatch(page: Page, kind: HistoryKind) {
  const { state, historyRoute } = fixture(kind)
  const { bytes, files, items } = sample(kind)
  const saved: Download[] = []
  const events: string[] = []
  const gate = deferred()
  const started = deferred()
  const control = { hold: -1, bad: -1, invalid: '' }
  page.on('download', (download) => saved.push(download))
  const traffic = await setupHarness(
    page,
    {
      historyRoute: (route, url) => {
        if (url.pathname === base && route.request().method() === 'GET') {
          expect(url.searchParams.get('kind')).toBe(kind)
          return route.fulfill({ json: { status: 'ok', canManage: false, items, nextCursor: null } })
        }
        return historyRoute(route, url)
      },
      readGrant: ({ url, body }) => {
        const index = fileIndex(files, url)
        expect(body).toEqual({ purpose: 'transfer' })
        expect(index).toBeGreaterThanOrEqual(0)
        events.push('grant' + index)
        const payload = grantPayload({
          purpose: index === control.bad ? 'preview' : 'transfer',
          versionId: files[index]!.versionId,
          url: '/batch/' + index,
        })
        if (index === 1) corruptGrant(payload.grant, control.invalid)
        return payload
      },
    },
    kind,
  )
  await page.route('**/batch/*', async (route) => {
    const index = Number(route.request().url().split('/').at(-1))
    events.push('media' + index)
    if (index === control.hold) {
      started.resolve()
      await gate.promise
    }
    const failure = index === 1 ? control.invalid : ''
    const body = failure === '长度' ? Buffer.alloc(3) : bytes[index % 2]!
    await route.fulfill({
      body,
      contentType: failure === '媒体类型' ? 'text/plain' : files[index]!.contentType,
    })
  })
  const panel = page.getByRole('region', { name: '项目生成历史' })
  await expect(panel).toContainText('项目成员作品')
  const mode = panel.getByRole('button', { name: '批量下载', exact: true })
  await expect(mode).toBeVisible()
  await mode.click()
  const start = panel.getByRole('button', { name: /下载所选/u })
  return { state, panel, traffic, events, control, gate, started, files, bytes, saved, start }
}

for (const kind of ['image', 'video'] as const) {
  test(kind + ' 多选跨记录多文件，串行逐件授权且双击不重复', async ({ page }) => {
    const { panel, start, traffic, events, control, gate, started, files, bytes, saved, state } =
      await openBatch(page, kind)
    await expect(start).toBeDisabled()
    await expect(panel).not.toContainText(/仅我隐藏|回收站|移至回收站/u)
    for (const file of files) await panel.getByRole('checkbox', { name: '下载 ' + file.fileName }).check()
    await page.setViewportSize({ width: 390, height: 950 })
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await panel.screenshot({ path: '../../.cache/ghbatch9/' + kind + '.png' })
    control.hold = 0
    await start.evaluate((button) => {
      const target = button as HTMLButtonElement
      target.click()
      target.click()
    })
    await started.promise
    expect(events).toEqual(['grant0', 'media0'])
    await expect(start).toBeDisabled()
    gate.resolve()
    await expect.poll(() => saved.length).toBe(3)
    await expect(panel).toContainText('已发起下载 3 项')
    expect(events).toEqual(['grant0', 'media0', 'grant1', 'media1', 'grant2', 'media2'])
    for (const [index, file] of files.entries()) {
      const download = saved.find((d) => d.suggestedFilename() === file.fileName)!
      const actual = readFileSync(await download.path())
      expect(actual.equals(bytes[index % 2]!)).toBe(true)
      console.log(file.fileName, actual.length, createHash('sha256').update(actual).digest('hex'))
    }
    expect(state.posts).toEqual([])
    expect(traffic.submits).toEqual([])
    expect(traffic.blocked).toEqual([])
  })
}

test('部分失败只保留未完成项，手动继续不重复下载成功项', async ({ page }) => {
  const { panel, start, events, control, saved, files, traffic } = await openBatch(page, 'image')
  control.bad = 1
  await panel.getByText('全选本页文件').click()
  await start.click()
  await expect(panel).toContainText('已发起下载 1 项，未完成 2 项')
  await expect(panel.getByRole('checkbox', { name: '下载 青山.png' })).not.toBeChecked()
  await expect(panel.getByRole('checkbox', { name: '下载 溪水.png' })).toBeChecked()
  await expect(panel.getByRole('checkbox', { name: '下载 海岸.png' })).toBeChecked()
  expect(events).toEqual(['grant0', 'media0', 'grant1'])
  await panel.screenshot({ path: '../../.cache/ghbatch9/partial.png' })
  control.bad = -1
  await start.click()
  await expect.poll(() => saved.map((d) => d.suggestedFilename())).toEqual(files.map((f) => f.fileName))
  expect(events).toEqual(['grant0', 'media0', 'grant1', 'grant1', 'media1', 'grant2', 'media2'])
  await expect(start).toBeDisabled()
  await panel.getByText('退出多选').click()
  await expect(panel.getByRole('checkbox')).toHaveCount(0)
  expect(traffic.submits).toEqual([])
})

for (const invalid of ['过期', '旧版本', '不安全地址', '长度', '媒体类型']) {
  test('逐件校验失败立即停止后续授权 · ' + invalid, async ({ page }) => {
    const { panel, start, events, control, saved, traffic } = await openBatch(page, 'video')
    control.invalid = invalid
    await panel.getByText('全选本页文件').click()
    await start.click()
    await expect(panel).toContainText('已发起下载 1 项，未完成 2 项')
    await expect.poll(() => saved.map((d) => d.suggestedFilename())).toEqual(['青山.mp4'])
    const fetched = ['长度', '媒体类型'].includes(invalid)
    expect(events).toEqual(['grant0', 'media0', 'grant1', ...(fetched ? ['media1'] : [])])
    expect(traffic.submits).toEqual([])
    expect(traffic.blocked).toEqual([])
  })
}

for (const condition of ['切号', '撤权']) {
  test('第二件取回后' + condition + '立即阻断落盘与后续授权', async ({ page }) => {
    const { panel, start, events, control, saved, state, started, gate, traffic } = await openBatch(
      page,
      'video',
    )
    control.hold = 1
    await panel.getByText('全选本页文件').click()
    await start.click()
    await started.promise
    if (condition === '切号') state.user = 'account-b'
    else state.visibilityDenied = true
    gate.resolve()
    await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
    await expect(panel).toHaveCount(0)
    expect(events).toEqual(['grant0', 'media0', 'grant1', 'media1'])
    expect(saved.map((d) => d.suggestedFilename())).toEqual(['青山.mp4'])
    expect(state.posts).toEqual([])
    expect(traffic.submits).toEqual([])
  })
}

test('只下载两件指定文件，不因选择同事成果获得隐藏和回收操作', async ({ page }) => {
  const { panel, start, saved, events, state } = await openBatch(page, 'image')
  await panel.getByRole('checkbox', { name: '下载 青山.png' }).check()
  await panel.getByRole('checkbox', { name: '下载 海岸.png' }).check()
  await start.click()
  await expect.poll(() => saved.map((d) => d.suggestedFilename())).toEqual(['青山.png', '海岸.png'])
  expect(events).toEqual(['grant0', 'media0', 'grant2', 'media2'])
  await panel.getByText('退出多选').click()
  await expect(panel.getByRole('checkbox')).toHaveCount(0)
  await panel.getByText('我隐藏的').click()
  await expect(panel.getByRole('button', { name: '批量下载' })).toHaveCount(0)
  expect(state.posts).toEqual([])
})

test('多文件逐项下载，十二张合成图均交给浏览器', async ({ page }) => {
  const { historyRoute } = fixture('image')
  const { files, bytes, items } = sample('image')
  const rows = Array.from({ length: 12 }, (_, i) => ({
    ...items[0]!,
    id: 'batch-' + i,
    outputs: [
      { ...files[0]!, fileName: '原图-' + i + '.png', assetId: 'asset-' + i, versionId: 'version-' + i },
    ],
  }))
  const downloads: Download[] = []
  page.on('download', (entry) => downloads.push(entry))
  const traffic = await setupHarness(
    page,
    {
      historyRoute: (route, url) =>
        url.pathname === base
          ? route.fulfill({ json: { status: 'ok', canManage: false, items: rows, nextCursor: null } })
          : historyRoute(route, url),
      readGrant: ({ url }) =>
        grantPayload({
          purpose: 'transfer',
          versionId: url.pathname.split('/').at(-2)!,
          url: '/batch/image',
        }),
    },
    'image',
  )
  await page.route('**/batch/image', (route) => route.fulfill({ body: bytes[0]!, contentType: 'image/png' }))
  const panel = page.getByRole('region', { name: '项目生成历史' })
  await panel.getByText('批量下载').click()
  await panel.getByText('全选本页文件').click()
  await panel.getByRole('button', { name: /下载所选/u }).click()
  await expect(panel).toContainText('已发起下载 12 项')
  await expect.poll(() => downloads.length).toBe(12)
  expect(new Set(downloads.map((d) => d.suggestedFilename())).size).toBe(12)
  for (const download of downloads) expect(readFileSync(await download.path()).equals(bytes[0]!)).toBe(true)
  expect(traffic.readGrants).toHaveLength(12)
  expect(traffic.blocked).toEqual([])
})

test('媒体返回前授权过期，落盘前再次核对并停止', async ({ page }) => {
  const { panel, start, events, control, gate, started, saved } = await openBatch(page, 'image')
  control.hold = 1
  await panel.getByText('全选本页文件').click()
  await start.click()
  await started.promise
  await page.clock.setFixedTime(new Date('2099-01-01T00:00:01Z'))
  gate.resolve()
  await expect(panel).toContainText('已发起下载 1 项，未完成 2 项')
  expect(events).toEqual(['grant0', 'media0', 'grant1', 'media1'])
  expect(saved.map((d) => d.suggestedFilename())).toEqual(['青山.png'])
})

test('取回第一个文件期间项目回收，未落盘且下一件不再授权', async ({ page }) => {
  const { panel, start, events, control, gate, started, saved } = await openBatch(page, 'video')
  control.hold = 0
  await panel.getByText('全选本页文件').click()
  await start.click()
  await started.promise
  await page.route('**/generation-history/visibility', (route) =>
    route.fulfill({ json: { status: 'ok', excludedIds: ['first'] } }),
  )
  gate.resolve()
  await expect(panel).toContainText('已发起下载 0 项，未完成 3 项')
  await expect(panel).toContainText('记录已变化')
  await expect(panel).toContainText('已引用作品')
  await expect(panel).not.toContainText('项目成员作品')
  expect(saved).toHaveLength(0)
  expect(events).toEqual(['grant0', 'media0'])
})
