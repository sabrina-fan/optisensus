import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { test, expect, type Page } from '@playwright/test'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { startEditorRuntime, closeParts } from './support/editor-web-infra.mts'
import { pack, seed } from './support/ui-ux-cy-gallery.mts'
import {
  createSessionAccount,
  createWorkspace,
  createProject,
  grantEntitlement,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
test.setTimeout(180000)
test.use({ actionTimeout: 12000, trace: 'off' })
const evidence =
  '../../.cache/ux-cy-gallery/guard/' + (process.env.CY_GALLERY_SHARED ? 'shared' : 'synthetic') + '/'
const study = (p: Page) => p.getByTestId('reference-vision')
const choice = (p: Page) => study(p).getByLabel('参考视频')
const apply = (p: Page) => p.getByRole('button', { name: '用样片作参考' })
const open = (p: Page) => p.getByRole('button', { name: '从图鉴选参考片' })
async function inspect(p: Page) {
  await open(p).click()
  const panel = p.getByTestId('cy-style')
  if (!(await apply(p).isVisible())) {
    await panel.getByRole('searchbox').fill('OPUS-001')
    await panel
      .getByRole('button', { name: /扁平矢量科普/u })
      .first()
      .click()
  }
  await expect(apply(p)).toBeEnabled()
}
async function pauseAssets(p: Page, skip = 0) {
  const pending = deferred(),
    release = deferred()
  await p.route(
    '**/assets',
    async (route) => {
      if (skip-- > 0) {
        await route.continue()
        return
      }
      const response = await route.fetch()
      pending.resolve()
      await release.promise
      await route.fulfill({ response })
    },
    { times: skip + 1 },
  )
  return { pending: pending.promise, resume: () => release.resolve() }
}
async function otherSpace(r: Runtime, p: Page, cookie: string) {
  const id = await createWorkspace(r.api.base, 'gallery-user@example.test', '另一空间')
  await grantEntitlement(r.api.base, cookie, id, 'cy')
  const projectId = (await createProject(r.api.base, cookie, id, 'cy', '短片研究')).id
  await p.goto(project(r.web.base, id, projectId))
  await expect(open(p)).toBeEnabled()
  await expect(choice(p)).toHaveValue('')
  await expect(p.getByTestId('reference-asset-select')).toHaveValue('')
}
async function fullIndex(p: Page) {
  const panel = p.getByTestId('cy-style')
  const request = p.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/cy/bundles'))
  await open(p).click()
  const { items } = (await (await request).json()) as {
    items: { id: string; key: string; kind: string; visibility: string }[]
  }
  const styles = items.filter((row) => row.kind === 'cy-style' && row.visibility === 'shared')
  expect(styles).toHaveLength(1407)
  const grid = panel.getByTestId('style-grid')
  const seen: string[] = []
  for (let page = 1; page <= 59; page++) {
    if (page > 1) await panel.getByLabel('图鉴页码').selectOption(String(page))
    const tiles = grid.getByRole('button')
    await expect(tiles).toHaveCount(page === 59 ? 15 : 24)
    seen.push(...(await tiles.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-id') ?? ''))))
  }
  expect(new Set(seen).size).toBe(1407)
  expect(seen.sort()).toEqual(styles.map((row) => row.id).sort())
  await panel.getByRole('searchbox').fill('OPUS')
  await expect(grid.getByRole('button')).toHaveCount(24)
  await expect
    .poll(() =>
      grid
        .locator('img')
        .evaluateAll((nodes) => nodes.filter((n) => (n as HTMLImageElement).naturalWidth > 0).length),
    )
    .toBeGreaterThanOrEqual(12)
  await p.screenshot({ path: evidence + 'loaded.png' })
  for (const [key, label] of [
    ['HUB-SWISS-GRID', '旧版模板'],
    ['SHOWREEL-art-deco', '旧版近似演示'],
    ['OPUS-001', '旧版适配'],
  ] as const) {
    await panel.getByRole('searchbox').fill(key)
    await grid.getByRole('button').filter({ hasText: key }).first().click()
    await expect(panel.getByRole('button', { name: /返回图鉴/u })).toBeVisible()
    await expect.soft(panel).toContainText(label, { timeout: 1000 })
    if (key !== 'OPUS-001') await expect(apply(p)).toHaveCount(0)
    await p.screenshot({ path: evidence + key + '.png' })
    await panel.getByRole('button', { name: /返回图鉴/u }).click()
  }
  await p.getByRole('button', { name: '关闭图鉴' }).click()
}
async function unknown(p: Page) {
  const panel = p.getByTestId('cy-style')
  const pattern = /\/bundles\/bnd_[a-f0-9-]+$/u
  for (const previewSource of ['unknown', 'adapted', 'hub-example']) {
    await p.route(
      pattern,
      async (route) => {
        const response = await route.fetch()
        const json = (await response.json()) as { item: { payload: Record<string, unknown> } }
        json.item.payload.previewSource = previewSource
        json.item.payload.referenceAllowed = true
        await route.fulfill({ response, json })
      },
      { times: 1 },
    )
    await open(p).click()
    await panel.getByRole('searchbox').fill('OPUS-001')
    await panel
      .getByRole('button', { name: /扁平矢量科普/u })
      .first()
      .click()
    await expect(panel).toContainText('不可参考')
    await expect(apply(p)).toHaveCount(0)
    await panel.getByRole('button', { name: /返回图鉴/u }).click()
    await p.getByRole('button', { name: '关闭图鉴' }).click()
  }
}
async function twoWindows(a: Page, b: Page, writes: string[]) {
  await inspect(a)
  await inspect(b)
  await Promise.all([apply(a).click(), apply(b).click()])
  await expect(choice(a)).toHaveValue(/.+:.+/u)
  await expect(choice(b)).toHaveValue(/.+:.+/u)
  expect.soft(await choice(a).inputValue()).toBe(await choice(b).inputValue())
  expect.soft(writes.filter((v) => v.endsWith('/uploads'))).toHaveLength(1)
  await expect(study(a).getByLabel('口播文案')).toHaveValue('甲的手稿')
  await expect(study(b).getByLabel('口播文案')).toHaveValue('乙的手稿')
  await expect
    .poll(() =>
      study(a)
        .locator('video')
        .evaluate((v: HTMLVideoElement) => v.videoWidth),
    )
    .toBeGreaterThan(0)
  await study(a)
    .locator('video')
    .evaluate(async (v: HTMLVideoElement) => {
      v.muted = true
      await v.play()
    })
  await expect
    .poll(() =>
      study(a)
        .locator('video')
        .evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(0.65)
  await study(a)
    .locator('video')
    .evaluate((v: HTMLVideoElement) => v.pause())
  await a.screenshot({ path: evidence + 'applied.png' })
}
async function recoverAfterSwitch(p: Page, b: Page, origin: string, next: string, owner: string) {
  const gate = await pauseAssets(p, 1)
  await p.reload()
  await gate.pending
  try {
    await login(b, origin, next)
  } finally {
    gate.resume()
  }
  await expect(study(p)).toContainText('上次的图鉴样片已不可用')
  await expect(choice(p)).toHaveValue('')
  await login(b, origin, owner)
}
async function late(p: Page, change: () => Promise<void>) {
  await p.reload()
  await expect(choice(p)).toHaveValue(/.+:.+/u)
  await choice(p).selectOption('')
  await study(p).getByLabel('口播文案').fill('还未保存的手稿')
  await inspect(p)
  const gate = await pauseAssets(p)
  await apply(p).click()
  await gate.pending
  try {
    await change()
  } finally {
    gate.resume()
  }
  await expect.soft(p.getByTestId('cy-style').getByRole('status')).toContainText(/切换|下架|不可用|已变化/u)
  await expect.soft(choice(p)).toHaveValue('')
  await expect(study(p).getByLabel('口播文案')).toHaveValue('还未保存的手稿')
}
type Runtime = Awaited<ReturnType<typeof startEditorRuntime>>
async function setup(
  r: Runtime,
  p: Page,
  url: string,
  events: { writes: string[]; blocked: string[] },
  script: string,
) {
  await blockExternal(
    p,
    r.web.base,
    events.blocked,
    [r.platform.url, r.gateway.url, r.simulator.url].map((u) => new URL(u).origin),
  )
  p.on('request', (req) => {
    if (req.method() === 'POST') events.writes.push(new URL(req.url()).pathname)
  })
  await p.goto(url)
  await study(p).getByLabel('口播文案').fill(script)
}
function project(base: string, workspaceId: string, id: string) {
  return base + '/workbench/cy/projects/' + id + '/reference-proposals?workspaceId=' + workspaceId
}
test('CY-005 双窗口重复选片、迟到会话与同版撤回', async ({ page }) => {
  const files = bundleFixture()
  const config = await pack(files)
  const r = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'galleryguard',
    extraEnv: { OPTISENSUS_BUNDLE_ROOT: config.root },
  })
  try {
    const s = await seed(r.api.base, config.release, config.count)
    const other = await createSessionAccount(r.api.base, 'other-gallery@example.test', '切换测试')
    const url = project(r.web.base, s.workspaceId, s.id)
    const b = await page.context().newPage()
    const writes: string[] = [],
      blocked: string[] = []
    await login(page, r.web.base, s.cookie)
    await setup(r, page, url, { writes, blocked }, '甲的手稿')
    await setup(r, b, url, { writes, blocked }, '乙的手稿')
    if (process.env.CY_GALLERY_SHARED) await fullIndex(page)
    else await unknown(page)
    await twoWindows(page, b, writes)
    await otherSpace(r, b, s.cookie)
    await recoverAfterSwitch(page, b, r.web.base, other.cookie, s.cookie)
    await late(page, () => login(b, r.web.base, other.cookie))
    await login(page, r.web.base, s.cookie)
    await page.goto(url)
    await expect(open(page)).toBeEnabled()
    await expect.soft(choice(page)).toHaveValue('')
    await inspect(page)
    await apply(page).click()
    await expect(choice(page)).toHaveValue(/.+:.+/u)
    await late(page, async () => {
      expect((await s.withdraw()).status).toBe(200)
    })
    expect(writes.filter((v) => !v.includes('/projects/' + s.id + '/assets/'))).toEqual([])
    expect(writes.filter((v) => v.endsWith('/uploads'))).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await closeParts(r)
    files.close()
  }
})
