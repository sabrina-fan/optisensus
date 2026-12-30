import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, test } from '@playwright/test'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'

const workspace = { id: 'ws_home', name: '回访工作空间' }
const bench = {
  workbench: 'jm',
  label: '即梦工作台',
  role: 'viewer',
  entitlementId: 'grant_home',
  canConfigure: false,
  canManageMembers: false,
  canWrite: false,
  projects: [],
}
const listing = '/v1/workbench/workbenches'
const projects = '/v1/workbench/workspaces/ws_home/workbenches/jm/projects'
let mode: 'ready' | 'failed' | 'denied' = 'ready'
const reads: string[] = []
const api = createServer((req, res) => {
  const path = req.url ?? ''
  reads.push(req.method + ' ' + path)
  res.setHeader('Content-Type', 'application/json')
  if (path === listing)
    return res.end(JSON.stringify({ status: 'ok', workspaces: [{ ...workspace, workbenches: [bench] }] }))
  if (path === '/v1/workbench')
    return res.end(
      JSON.stringify({
        status: 'ok',
        user: { id: 'u_home', name: '合成成员', email: 'home@example.test' },
        entry: { id: 'home', protected: true },
      }),
    )
  if (path === projects && mode === 'ready')
    return res.end(JSON.stringify({ status: 'ok', ...bench, workspace }))
  res.statusCode = path !== projects ? 404 : mode === 'failed' ? 503 : 403
  return res.end('{}')
})
let web: Awaited<ReturnType<typeof startOnFreePort>>
let origin: string
const blocked: string[] = []
test.beforeAll(async () => {
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const address = api.address()
  if (!address || typeof address === 'string') throw Error('本机测试接口未启动')
  web = await startOnFreePort({
    args: [webEntry],
    cwd: webDir,
    label: '工作台访问恢复',
    env: (port) => ({
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: 'http://127.0.0.1:' + address.port,
    }),
    health: (port) => 'http://127.0.0.1:' + port + '/api/health',
  })
  origin = 'http://127.0.0.1:' + web.port
})
test.afterAll(async () => {
  api.close()
  await web?.running.stop()
})
test.beforeEach(async ({ page }) => {
  await blockExternal(page, origin, blocked)
  await page
    .context()
    .addCookies([{ name: 'better-auth.session_token', value: 'synthetic-session', url: origin }])
  reads.length = 0
})
test.afterEach(() => expect(blocked).toEqual([]))

const route = '/workbench/jm?workspaceId=ws_home&projectId=prj_removed'
test('UI-UX-ALL 详情导航沿用本次授权目录，失效项目不代开', async ({ page }) => {
  mode = 'ready'
  await page.goto(origin + route)
  await expect(page.getByTestId('detail-project-empty')).toBeVisible()
  await expect(page.getByText(/该项目不可用/)).toBeVisible()
  expect(reads.filter((r) => r === 'GET ' + listing)).toHaveLength(1)
})

test('UI-UX-ALL 详情读取失败原地重试，撤权后不再显示项目或重试', async ({ page }, info) => {
  mode = 'failed'
  const checks: string[] = []
  const scope = origin + projects.replace('/v1/', '/api/')
  page.on('request', (request) => {
    if (request.url() === scope) checks.push(request.method())
  })
  const details = () => reads.filter((r) => r === 'GET ' + projects)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(origin + route)
  await expect(page.getByTestId('workbench-detail-unavailable')).toBeVisible()
  await page.screenshot({ path: info.outputPath('unavailable.png') })
  const retry = page.getByRole('link', { name: '重试' })
  await expect(retry).toBeVisible()
  expect(details()).toHaveLength(1)
  expect(checks).toEqual([])
  mode = 'ready'
  const checked = page.waitForResponse(scope)
  await retry.press('Enter')
  expect((await checked).status()).toBe(200)
  expect(checks).toEqual(['GET'])
  await expect(page).toHaveURL(origin + route)
  await expect(page.getByTestId('detail-project-empty')).toBeVisible()
  await expect(page.getByText(/该项目不可用/)).toBeVisible()
  await page.screenshot({ path: info.outputPath('empty.png') })
  mode = 'denied'
  await page.reload()
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  await expect(retry).toHaveCount(0)
  await expect(page.getByText(workspace.name)).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('denied.png') })
  // 失败、重试、撤权各渲染一次，只有重试成功后浏览器另行复核一次权限。
  expect(checks).toEqual(['GET'])
  expect(details().length - checks.length).toBe(3)
  expect(reads.filter((r) => !r.startsWith('GET '))).toEqual([])
})
