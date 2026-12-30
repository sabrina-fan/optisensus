import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { prepareHarness, deferred, succeededTask } from './ui-project-video-foundation-fixtures.mts'
import { storedTasks, seedTasks, setupHarness, setScope } from './ui-project-video-foundation-harness.mts'
import { open, id, base, fixture } from './ic-generation-history-routes.mts'

test.beforeAll(() => prepareHarness())
for (const kind of ['image', 'video'] as const) {
  test(kind + ' 旧稿重开与项目历史一致，原键不重投', async ({ page }) => {
    const { state, panel, local, traffic } = await open(page, kind)
    await expect(local).toHaveCount(1)
    await expect(panel).toContainText('同事成果')
    await expect(panel).not.toContainText(/同事私密提示|他人原键|私密账单/u)
    await panel.getByRole('checkbox', { name: /本人新版/u }).check()
    state.lag = true
    await panel.getByRole('button', { name: '仅我隐藏' }).evaluate((b) => {
      ;(b as HTMLButtonElement).click()
      ;(b as HTMLButtonElement).click()
    })
    await expect(panel).toContainText('同事成果')
    await expect(local).toHaveCount(0)
    await expect(panel).not.toContainText('本人新版')
    expect(state.posts).toEqual([{ kind, action: 'hide', items: [{ id, version: 1 }] }])
    await page.reload()
    await expect(panel).toContainText('同事成果')
    await expect(local).toHaveCount(0)
    if (kind === 'image') {
      await expect(page.getByTestId('image-task-item')).toHaveText(/待核旧单/u)
      const receipts = page.locator('details').filter({ hasText: '我的其他用量回执' })
      await receipts.locator('summary').click()
      await expect(receipts).toContainText('123')
      await expect(receipts).not.toContainText('旧稿仅本人')
    } else {
      expect(await storedTasks(page, 'ws-a', 'p-a')).toHaveLength(1)
      await expect(page.getByText(/我的视频账单 · 最近 1 笔/u)).toBeVisible()
      await expect(page.getByRole('button', { name: '查询原单' })).toBeVisible()
    }
    await panel.getByText('我隐藏的', { exact: true }).click()
    await panel.getByRole('checkbox', { name: /本人新版/u }).check()
    await panel.getByRole('button', { name: '恢复显示' }).click()
    await expect(local).toHaveCount(1)
    expect(state.posts.at(-1)).toEqual({ kind, action: 'unhide', items: [{ id, version: 2 }] })
    expect(traffic.submits).toEqual([])
    expect(traffic.blocked).toEqual([])
  })
}

for (const kind of ['image', 'video'] as const) {
  test(kind + ' 逐件授权核对版本、用途及下载内容', async ({ page }) => {
    const { state, panel, traffic, output, bytes } = await open(page, kind)
    const button = panel.getByRole('button', { name: '下载 ' + output.fileName }).first()
    let reads = 0
    page.on('request', (req) => {
      if (req.url().endsWith('/media/new')) reads++
    })
    state.wrong = true
    await button.click()
    await expect(panel).toContainText('下载失败')
    state.wrong = false
    state.staleVersion = true
    await button.click()
    await expect.poll(() => traffic.readGrants.length).toBe(2)
    await expect(button).toBeEnabled()
    expect(reads).toBe(0)
    expect(traffic.downloads).toBe(0)
    state.staleVersion = false
    const saving = page.waitForEvent('download')
    await button.click()
    const saved = await saving
    expect(saved.suggestedFilename()).toBe(output.fileName)
    const actual = readFileSync(await saved.path())
    expect(actual.equals(bytes)).toBe(true)
    console.log(
      kind,
      '下载内容与合成源文件逐字节一致',
      actual.length,
      createHash('sha256').update(actual).digest('hex'),
    )
    expect(reads).toBe(1)
    expect(traffic.readGrants).toHaveLength(3)
    for (const call of traffic.readGrants) {
      expect(call.url.pathname).toBe(
        base.replace('/generation-history', '/assets/asset/versions/new-version/read-grants'),
      )
      expect(call.body).toEqual({ purpose: 'transfer' })
    }
    expect(traffic.submits).toEqual([])
    expect(traffic.blocked).toEqual([])
  })
  test(kind + ' 成员仅操作本人，翻页与撤权清屏', async ({ page }) => {
    const { state, panel, local, traffic } = await open(page, kind)
    state.manage = false
    await panel.getByText('刷新历史').click()
    await expect(panel).toContainText('同事成果')
    await expect(panel).not.toContainText('项目回收站')
    await expect(panel.getByRole('checkbox', { name: /同事成果|引用图|待核模型/u })).toHaveCount(0)
    await panel.getByRole('checkbox', { name: /本人新版/u }).check()
    await expect(panel).not.toContainText('移至回收站')
    await panel.getByText('下一页').click()
    await expect(panel).toContainText('第二页')
    await panel.getByText('回到首页').click()
    await expect(local).toHaveCount(1)
    state.visibilityDenied = true
    await panel.getByText('刷新历史').click()
    await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
    await expect(local).toHaveCount(0)
    await expect(panel).toHaveCount(0)
    expect(state.posts).toEqual([])
    expect(traffic.submits).toEqual([])
  })
  test(kind + ' 管理员回收优先于个人隐藏，保护期满仍可恢复', async ({ page }) => {
    const { panel, state, local } = await open(page, kind)
    state.hidden = true
    await panel.getByText('我隐藏的').click()
    await panel.getByRole('checkbox', { name: /本人新版/u }).check()
    page.once('dialog', (dialog) => void dialog.accept())
    await panel.getByText('移至回收站').click()
    await expect(panel).toContainText('本页暂无记录')
    await panel.getByText('项目回收站').click()
    await expect(panel).toContainText('保护期 30 天')
    await expect(panel).toContainText('保护期已满 · 待核')
    if (kind === 'image') await panel.screenshot({ path: '../../.cache/ghweb9/trash.png' })
    await expect(panel).not.toContainText('永久删除')
    await panel.getByRole('checkbox', { name: /本人新版/u }).check()
    await panel.getByText('恢复到项目').click()
    await expect(panel).toContainText('本页暂无记录')
    await panel.getByText('项目记录').click()
    await expect(panel).toContainText('同事成果')
    await expect(panel).not.toContainText('本人新版')
    await expect(local).toHaveCount(0)
    await panel.getByText('我隐藏的').click()
    await expect(panel).toContainText('本人新版')
    expect(state.posts).toEqual([
      { kind, action: 'trash', items: [{ id, version: 1 }] },
      { kind, action: 'restore', items: [{ id, version: 2 }] },
    ])
  })
}

test('批量版本冲突不补投，刷新只按新版选择，窄屏无横滚', async ({ page }) => {
  const { state, panel, traffic } = await open(page, 'video')
  state.conflict = true
  await panel.getByText('全选本页可操作项').click()
  await expect(panel).toContainText('已选 2')
  await expect(panel).not.toContainText('仅我隐藏')
  state.version = 8
  page.on('dialog', (dialog) => void dialog.accept())
  await panel.getByText('移至回收站').click()
  await expect(panel).toContainText('记录已变化')
  await expect(panel).toContainText('已选 0')
  expect(state.posts).toEqual([
    {
      kind: 'video',
      action: 'trash',
      items: [
        { id, version: 1 },
        { id: 'peer', version: 1 },
      ],
    },
  ])
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 960 })
    await panel.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      1,
    )
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await panel.getByRole('checkbox', { name: /本人新版/u }).check()
  await panel.screenshot({ path: '../../.cache/ghweb9/video.png' })
  state.conflict = false
  await panel.getByText('仅我隐藏').click()
  await expect(panel).toContainText('已更新')
  expect(state.posts.at(-1)).toEqual({ kind: 'video', action: 'hide', items: [{ id, version: 8 }] })
  expect(traffic.submits).toEqual([])
})

test('切号时清空，迟到列表不回填，畸形响应不放行缓存', async ({ page }) => {
  const { state, panel, local, traffic } = await open(page, 'image')
  await expect(local).toHaveCount(1)
  await panel.screenshot({ path: '../../.cache/ghweb9/image.png' })
  state.malformed = true
  await panel.getByText('刷新历史').click()
  await expect(panel).toContainText('无法核对')
  await expect(local).toHaveCount(0)
  state.malformed = false
  const gate = deferred()
  state.delayed = gate
  await panel.getByText('刷新历史').click()
  await state.started.promise
  state.user = 'account-b'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
  gate.resolve()
  await expect(panel).toHaveCount(0)
  await expect(local).toHaveCount(0)
  expect(traffic.submits).toEqual([])
})

test('图片历史操作回执丢失仅回读，原单不补投，窄屏可操作', async ({ page }) => {
  const { panel, local, state, traffic } = await open(page, 'image')
  await expect(local).toHaveCount(1)
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 900 })
    await panel.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      1,
    )
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  state.lost = true
  await panel.getByRole('checkbox', { name: /本人新版/u }).check()
  await panel.getByText('仅我隐藏').click()
  await expect(panel).toContainText('未能确认')
  await expect(panel).toContainText('同事成果')
  await expect(local).toHaveCount(0)
  await panel.getByText('我隐藏的').click()
  await expect(panel).toContainText('本人新版')
  expect(state.posts).toHaveLength(1)
  expect(traffic.submits).toEqual([])
  expect(traffic.recovers).toEqual([])
})

test('跨批核对缓存，第二批排除，CY 不请求 IC 历史', async ({ page }) => {
  const f = fixture('video')
  f.state.hidden = true
  const task = succeededTask()
  const tasks = Array.from({ length: 101 }, (_, n) => ({
    ...task,
    id: 'local-' + n,
    profileDisplayName: '旧稿-' + n,
    invocation: { ...task.invocation!, invocationId: 'inv-' + n },
  }))
  await seedTasks(page, 'ws-a', 'p-a', [...tasks, task])
  const traffic = await setupHarness(page, { historyRoute: f.historyRoute })
  await expect(page.getByTestId('video-task-item')).toHaveCount(101)
  await expect(page.getByTestId('video-task-item').filter({ hasText: '合成模型 ws-a' })).toHaveCount(0)
  expect(f.state.visibility).toContainEqual({ kind: 'video', ids: expect.arrayContaining(['inv-100', id]) })
  const before = f.state.visibility.length
  await setScope(page, { workbench: 'cy' })
  await expect(page.getByTestId('video-task-empty')).toBeVisible()
  await expect(page.getByRole('region', { name: '项目生成历史' })).toHaveCount(0)
  expect(f.state.visibility.length).toBe(before)
  expect(traffic.submits).toEqual([])
})

test('回读图片旧稿，完整单号优先，顶层冲突隔离，空值兼容', async ({ page }) => {
  const { panel, local, state } = await open(page, 'image')
  await expect(local).toHaveCount(1)
  const receipt = succeededTask().invocation
  await page.evaluate((invocation) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('optisensus:image-creation:v2:'))!
    const data = JSON.parse(localStorage.getItem(key)!) as { tasks: Record<string, unknown>[] }
    const first = data.tasks[0]!
    data.tasks = [
      { ...first, invocation, invocationId: '', id: 'empty' },
      { ...first, invocation, invocationId: 'old-id', id: 'conflict' },
    ]
    localStorage.setItem(key, JSON.stringify(data))
  }, receipt)
  await page.reload()
  await expect(panel).toContainText('同事成果')
  await expect(local).toHaveCount(1)
  await expect(page.getByTestId('image-task-detail')).toHaveAttribute('data-invocation-id', id)
  state.hidden = true
  await panel.getByText('刷新历史').click()
  await expect(panel).toContainText('同事成果')
  await expect(local).toHaveCount(0)
})

test('管理员批量回收和恢复使用项目成员各自的新版本，个人隐藏不参与', async ({ page }) => {
  const f = fixture('image')
  const requests: unknown[] = []
  let trash = false
  const rows = () =>
    Array.from({ length: 50 }, (_, index) => ({
      id: 'team-' + index,
      version: index + (trash ? 52 : 1),
      mine: false,
      createdAt: '2026-12-29T02:03:04Z',
      model: '项目成员 ' + index,
      state: index % 2 ? 'cancelled' : 'failed',
      protectedReason: null,
      outputs: [],
      trashedAt: trash ? '2026-12-29T02:03:04Z' : null,
      reviewAfter: trash ? '2027-01-28T02:03:04Z' : null,
    }))
  const traffic = await setupHarness(
    page,
    {
      historyRoute: async (route, url) => {
        if (url.pathname !== base) return f.historyRoute(route, url)
        if (route.request().method() === 'POST') {
          requests.push(route.request().postDataJSON())
          trash = !trash
          return route.fulfill({ json: { status: 'ok' } })
        }
        const view = url.searchParams.get('view')
        return route.fulfill({
          json: {
            status: 'ok',
            canManage: true,
            items: view === (trash ? 'trash' : 'normal') ? rows() : [],
            nextCursor: null,
          },
        })
      },
    },
    'image',
  )
  const panel = page.getByRole('region', { name: '项目生成历史' })
  page.on('dialog', (dialog) => void dialog.accept())
  for (const [action, label] of [
    ['trash', '移至回收站'],
    ['restore', '恢复到项目'],
  ] as const) {
    const items = rows().map(({ id, version }) => ({ id, version }))
    await panel.getByText('全选本页可操作项').click()
    await expect(panel).toContainText('已选 50')
    await expect(panel).not.toContainText('仅我隐藏')
    await panel.getByText(label).click()
    await expect(panel).toContainText('本页暂无记录')
    expect(requests.at(-1)).toEqual({ kind: 'image', action, items })
    await panel.getByText(action === 'trash' ? '项目回收站' : '项目记录', { exact: true }).click()
  }
  await expect(panel.getByRole('article')).toHaveCount(50)
  expect(requests).toHaveLength(2)
  expect(traffic.submits).toHaveLength(0)
})

test('下载过程中撤权不落盘，拒绝时清空任务、预览与账单', async ({ page }) => {
  const { state, panel, traffic, local, output, bytes } = await open(page, 'video')
  await page.route('**/media/new', (route) => {
    state.denied = true
    return route.fulfill({ body: bytes, contentType: output.contentType })
  })
  await panel
    .getByRole('button', { name: '下载 ' + output.fileName })
    .first()
    .click()
  await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
  await expect(local).toHaveCount(0)
  await expect(page.getByText(/我的视频账单/u)).toHaveCount(0)
  expect(traffic.readGrants).toHaveLength(1)
  expect(traffic.downloads).toBe(0)
  expect(traffic.submits).toEqual([])
})

test('其他窗口已回收时不发下载授权，回读同步本机和项目记录', async ({ page }) => {
  const { panel, state, traffic, output, local } = await open(page, 'image')
  await expect(local).toHaveCount(1)
  state.lag = true
  state.trash = true
  await panel
    .getByRole('button', { name: '下载 ' + output.fileName })
    .first()
    .click()
  await expect(panel).toContainText('记录已变化')
  await expect(panel).toContainText('同事成果')
  await expect(panel).not.toContainText('本人新版')
  await expect(local).toHaveCount(0)
  expect(traffic.readGrants).toHaveLength(0)
  expect(traffic.downloads).toBe(0)
})

test('成员切号未发生焦点事件时，写入前复核账号并阻断原选择', async ({ page }) => {
  const { panel, state, traffic, local } = await open(page, 'video')
  await panel.getByRole('checkbox', { name: /本人新版/u }).check()
  state.user = 'account-b'
  await panel.getByText('仅我隐藏').click()
  await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
  await expect(local).toHaveCount(0)
  expect(state.posts).toHaveLength(0)
  expect(traffic.submits).toEqual([])
})
