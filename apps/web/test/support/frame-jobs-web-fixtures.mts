import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { adminToken, privatePem, sessionSecret } from './identity-fixtures.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import type { FrameWebServices } from './frame-jobs-web-services.mts'
import { frameJobsPagePath } from './frame-jobs-web-services.mts'

type StreamObservation = {
  readonly url: string
  readonly lastEventId: string | undefined
}

export type FrameNetworkWatch = {
  readonly createPosts: string[]
  readonly streamRequests: StreamObservation[]
  flush: () => Promise<void>
  assertSafe: (page: Page, label: string) => Promise<void>
}

const FORBIDDEN = [
  adminToken,
  sessionSecret,
  'PRIVATE KEY',
  privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
  'media-grants',
  'ownerNamespace',
  'owner_namespace',
  '/Users/',
  'file://',
]

export function frameJobsApiPath(services: FrameWebServices, projectId: string): string {
  return `/v1/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/frame-jobs`
}

export function frameJobsPageUrl(services: FrameWebServices, projectId: string, jobId?: string): string {
  const path = frameJobsPagePath(services.workspaceId, projectId)
  return `${services.webBase}${path}${jobId === undefined ? '' : `&jobId=${encodeURIComponent(jobId)}`}`
}

export async function loginAndOpenFrameJobs(
  page: Page,
  services: FrameWebServices,
  projectId: string,
): Promise<void> {
  await loginBrowserAccount(page, services.webBase, services.account.email)
  await page.goto(
    `${services.webBase}/workbench/cy?workspaceId=${encodeURIComponent(services.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  const link = page.locator(
    `[data-testid="detail-frame-jobs-link"][href*="${encodeURIComponent(projectId)}"]`,
  )
  await expect(link).toBeVisible()
  await link.click()
  await expect(page.getByTestId('frame-jobs-page')).toBeVisible()
  await expect(page).toHaveURL((url) => url.searchParams.get('studio') === '1')
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  // 正式入口进入工作室，旧版提交与恢复场景使用原有兼容路由。
  await openFrameJobs(page, services, projectId)
}

export async function openFrameJobs(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  jobId?: string,
): Promise<void> {
  await page.goto(frameJobsPageUrl(services, projectId, jobId), { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-jobs-page')).toBeVisible()
}

function isFrameJobsRequest(url: string): boolean {
  return url.includes('/api/cy/frame-jobs/')
}

function requestRecord(entry: { url: string; headers: Record<string, string> }): StreamObservation {
  const header = entry.headers['last-event-id']
  return { url: entry.url, lastEventId: header }
}

export function watchFrameJobs(page: Page): FrameNetworkWatch {
  const createPosts: string[] = []
  const streamRequests: StreamObservation[] = []
  const bodies: string[] = []
  const pending: Promise<void>[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!isFrameJobsRequest(url)) return
    if (request.method() === 'POST' && url.endsWith('/frame-jobs')) createPosts.push(url)
    if (url.includes('/events/stream'))
      streamRequests.push(requestRecord({ url, headers: request.headers() }))
  })
  page.on('response', (response) => {
    const url = response.url()
    if (!isFrameJobsRequest(url)) return
    const contentType = response.headers()['content-type'] ?? ''
    if (!contentType.includes('application/json')) return
    pending.push(
      response
        .text()
        .then((text) => {
          bodies.push(text)
        })
        .catch(() => undefined),
    )
  })
  return {
    createPosts,
    streamRequests,
    flush: async () => {
      await Promise.allSettled(pending)
    },
    assertSafe: async (target, label) => {
      await Promise.allSettled(pending)
      const content = await target.content()
      const scans = [content, ...bodies]
      for (const text of FORBIDDEN) {
        for (const scan of scans) assert.ok(!scan.includes(text), `${label} 不得泄露 ${text}`)
      }
      for (const body of bodies) {
        assert.ok(!body.includes('https://'), `${label} 响应不得包含明文授权链接`)
      }
    },
  }
}

function futureIso(offsetMs = 600_000): string {
  return new Date(Date.now() + offsetMs).toISOString()
}

export function directFrameSource(version: 'v1' | 'v2'): Record<string, unknown> {
  const v2 = version === 'v2'
  return {
    assetId: v2 ? 'asset-cfr-a-v2' : 'asset-cfr-a-v1',
    versionId: v2 ? 'cfr-a-v2' : 'cfr-a-v1',
    fileName: 'cfr-a-sample.webm',
    kind: 'sample',
    marker: v2 ? 'CFR-A-SAMPLE-V2' : 'CFR-A-SAMPLE-V1',
    sha256: (v2 ? 'c' : 'b').repeat(64),
    byteSize: 524_288,
    objectVersion: v2 ? 'source-cfr-a-v2' : 'source-cfr-a-v1',
    authorizationExpiresAt: futureIso(),
    width: 1920,
    height: 1080,
  }
}

export function directFrameBody(
  intentKey: string,
  options: { projectRevision?: number; version?: 'v1' | 'v2'; attachmentsBefore?: number } = {},
): Record<string, unknown> {
  return {
    intentKey,
    projectRevision: options.projectRevision ?? 1,
    source: directFrameSource(options.version ?? 'v1'),
    selection: {
      strategy: 'timestamp',
      point: { pts: 9000, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
    },
    mapping: {
      version: 'cfr-a-mapping-v1',
      timeBaseNumerator: 1,
      timeBaseDenominator: 12000,
      frameIndex: 18,
      frameStartPts: 8640,
      frameEndPts: 9120,
    },
    output: {
      format: 'jpeg',
      sizing: { mode: 'long-edge', maxLongEdge: 1280 },
      quality: 88,
    },
    attachmentsBefore: options.attachmentsBefore ?? 2,
  }
}

export async function fetchJob(
  services: FrameWebServices,
  projectId: string,
  jobId: string,
): Promise<Record<string, unknown>> {
  const response = await services.api(
    `${frameJobsApiPath(services, projectId)}/${encodeURIComponent(jobId)}`,
    { cookie: services.account.cookie },
  )
  assert.equal(response.status, 200, response.text)
  return response.body.job as Record<string, unknown>
}

export async function listJobs(
  services: FrameWebServices,
  projectId: string,
): Promise<Record<string, unknown>[]> {
  const response = await services.api(frameJobsApiPath(services, projectId), {
    cookie: services.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  return response.body.jobs as Record<string, unknown>[]
}

export function executionsForKey(services: FrameWebServices, intentKey: string): { executionId: string }[] {
  return [...services.simulator.executions.values()]
    .filter((entry) => entry.idempotencyKey === intentKey)
    .map((entry) => ({ executionId: entry.executionId }))
}

// 首次列表读取时页面会暂时锁定提交。等待本项目响应后再验证同一事件中的连点。
export async function openAfterHistory(page: Page, services: FrameWebServices, projectId: string) {
  const loaded = page.waitForResponse(
    (r) =>
      r.request().method() === 'GET' &&
      r.url().includes('/api/cy/frame-jobs/') &&
      r.url().endsWith('/' + projectId + '/frame-jobs'),
    { timeout: 17000 },
  )
  await openFrameJobs(page, services, projectId)
  expect((await loaded).status()).toBe(200)
}
