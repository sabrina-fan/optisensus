import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, test as base } from '@playwright/test'
import { startOnFreePort } from '../../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './identity-fixtures.mts'
import { blockExternal } from './identity-web-support.mts'

export const list = '/v1/workbench/workbenches'
export const projects = '/v1/workbench/workspaces/space/workbenches/cy/projects'
const paths = new Set([list, projects, projects.replace('/cy/', '/ic/'), projects.replace('/cy/', '/jm/')])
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
  const admin = session === 'admin' || session === 'jm-user-a' || session.startsWith('ic-user-')
  const role = admin ? 'admin' : session === 'member' ? 'member' : 'viewer'
  const workbench = session.split('-')[0]
  return {
    ...entry,
    workbench: workbench === 'jm' || workbench === 'ic' ? workbench : 'cy',
    role,
    canConfigure: admin,
    canManageMembers: admin,
    canWrite: role !== 'viewer',
    projects:
      session === 'unlisted'
        ? []
        : [
            {
              ...project,
              name: session.startsWith('jm-user-') ? (admin ? '甲样片' : '乙样片') : project.name,
              canWrite: admin,
            },
          ],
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

function changedGrant(session: string) {
  switch (session) {
    case 'changed-role':
      return { role: 'admin' }
    case 'changed-members':
      return { canManageMembers: true }
    case 'changed-configure':
      return { canConfigure: true }
    case 'changed-write':
      return { canWrite: true }
    default:
      return {}
  }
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
      ...changedGrant(session),
      entitlementId,
      projects: [
        {
          ...project,
          ...bench.projects[0],
          version: session === 'changed-version' ? 2 : 1,
          canWrite: bench.projects[0]?.canWrite || session === 'changed-project',
        },
      ],
    },
  ] as const
}

function loginReply(cookie: string | undefined, logins: string[]) {
  const id = cookie?.split('=')[1] ?? ''
  logins.push(id)
  return JSON.stringify({
    user: { id },
    session: { userId: id, id: 'synthetic', expiresAt: '2099-01-01T00:00:00Z' },
  })
}

function projectApi() {
  const requests: string[] = []
  const credentials: string[] = []
  const identityCredentials: string[] = []
  const logins: string[] = []
  let revoked = false
  const api = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/v1/workbench') {
      const cookie = req.headers.cookie ?? ''
      identityCredentials.push(cookie)
      if (
        !/^(?:__Secure-)?better-auth\.session_token=[a-z-]{2,24}$/.test(cookie) ||
        cookie.endsWith('=expired')
      ) {
        res.writeHead(401).end('{}')
        return
      }
      const id = createHash('sha256').update(cookie).digest('hex')
      const user = { id, name: '合成成员', email: 'example@example.test', role: 'user' }
      res.writeHead(200).end(JSON.stringify({ status: 'ok', user, entry: { id: 'home', protected: true } }))
      return
    }
    if (req.url === '/api/auth/get-session') {
      res.writeHead(200).end(loginReply(req.headers.cookie, logins))
      return
    }
    if (!req.url || !paths.has(req.url)) {
      res.writeHead(404).end('{}')
      return
    }
    credentials.push(req.headers.cookie ?? '')
    requests.push(req.url)
    if (revoked) {
      res.writeHead(403).end('{}')
      return
    }
    const [status, body] = reply(req.url, req.headers.cookie)
    res.writeHead(status).end(JSON.stringify(body))
  })
  return {
    api,
    requests,
    credentials,
    identityCredentials,
    logins,
    revoke() {
      revoked = true
    },
  }
}

async function startSite() {
  const { api, ...observations } = projectApi()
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
      ...observations,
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

export const test = base.extend<{ site: Awaited<ReturnType<typeof startSite>> }>({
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
