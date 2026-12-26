import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startAssistantWebServices, type AssistantWebServices } from './support/ic-010-assistant-services.mts'
import {
  createCanvasInAssistantLab,
  createGrantInAssistantLab,
  loginAssistantOwner,
  openAssistantLab,
  runAssistantUpdateAndUndo,
  verifyForbiddenAndRevoke,
  verifyViewerIsolation,
} from './support/ic-010-assistant-web-flow.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'

let services: AssistantWebServices
let ownerGrantId = ''

type Traffic = { all: () => string; flush: () => Promise<void> }

function recordResponses(page: Page): Traffic {
  const bodies: string[] = []
  const pending: Promise<void>[] = []
  page.on('response', (response) => {
    const contentType = response.headers()['content-type'] ?? ''
    if (!contentType.includes('application/json')) return
    pending.push(
      response
        .text()
        .then((body) => {
          bodies.push(body)
        })
        .catch(() => undefined),
    )
  })
  return {
    all: () => bodies.join('\n'),
    flush: async () => {
      await Promise.allSettled(pending)
    },
  }
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startAssistantWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('IC-010 所有者授权、调用网关、确认撤销、越界拒绝与撤权立即生效', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordResponses(page)
  await loginAssistantOwner(page, services)
  await openAssistantLab(page, services)
  await createCanvasInAssistantLab(page, services)
  const grant = await createGrantInAssistantLab(page, services)
  ownerGrantId = grant.grantId
  const listed = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/canvases`,
    { headers: { Cookie: services.ownerCookie } },
  )
  const listedBody = (await listed.json()) as { canvases?: Array<{ id: string }> }
  expect(listedBody.canvases?.[0]?.id ?? '').not.toBe('')
  await runAssistantUpdateAndUndo(page, grant.grantId)
  await verifyForbiddenAndRevoke(page, services, grant)
  await traffic.flush()
  const html = await page.content()
  expect(html).not.toContain(grant.token)
  expect(html).not.toContain(services.namespace)
  expect(html).not.toContain('tokenHash')
  expect(html).not.toContain('ownerNamespace')
  const apiBodies = traffic.all()
  expect(apiBodies).not.toContain(services.namespace)
  expect(apiBodies).not.toContain('tokenHash')
  expect(apiBodies).not.toContain('token_hash')
  expect(apiBodies).not.toContain('ownerNamespace')
  expect(apiBodies).not.toContain('owner_namespace')
  expect(apiBodies).not.toContain('synthetic-secret-vendor-l')
  expect(blocked).toEqual([])
  const usage = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/usage/summary`,
    { cookie: services.ownerCookie },
  )
  expect(usage.status).toBe(200)
  const reservations = usage.body.reservations as { userId: string; model: string; unit: string }[]
  expect(
    reservations
      .filter((row) => row.userId === services.ownerUserId && row.unit === 'provider_fee_micros')
      .map((row) => row.model)
      .sort(),
  ).toEqual(['vendor-l-canvas-update-forbidden-v1', 'vendor-l-canvas-update-v1'])
})

test('IC-010 只读成员看不到他人授权与审计，写操作入口不可用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordResponses(page)
  await verifyViewerIsolation(page, services)
  await traffic.flush()
  const html = await page.content()
  expect(html).not.toContain(ownerGrantId)
  expect(html).not.toContain(services.namespace)
  const apiBodies = traffic.all()
  expect(apiBodies).not.toContain(ownerGrantId)
  expect(apiBodies).not.toContain(services.namespace)
  expect(apiBodies).not.toContain('tokenHash')
  expect(blocked).toEqual([])
})
