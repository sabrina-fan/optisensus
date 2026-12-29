import { checkHomeScreens } from './support/ui-home-screens.mts'
import { canvasFixtureDocument } from '../../api/test/support/canvas-http-fixture.mts'
import { expect, test } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  inviteMember,
  createProject,
  acceptInvitation,
  permissionApiRequest,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'
import { projectApiPath, sha256Of } from './support/delivery-web-flow.mts'

import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../api/test/support/hypit-fixtures.mts'
import { makeSyntheticPng } from '../../api/test/support/popost-fixtures.mts'
import { sampleSpec } from '../../api/test/support/popost-http-flow.mts'

let services: WebServices
let data: WebPermissionData
test.beforeAll(async () => {
  services = await startWebServices({
    readThroughPlatform: true,
    apiEnv: {
      NODE_ENV: 'test',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  data = await prepareWebPermissions(services.apiBase)
})
test.afterAll(async () => {
  await services?.close()
})
test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
})
test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

async function deliver(path: string, cookie: string, bytes: Buffer, kind: string, contentType: string) {
  const item = {
    itemKey: 'result',
    kind,
    fileName: 'private-name.' + contentType.slice(6),
    contentType,
    byteSize: bytes.length,
    sha256: sha256Of(bytes),
    contentBase64: bytes.toString('base64'),
  }
  const response = await permissionApiRequest(services.apiBase, path + '/deliveries', {
    cookie,
    method: 'POST',
    body: { items: [item] },
  })
  expect(response.status).toBe(201)
  expect(response.body.archive).toMatchObject({ status: 'complete' })
}

test('UI-UX-ALL 最近三幅画布只读一次几何，直接重开选中作品', async ({ page }) => {
  const space = data.workspaces.multi
  const path = '/v1/workbench/workspaces/' + space + '/workbenches/ic/canvases'
  const ids: string[] = []
  const names = ['晨光片头', '海岸分镜', '旁白节奏']
  for (const [index, name] of names.entries()) {
    const document = canvasFixtureDocument()
    document.nodes.forEach((node, i) => {
      node.position = {
        x: (i % (index + 2)) * 560,
        y: Math.floor(i / (index + 2)) * 400 + (index === 2 ? (i % 2) * 280 : 0),
      }
    })
    const result = await permissionApiRequest(services.apiBase, path, {
      method: 'POST',
      cookie: data.accounts.multi.cookie,
      body: { name, document },
    })
    expect(result.status).toBe(201)
    ids.push((result.body.canvas as { id: string }).id)
  }
  const calls: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/ic/canvas/'))
      calls.push(request.method() + ' ' + url.pathname + url.search)
  })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const recent = page.getByRole('region', { name: '最近画布' })
  const links = recent.getByRole('link')
  await expect(links).toHaveCount(3)
  await expect(links).toContainText(['旁白节奏', '海岸分镜', '晨光片头'])
  for (const link of await links.all()) {
    await expect(link.locator('svg rect')).toHaveCount(canvasFixtureDocument().nodes.length)
    await expect(link.locator('svg line')).toHaveCount(2)
  }
  await expect(page.getByText('加载预览')).toHaveCount(0)
  await checkHomeScreens(page, 'layout', async () => {
    await expect(links.last()).toBeInViewport({ ratio: 0.9 })
    expect((await links.first().locator('svg').boundingBox())!.width).toBeGreaterThanOrEqual(90)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
  expect(calls).toEqual(['GET /api/ic/canvas/' + space + '/canvases'])
  const middle = recent.getByRole('link', { name: '海岸分镜' })
  await middle.press('Enter')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', ids[1]!)
  await page.goBack()
  await expect(middle).toBeFocused()
})

test('首页只显示当前项目授权成品图，隔离不同台及空间，不为成片签发整片读取', async ({ page }) => {
  const { apiBase, webBase, assets } = services
  const space = data.workspaces.multi
  const owner = data.accounts.multi
  const base = projectApiPath(space, 'ic', data.projects.multiIc.id)
  await deliver(base, owner.cookie, makeSyntheticPng(120, 80, '作品'), 'canvas', 'image/png')
  await deliver(
    projectApiPath(space, 'cy', data.projects.multiCy.id),
    owner.cookie,
    Buffer.from('synthetic-video'),
    'video',
    'video/mp4',
  )
  const before = assets.readGrants.length
  await loginBrowserAccount(page, webBase, owner.email)
  const row = page.getByRole('link', { name: /继续创作.*多工作台 IC 项目/ })
  const image = row.getByRole('img')
  await expect(image).toBeVisible()
  await expect(image).toHaveJSProperty('naturalWidth', 120)
  await expect(page.getByText('加载预览')).toHaveCount(0)
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.emulateMedia({ colorScheme: width === 820 ? 'dark' : 'light', reducedMotion: 'reduce' })
    await expect(image).toBeInViewport({ ratio: 0.5 })
    expect((await image.boundingBox())!.width).toBeGreaterThan(140)
    await page.screenshot({ path: '../../.cache/ux-home-1229/delivered-' + width + '.png' })
  }
  await expect(page.getByTestId('project-list').getByRole('img')).toHaveCount(1)
  expect(assets.readGrants).toHaveLength(before + 1)
  expect(assets.readGrants[before]).toMatchObject({
    purpose: 'preview',
    actorId: owner.userId,
    ownerNamespace: data.namespaces.multiIc,
  })
  expect(await page.content()).not.toMatch(/private-name|\/cos\/grants\/|[?&]signature=/iu)
  await expect(row.getByText('预览已过期')).toBeVisible()
  await expect(image).toHaveCount(0)
  const foreign = await permissionApiRequest(apiBase, base + '/deliveries/cover', {
    cookie: data.accounts.ic.cookie,
  })
  expect([403, 404]).toContain(foreign.status)
  expect(assets.readGrants).toHaveLength(before + 1)
  await expect(
    page.getByRole('link', { name: /继续创作.*多工作台 CY 项目/ }).getByText('暂无成品图'),
  ).toBeVisible()
  await revokeEntitlement(apiBase, owner.cookie, space, 'ic')
  await page.reload()
  await expect(row).toHaveCount(0)
  await expect(page.getByTestId('project-list').getByRole('img')).toHaveCount(0)
})

test('成功的场景 JPEG 仅本人可见，同项目只读成员只能看到已交付的图片', async () => {
  const { apiBase, assets } = services
  const space = data.workspaces.ic
  const { cookie, userId } = data.accounts.ic
  const viewer = data.accounts.invitee
  const invite = await inviteMember(apiBase, cookie, space, viewer.email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invite)
  const base = projectApiPath(space, 'ic', data.projects.ic.id)
  const projects = base + '/popost/projects'
  const created = await permissionApiRequest(apiBase, projects, {
    cookie,
    method: 'POST',
    body: { requestKey: 'cover-project', name: '场景合成', spec: sampleSpec({ voiceEnabled: false }) },
  })
  expect(created.status).toBe(201)
  const { popostId } = created.body.project as { popostId: string }
  const result = await permissionApiRequest(apiBase, projects + '/' + popostId + '/previews', {
    cookie,
    method: 'POST',
    body: { requestKey: 'cover-preview', engine: 'self' },
  })
  expect(result.status, String(result.body.code) + String(result.body.message)).toBe(201)
  expect(result.body.render).toMatchObject({ status: 'succeeded', contentType: 'image/jpeg' })
  const cover = base + '/deliveries/cover'
  const before = assets.readGrants.length
  const own = await permissionApiRequest(apiBase, cover, { cookie })
  expect(own.body.cover).toMatchObject({ state: 'ready' })
  expect(assets.readGrants[before]).toMatchObject({ purpose: 'preview', actorId: userId })
  const other = await permissionApiRequest(apiBase, cover, { cookie: viewer.cookie })
  expect(other.body.cover).toEqual({ state: 'empty' })
  expect(assets.readGrants).toHaveLength(before + 1)
  await deliver(base, cookie, makeSyntheticPng(128, 96, '交付'), 'media', 'image/png')
  const published = await permissionApiRequest(apiBase, cover, { cookie: viewer.cookie })
  expect(published.body.cover).toMatchObject({ state: 'ready' })
  expect(assets.readGrants[before + 1]).toMatchObject({ purpose: 'preview', actorId: viewer.userId })
})

test('窄屏卡片进入视口才取最新合格成品，排除草稿和其他项目，返回不重复授权', async ({ page }) => {
  const { apiBase, webBase, assets } = services
  const owner = data.accounts.jm
  const base = projectApiPath(data.workspaces.jm, 'jm', data.projects.jm.id)
  const other = await createProject(apiBase, owner.cookie, data.workspaces.jm, 'jm', '隔离项目')
  const sibling = projectApiPath(data.workspaces.jm, 'jm', other.id)
  for (const width of [111, 121]) {
    await deliver(base, owner.cookie, makeSyntheticPng(width, 80, '成品'), 'final', 'image/png')
  }
  await deliver(base, owner.cookie, makeSyntheticPng(131, 80, '草稿'), 'draft', 'image/png')
  await deliver(sibling, owner.cookie, makeSyntheticPng(141, 80, '隔离'), 'final', 'image/png')
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/deliveries/cover')) requests.push(request.url())
  })
  await page.setViewportSize({ width: 375, height: 300 })
  const before = assets.readGrants.length
  await loginBrowserAccount(page, webBase, owner.email)
  const row = page.getByRole('link', { name: /继续创作.*JM 单工作台项目/ })
  await expect(row).not.toBeInViewport()
  expect(requests).toHaveLength(0)
  expect(assets.readGrants).toHaveLength(before)
  await row.scrollIntoViewIfNeeded()
  await expect(row.getByRole('img')).toHaveJSProperty('naturalWidth', 121)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(row).not.toBeInViewport()
  await row.scrollIntoViewIfNeeded()
  await expect(row).toBeInViewport()
  expect(requests.filter((url) => url.includes(data.projects.jm.id))).toHaveLength(1)
})
