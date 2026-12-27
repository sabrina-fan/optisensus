import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { WindowsCheck } from './qa-windows-browser.mts'
import type { PreviewWebServices } from './preview-web-services.mts'

type JsonResponse = { status: number; text: string; body: Record<string, unknown> }
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const screenshotDir = resolve(root, '.scratch/delivery/evidence/qa-shared')

async function apiCall(
  services: PreviewWebServices,
  path: string,
  options: { method?: string; cookie?: string; body?: unknown } = {},
): Promise<JsonResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.cookie !== undefined) headers.Cookie = options.cookie
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${services.apiBase}${path}`, {
    method: options.method ?? 'GET',
    redirect: 'error',
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  })
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(text) as unknown
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>
    }
  } catch {
    body = {}
  }
  return { status: response.status, text, body }
}

async function workbenchNames(services: PreviewWebServices): Promise<string[]> {
  const listed = await apiCall(services, '/v1/workbench/workbenches', {
    cookie: services.accountCookie,
  })
  assert.equal(listed.status, 200, listed.text)
  const workspaces = listed.body.workspaces as { id: string; workbenches: { workbench: string }[] }[]
  const workspace = workspaces.find((entry) => entry.id === services.workspaceId)
  assert.ok(workspace)
  return workspace.workbenches.map((entry) => entry.workbench).sort()
}

export async function closeOtherWorkbenchesSequentially(services: PreviewWebServices): Promise<string[]> {
  const initialHolds = services.platform.activeHolds(services.versionId).slice().sort()
  assert.equal(initialHolds.length, 2)
  const namespaces: string[] = []
  for (const workbench of ['cy', 'jm'] as const) {
    const granted = await apiCall(services, `/v1/workspaces/${services.workspaceId}/entitlements`, {
      method: 'POST',
      cookie: services.accountCookie,
      body: { workbench },
    })
    assert.equal(granted.status, 201, granted.text)
    const entitlement = granted.body.entitlement as { ownerNamespace: string }
    assert.match(entitlement.ownerNamespace, /^ns_[a-f0-9]{32}$/u)
    namespaces.push(entitlement.ownerNamespace)
  }
  assert.deepEqual(await workbenchNames(services), ['cy', 'ic', 'jm'])
  for (const [index, workbench] of ['cy', 'jm'].entries()) {
    const closed = await apiCall(
      services,
      `/v1/workspaces/${services.workspaceId}/entitlements/${workbench}`,
      { method: 'DELETE', cookie: services.accountCookie },
    )
    assert.equal(closed.status, 200, closed.text)
    assert.deepEqual(await workbenchNames(services), index === 0 ? ['ic', 'jm'] : ['ic'])
    const denied = await apiCall(
      services,
      `/v1/workbench/workspaces/${services.workspaceId}/workbenches/${workbench}/projects`,
      { cookie: services.accountCookie },
    )
    assert.equal(denied.status, 403)
    assert.deepEqual(denied.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
    assert.ok(!denied.text.includes(namespaces[index]!))
    assert.deepEqual(services.platform.activeHolds(services.versionId).slice().sort(), initialHolds)
  }
  return initialHolds
}

async function readGrant(services: PreviewWebServices, versionId: string): Promise<JsonResponse> {
  return apiCall(
    services,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/projects/${services.projectId}/assets/${services.assetId}/versions/${versionId}/read-grants`,
    { method: 'POST', cookie: services.accountCookie, body: { purpose: 'transfer' } },
  )
}

async function verifyOriginalProtected(
  services: PreviewWebServices,
  initialHolds: readonly string[],
  proxyVersionId?: string,
): Promise<void> {
  assert.deepEqual(services.platform.activeHolds(services.versionId).slice().sort(), [...initialHolds])
  assert.equal(services.platform.version(services.versionId)?.status, 'ready')
  const grantResponse = await readGrant(services, services.versionId)
  assert.equal(grantResponse.status, 201, grantResponse.text)
  const grant = grantResponse.body.grant as { url: string; versionId: string }
  assert.equal(grant.versionId, services.versionId)
  const source = new URL(grant.url)
  assert.ok(
    source.hostname === '127.0.0.1' &&
      !source.username &&
      !source.password &&
      source.origin === new URL(services.platform.url).origin,
    '原片授权必须指向本次合成存储',
  )
  const fetched = await fetch(source, { redirect: 'error' })
  assert.equal(fetched.status, 200)
  const bytes = Buffer.from(await fetched.arrayBuffer())
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(digest, services.sourceSha256)
  if (proxyVersionId !== undefined) {
    assert.notEqual(grant.versionId, proxyVersionId)
    const proxyGrant = await readGrant(services, proxyVersionId)
    assert.equal(proxyGrant.status, 403)
    assert.equal(proxyGrant.body.code, 'ASSET_VERSION_FORBIDDEN')
  }
}

function previewUrl(services: PreviewWebServices): string {
  const query = new URLSearchParams({
    workspaceId: services.workspaceId,
    assetId: services.assetId,
    versionId: services.versionId,
  })
  return `${services.webBase}/workbench/ic/projects/${services.projectId}/preview?${query.toString()}`
}

async function openPreview(page: Page, services: PreviewWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(previewUrl(services), { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('preview-page')).toBeVisible()
  await expect(page.getByTestId('preview-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('preview-asset-select')).toHaveValue(services.assetId)
  await expect(page.getByTestId('preview-version-info')).toContainText(services.versionId)
  await expect(page.getByTestId('preview-export-guarantee')).toContainText('正式导出只读取原版本')
}

async function ensureReady(page: Page): Promise<void> {
  await page.getByTestId('preview-ensure').click()
  await expect(page.getByTestId('preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 20000,
  })
  await expect(page.getByTestId('preview-video')).toHaveAttribute('data-metadata', 'true', {
    timeout: 20000,
  })
}

async function verifyProtectionUi(
  page: Page,
  services: PreviewWebServices,
  initialHolds: readonly string[],
): Promise<string> {
  await expect(page.getByTestId('preview-recipe')).toHaveText('optisensus-preview-box1280x720-v1:404x720@30')
  await expect(page.getByTestId('preview-source-spec')).toContainText('2160×3840')
  await expect(page.getByTestId('preview-source-spec')).toContainText('旋转 90°')
  await expect(page.getByTestId('preview-proxy-spec')).toContainText('404×720 · 1 秒 · 时基 1/30000')
  const note = page.getByTestId('preview-export-note')
  await expect(note).toHaveAttribute('data-uses-original', 'true')
  await expect(note).toHaveAttribute('data-original-version', services.versionId)
  const proxyVersionId = await note.getAttribute('data-proxy-version')
  assert.ok(proxyVersionId && proxyVersionId !== services.versionId)
  assert.ok(services.platform.activeHolds(proxyVersionId).length > 0)
  await verifyOriginalProtected(services, initialHolds, proxyVersionId)
  return proxyVersionId
}

async function verifyPlayback(page: Page): Promise<void> {
  const video = page.getByTestId('preview-video')
  const state = await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
    }
  })
  assert.equal(state.width, 404)
  assert.equal(state.height, 720)
  assert.ok(state.readyState >= 2, `视频应可播放，readyState=${state.readyState}`)
  assert.ok(state.duration > 0.5 && state.duration < 1.5, `实际时长=${state.duration}`)
  assert.equal(state.error, null)
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), { timeout: 5000 })
    .toBeGreaterThan(0)
}

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

async function cleanupAndVerify(
  page: Page,
  services: PreviewWebServices,
  initialHolds: readonly string[],
  engine: string,
): Promise<void> {
  await page.getByTestId('preview-release-lease').click()
  await expect(page.getByTestId('preview-lease-message')).toContainText('租约已释放')
  await page.getByTestId('preview-cleanup').click()
  await expect(page.getByTestId('preview-cleanup-result')).toHaveAttribute('data-outcome', 'removed', {
    timeout: 15000,
  })
  await expect(page.getByTestId('preview-empty')).toBeVisible()
  await expect(page.getByTestId('preview-export-guarantee')).toContainText('正式导出只读取原版本')
  await verifyOriginalProtected(services, initialHolds)
  await screenshot(page, `${engine}-02-preview-cleanup-original-intact.png`)
}

export async function runPreviewEngineFlow(
  browser: Browser,
  engine: string,
  services: PreviewWebServices,
  initialHolds: readonly string[],
  windows?: WindowsCheck,
): Promise<void> {
  services.simulator.setTranscodeFixture(services.versionId, services.playbackProxy)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: windows ? 'block' : 'allow',
  })
  try {
    const page = await context.newPage()
    const blocked: string[] = []
    const step = windows?.step ?? (() => undefined)
    if (windows) {
      page.setDefaultTimeout(20000)
      await windows.setup(page, blocked)
    } else {
      const localOrigins = [new URL(services.platform.url).origin, new URL(services.simulator.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
    }
    step('打开预览')
    await openPreview(page, services)
    if (windows) assert.equal(await page.evaluate(() => navigator.platform), 'Win32')
    step('生成预览')
    await ensureReady(page)
    step('核对原片')
    await verifyProtectionUi(page, services, initialHolds)
    step('播放')
    await verifyPlayback(page)
    step('截图')
    await screenshot(page, `${engine}-01-preview-ready-original-protection.png`)
    step('清理预览')
    await cleanupAndVerify(page, services, initialHolds, engine)
    step('外联检查')
    assert.deepEqual(blocked, [])
    assert.equal(await page.getByTestId('preview-error').count(), 0)
  } finally {
    await context.close()
  }
}
