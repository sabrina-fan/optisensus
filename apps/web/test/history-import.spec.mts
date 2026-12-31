import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { bundle } from './business-host-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import {
  permissionApiRequest,
  listProjects,
  assignMemberByEmail,
  updateMemberRole,
} from './support/permissions-web-api.mts'
import {
  icArchive,
  cyArchive,
  jmArchive,
  icTraversalArchive,
  unsupportedArchive,
} from '../../api/test/support/imports-archive-fixtures.mts'
const big = icArchive({ extra: [{ name: 'notes.bin', method: 0, data: Buffer.alloc(900000, 7) }] })
test('PL-006 历史归档专用限额与独立页面', async ({ page }) => {
  const service = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = service
    const { accounts, workspaces } = await prepareWebPermissions(apiBase)
    await blockExternal(page, webBase, blocked)
    await loginBrowserAccount(page, webBase, accounts.ic.email)
    const base = '/workbench/workspaces/' + workspaces.ic + '/workbenches/ic'
    const url = webBase + '/api' + base + '/imports/preflight'
    const data = { archiveBase64: big.toString('base64'), fileName: '工程.zip' }
    const nearby = await page.request.post(webBase + '/api' + base + '/projects', {
      data,
      headers: { Origin: webBase, Connection: 'close' },
      maxRedirects: 0,
    })
    expect(nearby.status()).toBe(413)
    const response = await page.request.post(url, {
      data,
      headers: { Origin: webBase, Connection: 'close' },
      maxRedirects: 0,
    })
    expect(response.status(), (await response.text()).slice(0, 140)).toBe(201)
    await page.goto(webBase + '/history-import/index.html')
    await expect(page.getByRole('heading', { name: '导入历史工程' })).toBeVisible()
    expect(blocked).toEqual([])
  } finally {
    await service.close()
  }
})

const samples = {
  ic: {
    archive: big,
    missing: icArchive({ omit: ['projects/ic-project-1/files/image.png'] }),
    name: '历史画布工程',
    media: 2,
  },
  cy: { archive: cyArchive(), missing: cyArchive({ audioMember: false }), name: '历史图书工程', media: 3 },
  jm: {
    archive: jmArchive(),
    missing: jmArchive({ omit: ['人物参考.mp4'] }),
    name: '历史口播任务',
    media: 6,
  },
}
type Kind = keyof typeof samples
type Scenario = {
  page: Page
  webBase: string
  apiBase: string
  workspaceId: string
  kind: Kind
  cookie: string
  actor: string
}
const apiPath = (s: Scenario) => '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/' + s.kind
async function linked(s: Scenario) {
  const { page, webBase, cookie, apiBase, actor } = s
  const scripts = await bundle(['host', 'shared'])
  const html = readFileSync(new URL('../public/history-import/index.html', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../public/history-import/history.css', import.meta.url), 'utf8')
  const detail = (await permissionApiRequest(apiBase, apiPath(s) + '/projects', { cookie })).body
  const projectId = (detail.projects as { id: string }[])[0]!.id
  const scope = { actor, detail, projectId }
  await page.route(webBase + '/history-import/**', (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.slice('/history-import'.length)
    if (path === '/index.html')
      return route.fulfill({
        contentType: 'text/html',
        headers: { 'Cache-Control': 'no-store' },
        body: html.replace(
          />\s*null\s*<\/script>/u,
          () => '>' + JSON.stringify(scope).replaceAll('<', '\\u003c') + '</script>',
        ),
      })
    if (path === '/history.css') return route.fulfill({ contentType: 'text/css', body: css })
    const script = scripts.get(path)
    return script ? route.fulfill({ contentType: 'text/javascript', body: script }) : route.fallback()
  })
  await page.goto(
    webBase + '/history-import/index.html?workspaceId=' + s.workspaceId + '&workbench=' + s.kind,
  )
}
async function checkFile(page: Page, buffer: Buffer) {
  await page
    .getByLabel('历史工程包')
    .setInputFiles({ name: '历史.zip', mimeType: 'application/zip', buffer }, { timeout: 6000 })
  await page.getByRole('button', { name: '开始预检' }).click()
}
async function verifyRecord(s: Scenario) {
  const { page, apiBase, cookie, kind } = s
  const example = samples[kind]
  await expect(page.getByRole('heading', { name: example.name })).toBeVisible()
  const id = await page.getByLabel('导入记录编号').inputValue()
  expect(id).toMatch(/^imp_/u)
  const result = await permissionApiRequest(apiBase, apiPath(s) + '/imports/' + id, { cookie })
  expect(result.status).toBe(200)
  const record = result.body.import as {
    project: { id: string }
    report: { media: { assetId: string; sha256: string; platformVersionId: string; referenceId: string }[] }
  }
  const { projects } = await listProjects(apiBase, cookie, s.workspaceId, kind)
  expect(projects.filter((p) => p.name === example.name).map((p) => p.id)).toEqual([record.project.id])
  const assets = await permissionApiRequest(
    apiBase,
    apiPath(s) + '/projects/' + record.project.id + '/assets',
    { cookie },
  )
  expect(assets.status).toBe(200)
  expect(record.report.media).toHaveLength(example.media)
  await page.getByText('媒体引用（' + example.media + '）').click()
  for (const m of record.report.media) {
    expect(assets.body.assets).toContainEqual(
      expect.objectContaining({
        id: m.assetId,
        projectId: record.project.id,
        currentVersion: expect.objectContaining({ versionId: m.platformVersionId, sha256: m.sha256 }),
      }),
    )
    await expect(page.getByText(m.referenceId, { exact: false }).first()).toBeVisible()
  }
  return { id, projectId: record.project.id }
}
async function flow(s: Scenario, mode: string) {
  const { page, kind, apiBase, cookie, workspaceId } = s
  const sample = samples[kind]
  const before = await listProjects(apiBase, cookie, workspaceId, kind)
  const confirm = page.getByRole('button', { name: '确认导入' })
  if (kind === 'ic') {
    await checkFile(page, unsupportedArchive())
    await expect(page.getByText(/不受支持的历史工程归档格式/)).toBeVisible()
    await expect(confirm).toBeHidden()
    await checkFile(page, icTraversalArchive())
    await expect(page.getByRole('heading', { name: '未通过预检' })).toBeVisible()
    await expect(confirm).toBeHidden()
  }
  await checkFile(page, sample.missing)
  await expect(page.getByText(/缺失媒体 ·/u).first()).toBeVisible()
  await expect(confirm).toBeHidden()
  if (kind === 'cy') {
    await page.screenshot({ path: '../../.cache/history/' + mode + '-missing.png', fullPage: true })
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '下载预检报告' }).click(),
    ])
    expect(readFileSync(await download.path(), 'utf8')).toContain('缺失媒体')
  }
  await checkFile(page, sample.archive)
  await expect(page.getByRole('heading', { name: '预检通过' })).toBeVisible()
  expect(await listProjects(apiBase, cookie, workspaceId, kind)).toEqual(before)
  if (kind === 'ic') {
    await page.route(
      '**/imports/confirm',
      async (route) => {
        const result = await route.fetch({ maxRedirects: 0 })
        expect(result.ok()).toBeTruthy()
        await route.abort('failed')
      },
      { times: 1 },
    )
    await confirm.click()
    await expect(page.getByText(/未取得完整回执/u)).toBeVisible()
  }
  await confirm.click()
  const receipt = await verifyRecord(s)
  await page.screenshot({ path: '../../.cache/history/' + mode + '-' + kind + '.png', fullPage: true })
  await page.reload()
  await expect(page.getByText(receipt.id, { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '打开工程' }).click()
  await expect(page).toHaveURL(new RegExp(receipt.projectId))
  await expect(
    page.getByTestId({ ic: 'image-workflows-page', cy: 'editor-page', jm: 'narration-page' }[kind]),
  ).toContainText(sample.name)
  return receipt
}
test('PL-006 三台同源预检、确认和回查导入报告', async ({ page }) => {
  const service = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = service
    const { accounts, workspaces } = await prepareWebPermissions(apiBase)
    const { email, userId, cookie } = accounts.multi
    const actor = createHash('sha256').update(userId).digest('hex')
    await blockExternal(page, webBase, blocked)
    await loginBrowserAccount(page, webBase, email)
    for (const kind of ['ic', 'cy', 'jm'] as const) {
      const s = { apiBase, webBase, page, workspaceId: workspaces.multi, kind, actor, cookie }
      await linked(s)
      const receipt = await flow(s, 'html')
      const holds = service.assets.holdEvents.length
      const uploads = service.assets.requests.filter((r) => r.pathname === '/v1/storage/uploads').length
      if (kind === 'ic') {
        await page.goto(webBase + '/history-import?workbench=ic&workspaceId=' + workspaces.multi)
      } else {
        await page.goto(webBase + '/workbench/' + kind + '?workspaceId=' + workspaces.multi)
        await page.getByRole('link', { name: '导入历史工程', exact: true }).first().click({ timeout: 6000 })
      }
      expect(await flow(s, 'react')).toEqual(receipt)
      expect(service.assets.holdEvents).toHaveLength(holds)
      expect(service.assets.requests.filter((r) => r.pathname === '/v1/storage/uploads')).toHaveLength(
        uploads,
      )
    }
    expect(blocked).toEqual([])
  } finally {
    await service.close()
  }
})

test('PL-006 预检后撤写权，跨空间及错工作台不得创建或持有', async ({ page }) => {
  const service = await startWebServices()
  try {
    const { apiBase, webBase, blocked, assets } = service
    const { accounts, workspaces } = await prepareWebPermissions(apiBase)
    const { cookie, userId, email } = accounts.invitee
    const workspaceId = workspaces.multi
    await assignMemberByEmail(apiBase, workspaceId, email, 'member')
    await assignMemberByEmail(apiBase, workspaces.cy, email, 'member')
    const original = await listProjects(apiBase, cookie, workspaceId, 'cy')
    const adjacent = await listProjects(apiBase, cookie, workspaces.cy, 'cy')
    await blockExternal(page, webBase, blocked)
    await loginBrowserAccount(page, webBase, email)
    const url = webBase + '/history-import?workbench=cy&workspaceId=' + workspaceId
    await page.goto(url)
    const confirm = page.getByRole('button', { name: '确认导入' })
    await checkFile(page, icArchive())
    await expect(page.getByText(/不能导入到 cy 工作台/u)).toBeVisible()
    await expect(confirm).toBeHidden()
    const p = page.waitForResponse((r) => r.url().endsWith('/imports/preflight'))
    await checkFile(page, cyArchive())
    const { preflight } = (await (await p).json()) as { preflight: { id: string } }
    await expect(confirm).toBeVisible()
    const holds = assets.holdEvents.length
    const uploads = assets.requests.filter((r) => r.pathname === '/v1/storage/uploads').length
    const submit = (space: string, kind: string) =>
      permissionApiRequest(
        apiBase,
        '/v1/workbench/workspaces/' + space + '/workbenches/' + kind + '/imports/confirm',
        {
          cookie,
          method: 'POST',
          body: { preflightId: preflight.id, archiveBase64: cyArchive().toString('base64') },
        },
      )
    expect((await submit(workspaces.cy, 'cy')).status).toBe(404)
    expect((await submit(workspaceId, 'jm')).status).toBe(404)
    await updateMemberRole(apiBase, accounts.multi.cookie, workspaceId, userId, 'viewer')
    expect((await submit(workspaceId, 'cy')).status).toBe(403)
    await confirm.click()
    await expect(confirm).toBeHidden()
    await page.reload()
    await expect(page.getByText('当前仅可查看导入记录。')).toBeVisible()
    expect((await listProjects(apiBase, accounts.multi.cookie, workspaceId, 'cy')).projects).toEqual(
      original.projects,
    )
    expect(await listProjects(apiBase, cookie, workspaces.cy, 'cy')).toEqual(adjacent)
    expect(assets.holdEvents).toHaveLength(holds)
    expect(assets.requests.filter((r) => r.pathname === '/v1/storage/uploads')).toHaveLength(uploads)
    expect(blocked).toEqual([])
  } finally {
    await service.close()
  }
})
