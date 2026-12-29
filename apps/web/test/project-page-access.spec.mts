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

function reply(path: string, cookie: string | undefined) {
  const session = cookie?.split('=')[1]
  if (!session || session === 'expired') return [401, {}] as const
  if (session === 'reset' && path !== list) return [403, { code: 'PASSWORD_CHANGE_REQUIRED' }] as const
  if (session === 'platform') return [200, { status: 'ok', workspaces: [] }] as const
  if (session === 'list-down' && path === list) return [503, {}] as const
  const admin = session === 'admin'
  const role = admin ? 'admin' : session === 'member' ? 'member' : 'viewer'
  const bench = { ...entry, role, canConfigure: admin, canManageMembers: admin, canWrite: role !== 'viewer' }
  if (path === list)
    return [200, { status: 'ok', workspaces: [{ ...workspace, workbenches: [bench] }] }] as const
  if (session === 'revoked') return [403, {}] as const
  if (session === 'down') return [503, {}] as const
  const selected = session === 'wrong-space' ? { ...workspace, id: 'other' } : workspace
  return [
    200,
    { status: 'ok', workspace: selected, ...bench, projects: [{ ...project, canWrite: admin }] },
  ] as const
}

async function startSite() {
  const requests: string[] = []
  const api = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url !== list && req.url !== projects) {
      res.writeHead(404).end('{}')
      return
    }
    requests.push(req.url)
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
  for (const tool of ['animation', 'books']) {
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
    expect.soft(site.requests.sort(), tool).toEqual([list, projects].sort())
  }
  const menu = page.getByRole('button', { name: /项目导航/u })
  await menu.press('Enter')
  await expect(page.getByRole('navigation', { name: '项目导航' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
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
  ] as const) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: session, url: site.url }])
    await page.goto(site.url + path)
    if (expected === 'denied') {
      await expect(page.getByTestId('animation-denied')).toBeVisible({ timeout: 2000 })
      await expect(page.getByTestId('animation-page')).toHaveCount(0)
    } else {
      await expect(page.getByTestId('animation-page')).toHaveAttribute('data-can-write', expected)
    }
  }
})
