import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../../api/test/support/platform-admin-http.mts'
import { asRecord } from '../../lib/canvas-archive-wire.ts'
import { root } from './identity-fixtures.mts'
import type { Harness } from './qa-ica-browser.mts'

export const MODEL_SOURCE = resolve(
  root,
  'references/InfiniteCanvas/portable/web/public/director/models/ue-mannequin-retopology.glb',
)
const SHOTS = resolve(root, '.cache/glb-shared-1229')
export const MODEL = {
  key: 'ue-mannequin-retopology',
  title: 'UE 人偶（重拓扑）',
  author: 'William Luque',
  source: 'https://sketchfab.com/3d-models/ue-mannequin-retopology-5394d9f894374a2ab7c57a21929ce4c2',
  license: 'Sketchfab Standard License',
  licenseUrl: 'https://sketchfab.com/licenses',
  usage: '仅限经授权的公司内部导演台使用。模型由受控服务提供，禁止独立分发。',
  mimeType: 'model/gltf-binary',
  bytes: 750464,
  sha256: '5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14',
  version: 1,
}

function glb() {
  const bytes = readFileSync(MODEL_SOURCE)
  expect(bytes.length).toBe(MODEL.bytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(MODEL.sha256)
  return bytes
}

export function releaseModel() {
  const files = bundleFixture()
  const media = files.asset(glb(), 'model', 'shared', 'model/gltf-binary')
  expect(media.sha256).toBe(MODEL.sha256)
  const release = files.release([
    {
      ...bundleItem(MODEL.key, [media]),
      kind: 'ic-model',
      title: 'UE 人偶（重拓扑）',
      payload: { labels: { model: 'UE 人偶（重拓扑）' }, model: MODEL },
    },
  ])
  return { files, release }
}

export async function publishModel(h: Harness, release: string) {
  const request = h.context().client.request
  const admin = await harnessAdminSession({ base: h.base, space: h.space, request })
  const preflight = await request('/v1/admin/bundles/preflight', {
    method: 'POST',
    cookie: admin.cookie,
    body: { release },
  })
  expect(preflight.status, preflight.text).toBe(200)
  const report = asRecord(preflight.body)
  expect(report?.digest).toEqual(expect.any(String))
  const published = await request('/v1/admin/bundles/publish', {
    method: 'POST',
    cookie: admin.cookie,
    body: { release, digest: report!.digest, targetUserId: null },
  })
  expect(published.status, published.text).toBe(201)
  return admin.cookie
}

export async function revokeWorkspaceIc(h: Harness, admin: string, workspaceId: string) {
  const request = h.context().client.request
  const roles = await request('/v1/workspaces/' + workspaceId + '/roles', { cookie: admin })
  expect(roles.status, roles.text).toBe(200)
  const workbenches = asRecord(roles.body)?.workbenches
  expect(Array.isArray(workbenches)).toBe(true)
  const opening = (workbenches as unknown[])
    .map((entry) => asRecord(entry))
    .find((entry) => entry?.workbench === 'ic')
  expect(typeof opening?.entitlementId).toBe('string')
  const revoked = await request('/v1/workspaces/' + workspaceId + '/roles/opening', {
    method: 'POST',
    cookie: admin,
    body: { workbench: 'ic', entitlementId: opening!.entitlementId },
  })
  expect(revoked.status, revoked.text).toBe(200)
}

export async function openModelShelf(page: Page, origin: string, workspaceId: string) {
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + workspaceId)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  const shelf = page.locator('#ic-data')
  await shelf.locator('summary').click()
  await shelf.getByRole('button', { name: 'UE 人偶（重拓扑）', exact: true }).click()
  await expect(shelf.getByRole('link', { name: '下载受控原件' })).toBeVisible()
  return shelf
}

export async function screenshots(
  page: Page,
  target: ReturnType<Page['locator']>,
  prefix: string,
  documentOverflow = false,
  focus?: Locator,
) {
  mkdirSync(SHOTS, { recursive: true })
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await focus?.scrollIntoViewIfNeeded()
      const overflow = await target.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
      expect(overflow, prefix + ' ' + width + ' ' + theme + ' 不应横向溢出').toBe(false)
      if (documentOverflow)
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false)
      await target.screenshot({ path: resolve(SHOTS, `${prefix}-${width}-${theme}.png`) })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
}

export async function response(url: string, cookie?: string, headers: Record<string, string> = {}) {
  return fetch(url, {
    headers: { 'Accept-Encoding': 'identity', ...(cookie ? { Cookie: cookie } : {}), ...headers },
    redirect: 'error',
  })
}

export async function actorResponse(origin: string, workspaceId: string, canvasId: string, cookie?: string) {
  const url = origin + '/api/ic/director/actor?' + new URLSearchParams({ workspaceId, canvasId }).toString()
  return fetch(url, {
    method: 'POST',
    headers: { 'x-director-render': 'ue-v1', ...(cookie ? { Cookie: cookie } : {}) },
    redirect: 'error',
  })
}
