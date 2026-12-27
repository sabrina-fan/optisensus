import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import {
  type FrameStudioHarness,
  type StudioScenario,
  type UploadedVideo,
} from './frame-studio-http-harness.mts'
import { uploadTicketOf, type UploadTicket } from './assets-http-flow.mts'
import type { UsageClient } from './usage-http-harness.mts'

export const FEE = 'provider_fee_micros'
export const DURATION = 'compute_ms'
const MODEL = 'frame-model-studio'
export const TIME_BASE = { timeBaseNumerator: 1, timeBaseDenominator: 300000 }

let boundHarness: FrameStudioHarness | undefined
let boundUsage: UsageClient | undefined

export function bindStudioHttp(h: FrameStudioHarness, u: UsageClient): void {
  boundHarness = h
  boundUsage = u
}

export function harness(): FrameStudioHarness {
  if (!boundHarness) throw new Error('FRAME-03 HTTP 测试尚未初始化')
  return boundHarness
}

export function usage(): UsageClient {
  if (!boundUsage) throw new Error('FRAME-03 用量测试尚未初始化')
  return boundUsage
}

export function futureIso(offsetMs = 600_000): string {
  return new Date(Date.now() + offsetMs).toISOString()
}

// API 按绝对时刻校验授权，计时器只负责唤醒。提前唤醒时只等剩余时间，不重试 HTTP。
export async function waitForStudioExpiry(expiresAt: string): Promise<void> {
  const expiry = Date.parse(expiresAt)
  assert.ok(Number.isFinite(expiry), '缺少有效的到期时刻')
  // Linux 虚机内单调时钟和系统时间可发生偏移，不能用前者推算令牌是否已过期。
  for (let remaining = expiry - Date.now(); remaining > 0; remaining = expiry - Date.now()) {
    await new Promise((resolve) => setTimeout(resolve, remaining))
  }
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function client() {
  return createApiClient(harness().base)
}

export async function configure(sc: StudioScenario): Promise<void> {
  await usage().configure(sc, {
    model: MODEL,
    taskKind: 'clip_frame',
    limits: { fee: 100_000, duration: 100_000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
}

export function assetsPath(sc: StudioScenario): string {
  return `${harness()
    .jobPath(sc)
    .replace(/\/frame-jobs$/u, '')}/assets`
}

export function codeOf(response: ApiResponse): string {
  return (response.body as { code?: string }).code ?? ''
}

export async function post(
  sc: StudioScenario,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<ApiResponse> {
  return client().request(path, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    headers,
    ...(body === undefined ? {} : { body }),
  })
}

export async function get(
  sc: StudioScenario,
  path: string,
  headers: Record<string, string> = {},
): Promise<ApiResponse> {
  return client().request(path, { cookie: sc.group.account.cookie, headers })
}

export async function createUploadTicket(sc: StudioScenario, bytes: Buffer): Promise<UploadTicket> {
  const response = await post(sc, `${assetsPath(sc)}/uploads`, {
    fileName: 'frame-studio-synthetic-1920x1080.mp4',
    contentType: 'video/mp4',
    byteSize: bytes.length,
  })
  return uploadTicketOf(response)
}

export async function readiness(sc: StudioScenario, body: unknown): Promise<ApiResponse> {
  return post(sc, `${harness().jobPath(sc)}/source-readiness`, body)
}

export function mappingOf(index: number): Record<string, unknown> {
  return {
    version: `studio-map-${index}`,
    timeBaseNumerator: 1,
    timeBaseDenominator: 300000,
    frameIndex: index,
    frameStartPts: index * 12500,
    frameEndPts: (index + 1) * 12500,
    sourceFirstPts: 0,
  }
}

export function sourceOf(
  uploaded: { assetId: string; version: { versionId: string; sha256: string; byteSize: number } },
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    assetId: uploaded.assetId,
    versionId: uploaded.version.versionId,
    fileName: 'frame-studio-synthetic-1920x1080.mp4',
    kind: 'sample',
    marker: 'FRAME03-V1',
    sha256: uploaded.version.sha256,
    byteSize: uploaded.version.byteSize,
    objectVersion: uploaded.version.versionId,
    authorizationExpiresAt: futureIso(),
    width: 1920,
    height: 1080,
    ...overrides,
  }
}

export function attachmentsOf(
  versionId: string,
  index: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown>[] {
  const saved = index === 0 || index === 1 ? '0.042' : index === 2 ? '0.083' : '0.125'
  return [
    {
      sequence: 1,
      seconds: saved,
      versionId,
      contentType: 'image/jpeg',
      byteSize: 5605,
      width: 1280,
      height: 720,
      ...overrides,
    },
  ]
}

export function jobBody(
  intentKey: string,
  uploaded: UploadedVideo,
  index: number,
  pointPts: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const versionId = uploaded.version.versionId
  return {
    intentKey,
    projectRevision: 1,
    source: sourceOf(uploaded),
    selection: { strategy: 'timestamp', point: { pts: pointPts, ...TIME_BASE } },
    mapping: mappingOf(index),
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
    attachmentsBefore: 0,
    attachments: attachmentsOf(versionId, index),
    ...overrides,
  }
}

export async function createJob(sc: StudioScenario, body: unknown): Promise<ApiResponse> {
  return post(sc, harness().jobPath(sc), body)
}

async function reconcile(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  const response = await post(sc, `${harness().jobPath(sc)}/${jobId}/reconcile`)
  assert.equal(response.status, 200, `对账失败: ${response.text}`)
  return (response.body as { job: Record<string, unknown> }).job
}

async function waitJob(
  sc: StudioScenario,
  jobId: string,
  done: (job: Record<string, unknown>) => boolean,
  timeoutMs = 8000,
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs
  let last: Record<string, unknown> = {}
  while (Date.now() < deadline) {
    last = await reconcile(sc, jobId)
    if (done(last)) return last
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`等待任务终态超时: ${JSON.stringify(last)}`)
}

export async function eventsOf(
  sc: StudioScenario,
  jobId: string,
): Promise<{ seq: number; type: string; payload: Record<string, unknown> }[]> {
  const response = await get(sc, `${harness().jobPath(sc)}/${jobId}/events`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { events: { seq: number; type: string; payload: Record<string, unknown> }[] })
    .events
}

export async function waitTerminal(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  return waitJob(
    sc,
    jobId,
    (job) => job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled',
  )
}

export function outputOf(job: Record<string, unknown>): Record<string, unknown> {
  assert.ok(job.output, `任务无输出: ${JSON.stringify(job)}`)
  return job.output as Record<string, unknown>
}

export function reservationsOf(job: Record<string, unknown>): Record<string, unknown>[] {
  const budget = job.budget as { reservations: Record<string, unknown>[] }
  return budget.reservations
}

export async function centerPixel(bytes: Buffer): Promise<number[]> {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas')
  const image = await loadImage(bytes)
  const canvas = createCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  const data = context.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1).data
  return [data[0]!, data[1]!, data[2]!, data[3]!]
}

export async function runExactJob(
  sc: StudioScenario,
  uploaded: UploadedVideo,
  intentKey: string,
  index: number,
  pointPts: number,
): Promise<Record<string, unknown>> {
  const response = await createJob(sc, jobBody(intentKey, uploaded, index, pointPts))
  assert.equal(response.status, 201, response.text)
  const jobId = String((response.body as { job: { jobId: string } }).job.jobId)
  return waitTerminal(sc, jobId)
}

export async function previewJson(
  sc: StudioScenario,
  jobId: string,
  action: string,
): Promise<Record<string, unknown>> {
  const response = await post(sc, `${harness().jobPath(sc)}/${jobId}/${action}`)
  assert.equal(response.status, 200, `${action} 失败: ${response.text}`)
  return response.body as Record<string, unknown>
}
