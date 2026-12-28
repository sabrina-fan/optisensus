import { expect } from '@playwright/test'
import type { ModelWebServices } from './sh-004-models-web-services.mts'
import { createProject, grantEntitlement, permissionApiRequest } from './permissions-web-api.mts'

async function roles(s: ModelWebServices, path: string, body?: unknown) {
  const response = await permissionApiRequest(
    s.apiBase,
    '/v1/workspaces/' + s.workspaceId + '/roles' + path,
    { cookie: s.adminCookie, method: body ? 'POST' : 'GET', body },
  )
  expect(response.status).toBe(200)
  return response.body
}

export async function migrate(s: ModelWebServices) {
  await grantEntitlement(s.apiBase, s.ownerCookie, s.workspaceId, 'jm')
  const jm = await createProject(s.apiBase, s.ownerCookie, s.workspaceId, 'jm', '只读样例')
  const plan = await roles(s, '/preview')
  await roles(s, '/activate', { revision: plan.revision })
  const rows = plan.rows as { workbench: string; entitlementId: string; userId: string }[]
  async function set(workbench: string, role: string | null) {
    const entitlementId = rows.find((row) => row.workbench === workbench)?.entitlementId
    await roles(s, '/assign', { workbench, entitlementId, userId: s.memberUserId, role })
  }
  await set('ic', 'admin')
  await set('jm', 'viewer')
  return { set, projects: { ...s.projects, jm: jm.id } }
}
