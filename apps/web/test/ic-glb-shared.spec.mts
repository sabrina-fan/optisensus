import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { SyntheticGroup } from '../../api/test/support/projects-http-flow.mts'
import { asRecord } from '../lib/canvas-archive-wire.ts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'
import { root } from './support/identity-fixtures.mts'
import {
  actorResponse,
  MODEL,
  openModelShelf,
  publishModel,
  releaseModel,
  response,
  revokeWorkspaceIc,
  screenshots,
} from './support/ic-glb-shared.ts'

async function expectShelfMetadata(shelf: Locator) {
  await expect(shelf.getByRole('heading', { name: '模型', exact: true })).toBeVisible()
  await expect(shelf).toContainText('William Luque')
  await expect(shelf).toContainText('Sketchfab Standard License')
  await expect(shelf).toContainText(MODEL.usage)
  await expect(shelf).toContainText('750464 字节')
  await expect(shelf).toContainText(MODEL.sha256)
  await expect(shelf.locator('img')).toHaveCount(0)
  await expect(shelf.getByRole('link', { name: 'Sketchfab', exact: true })).toHaveAttribute(
    'href',
    MODEL.source,
  )
  await expect(shelf.getByRole('link', { name: MODEL.license })).toHaveAttribute('href', MODEL.licenseUrl)
}

async function reopenAndCapture(page: Page, origin: string) {
  await page.reload()
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  const shelf = page.locator('#ic-data')
  await shelf.locator('summary').click()
  const model = shelf.getByRole('button', { name: MODEL.title, exact: true })
  await model.focus()
  await expect(model).toBeFocused()
  await page.keyboard.press('Enter')
  const download = shelf.getByRole('link', { name: '下载受控原件' })
  await expect(download).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(download).toBeFocused()
  const mediaPath = await download.getAttribute('href')
  if (!mediaPath) throw new Error('共享模型缺少受控下载地址')
  expect(mediaPath).toMatch(
    /^\/api\/workbench\/workspaces\/[^/]+\/workbenches\/ic\/bundles\/bnd_[a-f0-9-]+\/media\/model$/u,
  )
  await expect(download).toHaveAttribute('download', 'ue-mannequin-retopology.glb')
  await screenshots(page, shelf, 'bundle-model')
  const details = shelf.getByRole('region', { name: '共享模型信息' }).locator('..')
  await screenshots(
    page,
    details,
    'bundle-model-digest',
    false,
    details.getByText(MODEL.sha256, { exact: true }),
  )
  return origin + mediaPath
}

async function verifyCatalog(page: Page, origin: string, owner: SyntheticGroup) {
  const shelf = await openModelShelf(page, origin, owner.workspaceId)
  await expectShelfMetadata(shelf)
  return await reopenAndCapture(page, origin)
}

async function expectFullMedia(url: string, owner: SyntheticGroup) {
  const full = await response(url, owner.account.cookie)
  expect(full.status).toBe(200)
  const bytes = Buffer.from(await full.arrayBuffer())
  expect(bytes.length).toBe(MODEL.bytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(MODEL.sha256)
  expect(full.headers.get('content-type')).toBe('model/gltf-binary')
  const fullLength = full.headers.get('content-length')
  if (fullLength) expect(fullLength).toBe(String(MODEL.bytes))
  else expect(full.headers.get('transfer-encoding')).toBe('chunked')
  expect(full.headers.get('accept-ranges')).toBe('bytes')
  expect(full.headers.get('cache-control')).toBe('private, no-store')
  expect(full.headers.get('x-content-type-options')).toBe('nosniff')
  expect(full.headers.get('cross-origin-resource-policy')).toBe('same-origin')
  expect(full.headers.get('referrer-policy')).toBe('no-referrer')
  expect(full.headers.get('content-security-policy')).toContain('sandbox')
  return bytes
}

async function verifyRange(url: string, owner: SyntheticGroup, bytes: Buffer) {
  const part = await response(url, owner.account.cookie, { Range: 'bytes=0-11' })
  expect(part.status).toBe(206)
  expect(Buffer.from(await part.arrayBuffer())).toEqual(bytes.subarray(0, 12))
  expect(part.headers.get('content-range')).toBe(`bytes 0-11/${MODEL.bytes}`)
  const partLength = part.headers.get('content-length')
  if (partLength) expect(partLength).toBe('12')
  else expect(part.headers.get('transfer-encoding')).toBe('chunked')
  expect((await response(url, owner.account.cookie, { Range: 'bytes=0-1,4-5' })).status).toBe(416)
}

async function verifyReadAccess(
  origin: string,
  url: string,
  owner: SyntheticGroup,
  peer: SyntheticGroup,
  cy: SyntheticGroup,
) {
  expect((await response(url)).status).toBe(401)
  expect((await response(url, peer.account.cookie)).status).toBe(403)
  const peerUrl = url.replace(owner.workspaceId, peer.workspaceId)
  expect((await response(peerUrl, peer.account.cookie)).status).toBe(200)
  expect((await response(url.replace(owner.workspaceId, cy.workspaceId), cy.account.cookie)).status).toBe(403)
  const cyShelf = await response(
    origin + '/api/workbench/workspaces/' + cy.workspaceId + '/workbenches/cy/bundles',
    cy.account.cookie,
  )
  expect(cyShelf.status).toBe(200)
  expect(JSON.stringify(await cyShelf.json())).not.toContain(MODEL.sha256)
  const listingResponse = await response(
    origin + '/api/workbench/workspaces/' + owner.workspaceId + '/workbenches/ic/bundles',
    owner.account.cookie,
  )
  expect(listingResponse.status).toBe(200)
  const listing = JSON.stringify(await listingResponse.json())
  expect(listing).toContain(MODEL.key)
  expect(listing).not.toContain('InfiniteCanvas/web/public/')
  expect(listing).not.toContain('/Users/')
}

async function verifyPublicBoundary(origin: string) {
  const publicDir = resolve(root, 'apps/web/public')
  const publicFiles = readdirSync(publicDir, { recursive: true }) as string[]
  expect(publicFiles.some((name) => name.toLowerCase().endsWith('.glb'))).toBe(false)
  expect((await fetch(origin + '/director/models/ue-mannequin-retopology.glb')).status).toBe(404)
  expect((await fetch(origin + '/ic-005/models/ue-mannequin-retopology.glb')).status).toBe(404)
  const notice = readFileSync(resolve(publicDir, 'ic-005/models/NOTICE.txt'), 'utf8')
  expect(notice).toContain(MODEL.usage)
  expect(notice).toContain(MODEL.source)
}

async function createCanvas(h: Harness, owner: SyntheticGroup) {
  const created = await h
    .context()
    .client.request('/v1/workbench/workspaces/' + owner.workspaceId + '/workbenches/ic/canvases', {
      method: 'POST',
      cookie: owner.account.cookie,
      body: { name: '共享模型权限核对' },
    })
  expect(created.status, created.text).toBe(201)
  const canvasId = asRecord(asRecord(created.body)?.canvas)?.id
  expect(typeof canvasId).toBe('string')
  return String(canvasId)
}

async function verifyActorAccess(
  origin: string,
  owner: SyntheticGroup,
  peer: SyntheticGroup,
  cy: SyntheticGroup,
  canvasId: string,
) {
  expect((await actorResponse(origin, owner.workspaceId, canvasId)).status).toBe(401)
  expect((await actorResponse(origin, owner.workspaceId, canvasId, peer.account.cookie)).status).toBe(403)
  expect((await actorResponse(origin, cy.workspaceId, canvasId, cy.account.cookie)).status).toBe(403)
  const actor = await actorResponse(origin, owner.workspaceId, canvasId, owner.account.cookie)
  expect(actor.status).toBe(200)
  const actorBytes = Buffer.from(await actor.arrayBuffer())
  expect(actorBytes.length).toBe(MODEL.bytes)
  expect(createHash('sha256').update(actorBytes).digest('hex')).toBe(MODEL.sha256)
  expect(actor.headers.get('cache-control')).toBe('private, no-store')
  expect(actor.headers.get('x-content-type-options')).toBe('nosniff')
  expect(actor.headers.get('cross-origin-resource-policy')).toBe('same-origin')
}

type RevocationInput = {
  h: Harness
  origin: string
  admin: string
  owner: SyntheticGroup
  peer: SyntheticGroup
  url: string
  canvasId: string
  release: string
}

async function verifyRevocation(input: RevocationInput) {
  const { h, origin, admin, owner, peer, url, canvasId, release } = input
  await revokeWorkspaceIc(h, admin, owner.workspaceId)
  expect((await response(url, owner.account.cookie)).status).toBe(403)
  expect((await actorResponse(origin, owner.workspaceId, canvasId, owner.account.cookie)).status).toBe(403)
  const listDenied = await response(
    origin + '/api/workbench/workspaces/' + owner.workspaceId + '/workbenches/ic/bundles',
    owner.account.cookie,
  )
  expect(listDenied.status).toBe(403)
  const withdrawn = await h.context().client.request('/v1/admin/bundles/' + release + '/withdraw', {
    method: 'POST',
    cookie: admin,
    body: {},
  })
  expect(withdrawn.status).toBe(200)
  const peerUrl = url.replace(owner.workspaceId, peer.workspaceId)
  expect((await response(peerUrl, peer.account.cookie)).status).toBe(404)
}

test('IC-GLB 共享模型目录、固定摘要、受控下载、空间与工作台权限', async ({ page }) => {
  test.setTimeout(180_000)
  const { files, release } = releaseModel()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const admin = await publishModel(h, release)
        const owner = (await h.scenario('glb-owner', 'ic')).group
        const peer = (await h.scenario('glb-peer', 'ic')).group
        const cy = (await h.scenario('glb-cy', 'cy')).group
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.emulateMedia({ colorScheme: 'light' })
        await login(page, origin, owner.account.cookie)
        const url = await verifyCatalog(page, origin, owner)
        const bytes = await expectFullMedia(url, owner)
        await verifyRange(url, owner, bytes)
        await verifyReadAccess(origin, url, owner, peer, cy)
        await verifyPublicBoundary(origin)
        const canvasId = await createCanvas(h, owner)
        await verifyActorAccess(origin, owner, peer, cy, canvasId)
        await verifyRevocation({ h, origin, admin, owner, peer, url, canvasId, release })
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
      { OPTISENSUS_DIRECTOR_UE_GLB: '' },
    )
  } finally {
    files.close()
  }
})
