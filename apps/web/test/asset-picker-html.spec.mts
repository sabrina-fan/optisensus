import { resolve, join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { build } from 'vite'
import { root, webDir } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'

const origin = 'http://127.0.0.1'
const folder = resolve(root, '.cache/pick')
const outDir = join(folder, 'html')
const entry = {
  id: 'cat_film',
  kind: 'video',
  contentType: 'video/mp4',
  version: 'original-1',
  source: 'cy',
  title: '海岸 · 傍晚',
  content: null,
  tags: ['海面'],
  category: '风景',
  rights: { reference: true, download: false, generation: false, republish: false },
}
const values = [
  entry,
  { ...entry, id: 'cat_wrong', title: '格式不符', contentType: 'video/unknown' },
  { ...entry, id: 'cat_person', title: '人物素材', rights: { ...entry.rights, reference: false } },
]
test.beforeAll(async () => {
  await build({
    configFile: false,
    logLevel: 'error',
    root: join(webDir, 'test/support'),
    build: { outDir, rolldownOptions: { input: join(webDir, 'test/support/asset-picker.html') } },
  })
})
async function serve(page: Page, workbench: string) {
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
  const state = { actor: 'first', writes: [] as string[], blocked, write: true, withdrawn: false }
  await page.route(origin + '/assets/*', (route) =>
    route.fulfill({ path: join(outDir, new URL(route.request().url()).pathname) }),
  )
  await page.route('**/asset-picker.html?*', (route) =>
    route.fulfill({ path: join(outDir, 'asset-picker.html') }),
  )
  await page.route('**/api/workbench**/*', (route) => route.abort())
  await page.route('**/api/workbench', (route) =>
    route.fulfill({ json: { status: 'ok', user: { id: state.actor } } }),
  )
  const base = origin + '/api/workbench/workspaces/w/workbenches/' + workbench
  await page.route(base + '/projects', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        workspace: { id: 'w' },
        workbench,
        canWrite: state.write,
        projects: [{ id: 'p', canWrite: state.write }],
      },
    }),
  )
  await serveTarget(page, base)
  await page.route(base + '/asset-catalog**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/select')) {
      state.writes.push(route.request().postData() ?? '')
      if (state.writes.length === 1) return route.fulfill({ status: 503, json: { message: '稍后重试' } })
      return route.fulfill({ json: { status: 'ok', assetId: 'target', version: 'copy-2' } })
    }
    if (state.withdrawn) return route.fulfill({ status: 404, json: { message: '素材已撤回' } })
    const found = values.find((v) => path.endsWith('/' + v.id))
    return route.fulfill({
      json: found
        ? { status: 'ok', entry: found }
        : { status: 'ok', entries: values, preflight: { entries: 3, versions: 3, holds: 3, unresolved: 0 } },
    })
  })
  await page.goto(origin + '/asset-picker.html?workspaceId=w&projectId=p&workbench=' + workbench)
  await page.getByRole('button', { name: '从素材库选用' }).click()
  return state
}

for (const bench of ['ic', 'cy', 'jm']) {
  test('独立 HTML ' + bench + ' 仅向当前目标引用固定版本，失败重试复用请求', async ({ page }) => {
    const state = await serve(page, bench)
    const dialog = page.getByRole('dialog')
    const use = dialog.getByText('选用此版本')
    await dialog.getByText('格式不符').click()
    await expect(use).toBeDisabled()
    await dialog.getByText('人物素材').click()
    await expect(use).toBeDisabled()
    expect(state.writes).toEqual([])
    await page.getByRole('searchbox').fill('海面')
    await dialog.getByText(entry.title).first().click()
    await expect(use).toBeEnabled()
    await page.screenshot({ path: join(folder, 'HTML-' + bench + '.png') })
    await use.click()
    await expect(dialog.locator('output')).toContainText('重试')
    await use.click()
    await expect(page.locator('main output')).toContainText('copy-2')
    expect(state.writes).toHaveLength(2)
    expect(state.writes[0]).toBe(state.writes[1])
    expect(JSON.parse(state.writes[0]!)).toEqual({
      projectId: 'p',
      purpose: 'reference',
      requestId: expect.any(String),
    })
    state.actor = 'next'
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.locator('main output')).toBeEmpty()
    await expect(page.getByRole('button', { name: '从素材库选用' })).toBeDisabled()
    expect(state.blocked).toEqual([])
  })
}
test('切号后迟到回执不得写入项目界面', async ({ page }) => {
  const state = await serve(page, 'jm')
  await page.getByText(entry.title).first().click()
  await page.route('**/select', (route) => {
    state.actor = 'second'
    return route.fulfill({ json: { status: 'ok', assetId: 'target', version: 'copy-2' } })
  })
  await page.getByText('选用此版本').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('main output')).toBeEmpty()
})

test('重新核验只读和撤回，不写入任何目标', async ({ page }) => {
  const state = await serve(page, 'ic')
  const dialog = page.getByRole('dialog')
  await dialog.getByText(entry.title).first().click()
  const pick = dialog.getByText('选用此版本')
  state.write = false
  await pick.click()
  await expect(dialog.locator('output')).toContainText('只读')
  state.write = true
  state.withdrawn = true
  await pick.click()
  await expect(dialog.locator('output')).toContainText('撤回')
  expect(state.writes).toEqual([])
  expect(state.blocked).toEqual([])
})

async function serveTarget(page: Page, base: string) {
  await page.route(base + '/projects/p/assets', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        assets: [
          {
            id: 'target',
            projectId: 'p',
            purpose: 'reference',
            status: 'active',
            category: 'video',
            name: entry.title,
            currentVersion: { versionId: 'copy-2', contentType: entry.contentType },
          },
        ],
      },
    }),
  )
}
