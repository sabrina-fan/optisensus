import { chromium, expect, test, type TestInfo } from '@playwright/test'
import { createHash, X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { provisionTestSpace } from '../../../infrastructure/database/src/index.mts'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { startLocalTlsGrantProxy } from '../../api/test/support/local-tls-grant-proxy.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
  removeMember,
} from './support/permissions-web-api.mts'

import { startWebPlatformCombined } from './support/web-platform-combined.mts'

async function workspaceFor(api: string) {
  const owner = await createSessionAccount(api, 'studio-owner@example.test', '创作员工甲')
  const peer = await createSessionAccount(api, 'studio-peer@example.test', '创作员工乙')
  const id = await createWorkspace(api, owner.email, '工程剪辑工作空间')
  await grantEntitlement(api, owner.cookie, id, 'cy')
  await createProject(api, owner.cookie, id, 'cy', '合成剪辑项目')
  return { id, owner, peer }
}

async function emptyShelf(services: WebServices, id: string, cookie: string, info: TestInfo) {
  const { webBase, blocked } = services
  const cleanup = new AsyncDisposableStack()
  try {
    const tls = await startLocalTlsGrantProxy(() => webBase, webBase)
    cleanup.defer(() => tls.close())
    const cert = new X509Certificate(await readFile(tls.caCertPath))
    const pin = createHash('sha256')
      .update(cert.publicKey.export({ type: 'spki', format: 'der' }))
      .digest('base64')
    const browser = await chromium.launch({ args: ['--ignore-certificate-errors-spki-list=' + pin] })
    cleanup.defer(() => browser.close())
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1180, height: 760 } })
    await blockExternal(page, tls.tlsUrl, blocked)
    const split = cookie.indexOf('=')
    await page
      .context()
      .addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: tls.tlsUrl }])
    const url = tls.tlsUrl + '/api/workbench/workspaces/' + id + '/workbenches/cy/bundles'
    const response = page.waitForResponse(url, { timeout: 15000 })
    await page.goto(tls.tlsUrl + '/workbench/cy?workspaceId=' + id)
    const listing = await response
    const project = page.getByTestId('detail-project-item')
    await project.getByText('更多创作', { exact: true }).click()
    await expect(project.getByRole('link', { name: '工程剪辑', exact: true })).toBeVisible()
    await project.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: info.outputPath('cy-empty.png'), animations: 'disabled' })
    expect(listing.status()).toBe(200)
    expect(await listing.json()).toEqual({ items: [], canWrite: true })
    await expect(page.getByRole('region', { name: '随包资料' })).toHaveCount(0)
    await expect(page.getByText('暂时无法读取资料，请刷新列表核对。')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await cleanup.disposeAsync()
  }
}

test('UI-003 工程剪辑入口空资料正常，双员工授权、只读与撤权按真实 HTTP 生效', async () => {
  const services = await startWebServices()
  try {
    const api = services.apiBase
    const { id, owner, peer } = await workspaceFor(api)
    const path = '/v1/workbench/workspaces/' + id + '/workbenches/cy/bundles'
    const list = (cookie: string) => permissionApiRequest(api, path, { cookie })
    expect((await list(peer.cookie)).status).toBe(403)
    const result = await list(owner.cookie)
    expect.soft(result.status, typeof result.body.code === 'string' ? result.body.code : 'owner').toBe(200)
    await emptyShelf(services, id, owner.cookie, test.info())
    expect(result.body).toEqual({ items: [], canWrite: true })
    const invite = await inviteMember(api, owner.cookie, id, peer.email, 'viewer')
    await acceptInvitation(api, peer.cookie, invite)
    const viewer = await list(peer.cookie)
    expect(viewer.status).toBe(200)
    expect(viewer.body).toEqual({ items: [], canWrite: false })
    const write = await permissionApiRequest(api, path + '/item/copy', {
      method: 'POST',
      cookie: peer.cookie,
      body: { requestId: 'copy' },
    })
    expect(write.status).toBe(403)
    await removeMember(api, owner.cookie, id, peer.userId)
    expect((await list(peer.cookie)).status).toBe(403)
    expect((await list(owner.cookie)).status).toBe(200)
  } finally {
    await services.close()
  }
})

for (const stage of ['postgres', 'provision', 'web'] as const) {
  test('UI-003 启动失败立即清理已取得的资源 ' + stage, async () => {
    const platform = await startWebPlatformCombined()
    const fault = new Error('synthetic ' + stage)
    let container: TestPostgres | undefined
    let apiBase: string | undefined
    let stopped = false
    let closed = false
    try {
      const start = startWebServices(
        {},
        {
          platform: async () => ({
            ...platform,
            close: async () => {
              await platform.close()
              closed = true
            },
          }),
          postgres: async () => {
            if (stage === 'postgres') throw fault
            const db = await startTestPostgres()
            container = db
            return {
              ...db,
              stop: async () => {
                await db.stop()
                stopped = true
              },
            }
          },
          provision:
            stage === 'web'
              ? provisionTestSpace
              : async () => {
                  throw fault
                },
          web: async (_port, base) => {
            apiBase = base
            throw fault
          },
        },
      )
      await expect(start).rejects.toBe(fault)
      expect.soft(closed).toBe(true)
      expect(stopped).toBe(stage !== 'postgres')
      if (stage === 'web') {
        expect(apiBase).toBeDefined()
        await expect(fetch(apiBase + '/health', { signal: AbortSignal.timeout(1500) })).rejects.toThrow()
      }
      await expect(fetch(platform.url + '/ready', { signal: AbortSignal.timeout(1500) })).rejects.toThrow()
    } finally {
      if (!closed) await platform.close()
      if (!stopped) await container?.stop()
    }
  })
}

test('UI-003 子进程隔离宿主的未授权数据库角色和错误的 imports 地址', async () => {
  const keys = ['IMPORTS', 'LIBRARY', 'WORKFLOWS', 'BOOKS', 'JM', 'OBSERVABILITY']
    .map((role) => 'OPTISENSUS_' + role + '_DATABASE_URL')
    .filter((key) => !Object.hasOwn(process.env, key))
  for (const key of keys) process.env[key] = 'invalid-host-configuration'
  try {
    const services = await startWebServices()
    try {
      const { id, owner } = await workspaceFor(services.apiBase)
      const response = await permissionApiRequest(
        services.apiBase,
        '/v1/workbench/workspaces/' + id + '/workbenches/cy/bundles',
        { cookie: owner.cookie },
      )
      expect(response.status).toBe(200)
      expect(response.body).toEqual({ items: [], canWrite: true })
    } finally {
      await Promise.all([services.close(), services.close()])
    }
  } finally {
    for (const key of keys) delete process.env[key]
  }
})
