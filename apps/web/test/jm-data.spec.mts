import { unlinkSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

type Scenario = Awaited<ReturnType<Harness['scenario']>>

async function publish(h: Harness, root: string, owner: string, version: number) {
  const release = execFileSync(
    'python3',
    ['-B', '-m', 'tools.bundle_release.test_jm', root, owner, String(version)],
    { cwd: resolve('../..'), encoding: 'utf8', timeout: 10000 },
  ).trim()
  const admin = (path: string, body: object) =>
    flowAdminRequest(h.context(), '/v1/admin/bundles/' + path, { method: 'POST', body })
  const preview = await admin('preflight', { release })
  expect(preview.status).toBe(200)
  const { digest, counts } = preview.body as { digest: string; counts: unknown }
  expect(counts).toMatchObject({ shared: 11, personal: 1, failed: 0 })
  const body = { release, digest, targetUserId: owner }
  expect((await admin('publish', body)).status).toBe(201)
  expect((await admin('publish', body)).status).toBe(200)
  return async () => expect((await admin(release + '/withdraw', {})).status).toBe(200)
}
async function enter(page: Page, origin: string, sc: Scenario) {
  await login(page, origin, sc.group.account.cookie)
  await page.goto(
    origin + '/workbench/jm/projects/' + sc.project.id + '/narration?workspaceId=' + sc.group.workspaceId,
  )
  await expect(page.getByTestId('narration-task-new')).toBeEnabled()
}
async function choose(page: Page, title: string) {
  const panel = page.getByTestId('jm-presets')
  await panel.getByRole('button', { name: title, exact: true }).click({ timeout: 5000 })
  const image = panel.getByRole('img', { name: title, exact: true })
  await expect(image).toHaveJSProperty('complete', true)
  expect(await image.evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth > 0)).toBe(true)
  await panel.getByRole('button', { name: '选用并留存此版本' }).click()
  await expect(panel.getByRole('status')).toContainText('已选用')
}
async function create(page: Page, title: string) {
  await page.getByTestId('narration-task-name').fill(title)
  await page.getByTestId('narration-task-script').fill('大家好，今天一起看看这里的风景。')
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-task-item').filter({ hasText: title })).toBeVisible()
}
async function reopen(page: Page, title: string) {
  await page.reload()
  await page.getByTestId('narration-task-item').filter({ hasText: title }).click()
  await expect(page.getByTestId('narration-task-name')).toHaveValue(title)
}
test('JM-DATA 合成包同版共选、任务独立、重开和撤回后保留', async ({ page }, info) => {
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const a = await h.scenario('jm-a', 'jm')
        const b = await h.scenario('jm-b', 'jm')
        await publish(h, files.root, a.group.account.userId, 1)
        await enter(page, origin, a)
        const panel = page.getByTestId('jm-presets')
        await expect(panel).toBeVisible({ timeout: 5000 })
        await panel.getByText('打开预设库').click()
        await page.getByTestId('narration-task-scene').fill('旧说明')
        await expect(panel).toContainText('花园（旧描述）')
        await choose(page, '花园')
        await expect(panel.getByText('车内侧面', { exact: true })).toBeVisible()
        await panel.getByRole('button', { name: '机位' }).click()
        await choose(page, '手持自拍')
        await panel.getByRole('button', { name: '服装', exact: true }).click()
        await choose(page, '蓝外套')
        await panel.screenshot({ path: info.outputPath('wardrobe.png') })
        await create(page, '甲口播')
        await reopen(page, '甲口播')
        await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
        await expect(page.getByTestId('narration-wardrobe')).toHaveValue('浅蓝外套')
        await expect(page.getByTestId('narration-shooting-mode')).toHaveValue('selfie')
        await enter(page, origin, b)
        await panel.getByText('打开预设库').click()
        await choose(page, '花园')
        await page.getByTestId('narration-task-scene').fill('乙独立花园')
        await create(page, '乙口播')
        await reopen(page, '乙口播')
        await expect(page.getByTestId('narration-task-scene')).toHaveValue('乙独立花园')
        const withdraw = await publish(h, files.root, a.group.account.userId, 2)
        await enter(page, origin, a)
        await reopen(page, '甲口播')
        await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
        await panel.getByText('打开预设库').click()
        await panel.getByRole('button', { name: '花园', exact: true }).click()
        await expect(panel).toContainText('第2版花园')
        await withdraw()
        await panel.getByRole('button', { name: '选用并留存此版本' }).click()
        await expect(panel.getByRole('alert')).toContainText('下架')
        await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
        await reopen(page, '甲口播')
        await panel.getByText('打开预设库').click()
        await panel.getByRole('button', { name: '留存版本' }).click()
        await panel.getByRole('button', { name: '花园 · v1' }).click()
        await expect(panel).toContainText('第1版花园')
        await expect(panel.getByRole('button', { name: '选用并留存此版本' })).toHaveCount(0)
        await panel.screenshot({ path: info.outputPath('history.png') })
        expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toHaveLength(0)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

async function access(h: Harness, owner: Scenario, peer: Scenario, other: Scenario) {
  const base = (s: Scenario) => '/v1/workbench/workspaces/' + s.group.workspaceId + '/workbenches/jm/bundles'
  const get = (s: Scenario, path = '', copy = false) =>
    h.context().client.request(base(s) + path, {
      cookie: s.group.account.cookie,
      ...(copy ? { method: 'POST', body: { requestId: 'jm-access' } } : {}),
    })
  const mine = await get(owner)
  expect(mine.status).toBe(200)
  const rows = (mine.body as { items: { id: string; key: string }[] }).items
  const portrait = rows.find((x) => x.key === 'portrait')!
  const garden = rows.find((x) => x.key === 'garden')!
  const theirs = await get(peer)
  expect(theirs.status).toBe(200)
  expect(theirs.text).not.toContain(portrait.id)
  expect(theirs.text).toContain(garden.id)
  expect((await get(other)).status).toBe(403)
  for (const suffix of ['', '/media/portrait', '/copy']) {
    expect((await get(peer, '/' + portrait.id + suffix, suffix === '/copy')).status).toBe(404)
    expect((await get(owner, '/' + portrait.id + suffix, suffix === '/copy')).status).toBe(200)
  }
  for (const suffix of ['', '/media/preview', '/copy']) {
    expect((await get(other, '/' + garden.id + suffix, suffix === '/copy')).status).toBe(403)
  }
}
async function saveArea(page: Page, theme: string, area: string) {
  const panel = page.getByTestId('jm-presets')
  const segment = page.getByTestId('tour-plan-area-0')
  await page.getByTestId('narration-plan').click()
  await expect(segment).toBeVisible()
  await panel.getByRole('button', { name: '设为本段区域' }).click()
  await expect(segment).toHaveValue(area)
  const saved = page.waitForResponse(
    (r) => r.url().includes('/tour') && r.request().method() !== 'GET' && r.ok(),
    { timeout: 9000 },
  )
  await page.getByTestId('tour-plan-save').click()
  await saved
  await reopen(page, theme)
  await expect(segment).toHaveValue(area)
}
const themes = [
  ['villa', '别墅生活 · 暖木庭院别墅 · 庭院与泳池边', 'garden'],
  ['yacht', '豪华游艇 · 经典木饰游艇 · 后甲板休闲区', 'deck'],
  ['cruise', '豪华游船 · 暖木休闲游船 · 迎宾大厅', 'lobby'],
  ['factory', '产品工厂 · 暖木产品工坊 · 包装与仓库', 'packing'],
  ['coast', '海边出行 · 暖色海边出行 · 沙滩岸边', 'beach'],
  ['city', '城市日常 · 暖色城市休闲日常 · 城市绿荫公园', 'park'],
] as const
test('JM-DATA 六主题逐一选用、保存与重开，私人及未开通访问隔离', async ({ page }, info) => {
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const a = await h.scenario('jm-themes', 'jm')
        const b = await h.scenario('jm-peer', 'jm')
        const other = await h.scenario('jm-out', 'ic')
        const withdraw = await publish(h, files.root, a.group.account.userId, 1)
        await access(h, a, b, other)
        await enter(page, origin, a)
        const panel = page.getByTestId('jm-presets')
        for (const [theme, label, area] of themes) {
          await page.getByTestId('narration-task-new').click()
          await page.getByTestId('narration-task-kind').selectOption('tour')
          await panel.getByText('打开预设库').click()
          await panel.getByLabel('预设分类').selectOption(label.split(' · ')[0]!)
          await expect(panel).toContainText('共 1 项')
          await choose(page, label)
          await expect(page.getByTestId('tour-theme')).toHaveValue(theme)
          await expect(page.getByTestId('tour-style')).toHaveValue('warm')
          await panel.screenshot({ path: info.outputPath(theme + '.png') })
          await create(page, theme)
          await reopen(page, theme)
          await expect(page.getByTestId('tour-theme')).toHaveValue(theme)
          await expect(page.getByTestId('tour-style')).toHaveValue('warm')
          await expect(page.getByTestId('tour-route')).toHaveValue('theme')
          await panel.getByText('打开预设库').click()
          await panel.getByRole('button', { name: label, exact: true }).click()
          await saveArea(page, theme, area)
        }
        await panel.getByText('打开预设库').click()
        await panel.getByRole('button', { name: themes[5][1] }).click()
        const edit = panel.getByRole('button', { name: '设为本段区域' })
        await expect(edit).toBeEnabled()
        await page.getByTestId('tour-plan-area-0').selectOption('cafe')
        await withdraw()
        await edit.click()
        await expect(panel.getByRole('alert')).toContainText('下架')
        await expect(page.getByTestId('tour-plan-area-0')).toHaveValue('cafe')
        expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toHaveLength(0)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

test('JM-DATA 放弃选款后新建不会沿用服装与机位，缺图不写入任务', async ({ page }) => {
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const sc = await h.scenario('jm-reset', 'jm')
        await publish(h, files.root, sc.group.account.userId, 1)
        await enter(page, origin, sc)
        const panel = page.getByTestId('jm-presets')
        await panel.getByText('打开预设库').click()
        await panel.getByRole('button', { name: '服装', exact: true }).click()
        await choose(page, '蓝外套')
        await panel.getByRole('button', { name: '机位' }).click()
        await choose(page, '手持自拍')
        await page.getByTestId('narration-task-new').click()
        await create(page, '全新口播')
        await reopen(page, '全新口播')
        await expect(page.getByTestId('narration-wardrobe')).toHaveValue('')
        await expect(page.getByTestId('narration-shooting-mode')).toHaveValue('tripod')
        await panel.getByText('打开预设库').click()
        const garden = panel.getByRole('button', { name: '花园', exact: true })
        await garden.click()
        await expect(panel.getByRole('button', { name: '选用并留存此版本' })).toBeEnabled()
        const url = await garden.locator('img').getAttribute('src')
        const detail = await page.request.get(origin + url?.split('/media/')[0])
        const { item } = (await detail.json()) as { item: { media: { sha256: string }[] } }
        const hash = item.media[0]!.sha256
        expect(hash).toMatch(/^[a-f0-9]{64}$/u)
        unlinkSync(resolve(files.root, 'objects', hash))
        await panel.getByRole('button', { name: '选用并留存此版本' }).click()
        await expect(panel.getByRole('alert')).toContainText('缺失')
        await expect(page.getByTestId('narration-task-scene')).toHaveValue('')
        expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toHaveLength(0)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})
