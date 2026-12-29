import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, test as base } from '@playwright/test'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'

const list = '/v1/workbench/workbenches'
const projects = '/v1/workbench/workspaces/space/workbenches/cy/projects'
const workspace = { id: 'space', name: '合成空间' }
const project = { id: 'film', name: '样片', version: 1, updatedAt: '2026-01-01T00:00:00Z', canWrite: false }
const entry = {
  workbench: 'cy',
  label: 'CY 工作台',
  role: 'viewer',
  canConfigure: false,
  canManageMembers: false,
  entitlementId: 'cy-demo',
  canWrite: false,
  projects: [project],
}

function authorization(session: string) {
  const admin = session === 'admin'
  const role = admin ? 'admin' : session === 'member' ? 'member' : 'viewer'
  const workbench = session === 'ic' || session === 'jm' ? session : 'cy'
  return {
    ...entry,
    workbench,
    role,
    canConfigure: admin,
    canManageMembers: admin,
    canWrite: role !== 'viewer',
  }
}

function reply(path: string, cookie: string | undefined) {
  const session = cookie?.split('=')[1]
  if (!session || session === 'expired') return [401, {}] as const
  if (path !== list) return projectReply(session)
  if (session === 'list-down') return [503, {}] as const
  const workspaces = session === 'platform' ? [] : [{ ...workspace, workbenches: [authorization(session)] }]
  return [200, { status: 'ok', workspaces }] as const
}

function projectReply(session: string) {
  if (session === 'reset') return [403, { code: 'PASSWORD_CHANGE_REQUIRED' }] as const
  if (session === 'revoked' || session === 'platform') return [403, {}] as const
  if (session === 'down') return [503, {}] as const
  const bench = authorization(session)
  const selected = session === 'wrong-space' ? { ...workspace, id: 'other' } : workspace
  const entitlementId = session === 'wrong-grant' ? 'other' : bench.entitlementId
  return [
    200,
    {
      status: 'ok',
      workspace: selected,
      ...bench,
      entitlementId,
      projects: [{ ...project, canWrite: session === 'admin' }],
    },
  ] as const
}

async function startSite() {
  const requests: string[] = []
  let revoked = false
  const api = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (
      req.url !== list &&
      req.url !== projects &&
      req.url !== projects.replace('/cy/', '/ic/') &&
      req.url !== projects.replace('/cy/', '/jm/')
    ) {
      res.writeHead(404).end('{}')
      return
    }
    requests.push(req.url)
    if (revoked) {
      res.writeHead(403).end('{}')
      return
    }
    const [status, body] = reply(req.url, req.headers.cookie)
    res.writeHead(status).end(JSON.stringify(body))
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  try {
    const address = api.address()
    if (!address || typeof address === 'string') throw new Error('无法启动合成服务')
    const web = await startOnFreePort({
      args: [webEntry],
      cwd: webDir,
      label: '项目页面授权',
      env: (port) => ({
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: 'http://127.0.0.1:' + address.port,
      }),
      health: (port) => 'http://127.0.0.1:' + port + '/api/health',
    })
    return {
      url: 'http://127.0.0.1:' + web.port,
      requests,
      revoke() {
        revoked = true
      },
      async stop() {
        await web.running.stop()
        api.close()
      },
    }
  } catch (error) {
    api.close()
    throw error
  }
}

const test = base.extend<{ site: Awaited<ReturnType<typeof startSite>> }>({
  site: async ({ page }, use) => {
    const site = await startSite()
    const blocked: string[] = []
    try {
      await blockExternal(page, site.url, blocked)
      await use(site)
      expect(blocked).toEqual([])
    } finally {
      await site.stop()
    }
  },
})

test('CY 项目直达只读一次授权列表，保留项目权限和工作台返回', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'viewer', url: site.url }])
  for (const tool of ['animation', 'editor', 'history', 'manuscript', 'preview', 'script-pairing', 'books']) {
    site.requests.length = 0
    await page.goto(site.url + '/workbench/cy/projects/film/' + tool + '?workspaceId=space')
    await expect(page.locator('[data-project-id="film"][data-workspace-id="space"]')).toHaveAttribute(
      'data-can-write',
      'false',
    )
    await expect(page.getByTestId('back-to-workbench')).toHaveAttribute(
      'href',
      '/workbench/cy?workspaceId=space',
    )
    await expect(page.locator('a[data-nav-workbench][aria-current="page"]:visible')).toHaveAttribute(
      'href',
      '/workbench/cy?workspaceId=space',
    )
    expect.soft(site.requests.sort(), tool).toEqual([list, projects].sort())
  }
  const menu = page.getByRole('button', { name: /项目导航/u })
  await menu.press('Enter')
  await expect(page.getByRole('navigation', { name: '项目导航' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await page.getByTestId('book-studio-page-shell').locator('header').first().screenshot({
    path: '../../.cache/ux-matrix-1229/project-header.png',
    animations: 'disabled',
  })
})

test('同项目按本次授权取详情，平台身份不代替逐台授权，拒绝错空间响应', async ({ page, site }) => {
  const path = '/workbench/cy/projects/film/animation'
  for (const [session, expected] of [
    ['admin', 'true'],
    ['member', 'false'],
    ['viewer', 'false'],
    ['platform', 'denied'],
    ['revoked', 'denied'],
    ['wrong-space', 'denied'],
    ['wrong-grant', 'denied'],
  ] as const) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: session, url: site.url }])
    await page.goto(site.url + path)
    if (expected === 'denied') {
      await expect(page.getByTestId('animation-denied')).toBeVisible({ timeout: 2000 })
      await expect(page.getByTestId('animation-page')).toHaveCount(0)
      if (session === 'wrong-space')
        await page.getByTestId('animation-denied').screenshot({
          path: '../../.cache/ux-matrix-1229/project-denied.png',
          animations: 'disabled',
        })
    } else {
      await expect(page.getByTestId('animation-page')).toHaveAttribute('data-can-write', expected)
    }
  }
})

test('直达预览保留当前台和素材版本，CY 专页不接收其他台项目', async ({ page, site }) => {
  for (const bench of ['ic', 'jm']) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: bench, url: site.url }])
    const prefix = site.url + '/workbench/' + bench + '/projects/film/'
    site.requests.length = 0
    await page.goto(prefix + 'preview?workspaceId=space&assetId=clip&versionId=v9')
    await expect(page.locator('a[data-nav-workbench][aria-current="page"]:visible')).toHaveAttribute(
      'href',
      '/workbench/' + bench + '?workspaceId=space',
    )
    await expect(page.getByTestId('preview-version-info')).toContainText('v9')
    await expect(page.getByTestId('back-to-workbench')).toHaveAttribute(
      'href',
      '/workbench/' + bench + '?workspaceId=space',
    )
    expect.soft(site.requests.sort()).toEqual([list, projects.replace('/cy/', '/' + bench + '/')].sort())
    await page.goto(prefix + 'editor?workspaceId=space')
    await expect(page.getByTestId('editor-denied')).toBeVisible()
  }
})

test('非法空间、缺失项目与服务故障保留各页失败和返回入口', async ({ page, site }) => {
  for (const [session, path, state] of [
    ['viewer', 'film/books?workspaceId=missing', 'book-studio-denied'],
    ['viewer', 'film/editor?workspaceId=%2F', 'editor-denied'],
    ['viewer', 'missing/history', 'history-denied'],
    ['list-down', 'film/manuscript', 'manuscript-unavailable'],
    ['down', 'film/script-pairing', 'script-pairing-unavailable'],
    ['revoked', 'film/preview', 'preview-denied'],
  ] as const) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: session, url: site.url }])
    await page.goto(site.url + '/workbench/cy/projects/' + path)
    await expect(page.getByTestId(state)).toBeVisible()
    await expect(page.getByTestId('back-to-overview')).toHaveAttribute('href', '/workbench')
  }
})

test('缺会话、登录过期与强制改密按原路径跳转', async ({ page, site }) => {
  for (const [session, target, reads] of [
    ['', '/login', 0],
    ['expired', '/login', 1],
    ['reset', '/change-password', 2],
  ] as const) {
    site.requests.length = 0
    const response = await page.request.get(site.url + '/workbench/cy/projects/film/animation', {
      headers: session ? { cookie: 'better-auth.session_token=' + session } : {},
      maxRedirects: 0,
    })
    expect(response.status()).toBe(307)
    expect(response.headers().location).toBe(target)
    expect(site.requests).toHaveLength(reads)
  }
})

test('同一会话撤权后刷新不复用上次列表', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'admin', url: site.url }])
  await page.goto(site.url + '/workbench/cy/projects/film/books?workspaceId=space')
  await expect(page.getByTestId('book-studio-page-shell')).toHaveAttribute('data-can-write', 'true')
  site.revoke()
  site.requests.length = 0
  await page.reload()
  await expect(page.getByTestId('book-studio-denied')).toBeVisible()
  expect(site.requests).toEqual([list])
})
