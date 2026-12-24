import { randomUUID } from 'node:crypto'
import { errorCodeOf, requestJson, type JsonResponse } from './platform-http.mts'
import { serviceUrls } from './service-env.mts'
import { IntegrationError, isRecord, type JsonRecord } from './safety.mts'
import type { ServicePorts } from './batch-state.mts'

const CHECK_TIMEOUT_MS = 5000

export type BatchServiceCheckInput = {
  ports: ServicePorts
  workerToken: string
}

function statusDetail(label: string, response: JsonResponse, expected: number): string {
  const code = errorCodeOf(response.json) ?? 'UNKNOWN'
  return `${label} 预期 ${expected}，实际 ${response.status}（${code}）`
}

function ensureOk(label: string, response: JsonResponse, status = 200): Record<string, unknown> {
  if (response.status !== status) {
    throw new IntegrationError('SERVICE_CHECK_FAILED', statusDetail(label, response, status))
  }
  if (!isRecord(response.json)) {
    throw new IntegrationError('SERVICE_CHECK_FAILED', `${label} 响应不是对象`)
  }
  return response.json
}

function ensureField(label: string, record: Record<string, unknown>, key: string, expected: unknown): void {
  if (record[key] !== expected) {
    throw new IntegrationError('SERVICE_CHECK_FAILED', `${label}.${key} 与预期不符`)
  }
}

function pickStrings(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(value)) return {}
  const out: Record<string, unknown> = {}
  for (const key of keys) {
    const item = value[key]
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') out[key] = item
  }
  return out
}

function safeRelease(value: unknown): Record<string, unknown> {
  return pickStrings(value, ['service', 'version', 'commit', 'releaseId', 'dirty', 'builtAt'])
}

function safeTools(value: unknown): Record<string, unknown> {
  return pickStrings(value, ['ffmpeg', 'ffprobe'])
}

async function checkPlatformApi(input: BatchServiceCheckInput, urls: ReturnType<typeof serviceUrls>) {
  const health = await requestJson(`${urls.platformApi}/health`, { timeoutMs: CHECK_TIMEOUT_MS })
  const healthJson = ensureOk('platform-api /health', health)
  ensureField('platform-api /health', healthJson, 'status', 'ok')
  const version = await requestJson(`${urls.platformApi}/version`, { timeoutMs: CHECK_TIMEOUT_MS })
  const versionJson = ensureOk('platform-api /version', version)
  const traceId = randomUUID()
  const ready = await requestJson(`${urls.platformApi}/ready`, {
    headers: { 'x-trace-id': traceId },
    timeoutMs: CHECK_TIMEOUT_MS,
  })
  const readyJson = ensureOk('platform-api /ready', ready)
  ensureField('platform-api /ready', readyJson, 'status', 'ready')
  ensureField('platform-api /ready', readyJson, 'workerReady', true)
  ensureField('platform-api /ready', readyJson, 'traceId', traceId)
  return {
    healthStatus: health.status,
    version: safeRelease(versionJson),
    readyStatus: ready.status,
    ready: { status: readyJson.status, workerReady: readyJson.workerReady, traceEcho: true },
  }
}

async function checkWorker(input: BatchServiceCheckInput, urls: ReturnType<typeof serviceUrls>) {
  const headers = { 'x-platform-worker-token': input.workerToken }
  const health = await requestJson(`${urls.platformWorker}/health`, {
    headers,
    timeoutMs: CHECK_TIMEOUT_MS,
  })
  const healthJson = ensureOk('platform-worker /health', health)
  ensureField('platform-worker /health', healthJson, 'status', 'ok')
  const version = await requestJson(`${urls.platformWorker}/version`, {
    headers,
    timeoutMs: CHECK_TIMEOUT_MS,
  })
  const versionJson = ensureOk('platform-worker /version', version)
  const traceId = randomUUID()
  const ready = await requestJson(`${urls.platformWorker}/ready`, {
    headers: { ...headers, 'x-trace-id': traceId },
    timeoutMs: CHECK_TIMEOUT_MS,
  })
  const readyJson = ensureOk('platform-worker /ready', ready)
  ensureField('platform-worker /ready', readyJson, 'status', 'ready')
  ensureField('platform-worker /ready', readyJson, 'workerReady', true)
  ensureField('platform-worker /ready', readyJson, 'service', 'platform-media-worker')
  return {
    healthStatus: health.status,
    version: { release: safeRelease(versionJson), tools: safeTools(versionJson.tools) },
    readyStatus: ready.status,
    ready: {
      status: readyJson.status,
      workerReady: readyJson.workerReady,
      service: readyJson.service,
      traceEcho: readyJson.traceId === traceId,
      tools: safeTools(readyJson.tools),
    },
  }
}

async function checkBusinessApi(urls: ReturnType<typeof serviceUrls>) {
  const health = await requestJson(`${urls.businessApi}/health`, { timeoutMs: CHECK_TIMEOUT_MS })
  const healthJson = ensureOk('optisensus-api /health', health)
  ensureField('optisensus-api /health', healthJson, 'status', 'ok')
  ensureField('optisensus-api /health', healthJson, 'service', 'optisensus-api')
  const ready = await requestJson(`${urls.businessApi}/ready`, { timeoutMs: CHECK_TIMEOUT_MS })
  const readyJson = ensureOk('optisensus-api /ready', ready)
  ensureField('optisensus-api /ready', readyJson, 'status', 'ready')
  ensureField('optisensus-api /ready', readyJson, 'workerReady', true)
  ensureField('optisensus-api /ready', readyJson, 'service', 'optisensus-api')
  if (typeof readyJson.traceId !== 'string' || readyJson.traceId.length === 0) {
    throw new IntegrationError('SERVICE_CHECK_FAILED', 'optisensus-api /ready 缺少 traceId')
  }
  return {
    healthStatus: health.status,
    release: typeof healthJson.release === 'string' ? healthJson.release : null,
    readyStatus: ready.status,
    ready: { status: readyJson.status, workerReady: readyJson.workerReady, service: readyJson.service },
  }
}

async function checkWeb(urls: ReturnType<typeof serviceUrls>) {
  const health = await requestJson(`${urls.web}/api/health`, { timeoutMs: CHECK_TIMEOUT_MS })
  const healthJson = ensureOk('optisensus-web /api/health', health)
  ensureField('optisensus-web /api/health', healthJson, 'status', 'ok')
  ensureField('optisensus-web /api/health', healthJson, 'service', 'optisensus-web')
  return {
    healthStatus: health.status,
    release: typeof healthJson.release === 'string' ? healthJson.release : null,
  }
}

export async function collectServiceChecks(input: BatchServiceCheckInput): Promise<JsonRecord> {
  const urls = serviceUrls(input.ports)
  const platformApi = await checkPlatformApi(input, urls)
  const platformWorker = await checkWorker(input, urls)
  const businessApi = await checkBusinessApi(urls)
  const web = await checkWeb(urls)
  return { platformApi, platformWorker, businessApi, web }
}
