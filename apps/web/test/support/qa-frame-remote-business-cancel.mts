import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stringOf } from './qa-frame-remote-api.mts'
import { startQaFrameRemoteServices, type QaFrameRemoteServices } from './qa-frame-remote-services.mts'

type Json = Record<string, unknown>

type UploadRef = {
  assetId: string
  versionId: string
  sha256: string
  byteSize: number
  uploadId: string
}

type UploadHandle = {
  uploadId: string
  partSize: number
  partCount: number
}

const root = fileURLToPath(new URL('../../../..', import.meta.url))
const evidencePath = resolve(root, '.scratch/delivery/evidence/qa-frame/remote-cancel.json')
const archive = '/Users/tongchong/Desktop/optisensus-archive/baseline-20261223/evidence/inputs'

function recordOf(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function bffHeaders(services: QaFrameRemoteServices, contentType: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': contentType,
    Cookie: services.account.cookie,
    Origin: services.webBase,
    'Sec-Fetch-Site': 'same-origin',
  }
}

function projectBaseOf(services: QaFrameRemoteServices): string {
  return services.jobApiPath(services.project.id).replace(/\/frame-jobs$/u, '')
}

async function beginUpload(
  services: QaFrameRemoteServices,
  bytes: Buffer,
  fileName: string,
): Promise<UploadHandle> {
  const proxyBase = `${services.webBase}/api/cy/frame-jobs/${encodeURIComponent(services.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(services.project.id)}/frame-jobs/assets/uploads`
  const created = await fetch(proxyBase, {
    method: 'POST',
    headers: bffHeaders(services, 'application/json'),
    body: JSON.stringify({ fileName, contentType: 'video/mp4', byteSize: bytes.length }),
  })
  const createdBody = recordOf(await created.json())
  const ok = created.status === 201 || created.status === 200
  if (!ok) throw new Error(`创建上传失败 ${created.status} ${JSON.stringify(createdBody).slice(0, 150)}`)
  const upload = recordOf(createdBody.upload)
  const uploadId = stringOf(upload.uploadId)
  const partSize = Number(upload.partSizeBytes ?? bytes.length)
  const partCount = Number(upload.partCount ?? Math.ceil(bytes.length / partSize))
  return { uploadId, partSize, partCount }
}

async function sendPart(
  services: QaFrameRemoteServices,
  uploadId: string,
  part: Buffer,
  index: number,
): Promise<void> {
  const proxyBase = `${services.webBase}/api/cy/frame-jobs/${encodeURIComponent(services.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(services.project.id)}/frame-jobs/assets/uploads`
  const response = await fetch(`${proxyBase}/${encodeURIComponent(uploadId)}/parts/${index + 1}`, {
    method: 'POST',
    headers: bffHeaders(services, 'video/mp4'),
    body: part as unknown as BodyInit,
  })
  if (response.status === 200 || response.status === 201) return
  throw new Error(`上传分片失败 ${response.status} ${(await response.text()).slice(0, 120)}`)
}

async function sendParts(
  services: QaFrameRemoteServices,
  bytes: Buffer,
  handle: UploadHandle,
): Promise<void> {
  for (let index = 0; index < handle.partCount; index += 1) {
    const start = index * handle.partSize
    const end = Math.min(bytes.length, (index + 1) * handle.partSize)
    await sendPart(services, handle.uploadId, bytes.subarray(start, end), index)
  }
}

async function completeUpload(
  services: QaFrameRemoteServices,
  handle: UploadHandle,
  bytes: Buffer,
  fileName: string,
): Promise<UploadRef> {
  const projectBase = projectBaseOf(services)
  const complete = await fetch(
    `${services.apiBase}${projectBase}/assets/uploads/${encodeURIComponent(handle.uploadId)}/complete`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Cookie: services.account.cookie,
      },
      body: JSON.stringify({ sha256: sha256(bytes), name: fileName, category: 'video', purpose: 'source' }),
    },
  )
  const completeBody = recordOf(await complete.json())
  if (complete.status !== 201 && complete.status !== 200) throw new Error(`完成上传失败 ${complete.status}`)
  const asset = recordOf(completeBody.asset)
  const version = recordOf(completeBody.version)
  return {
    assetId: stringOf(asset.id),
    versionId: stringOf(version.versionId),
    sha256: stringOf(version.sha256),
    byteSize: Number(version.byteSize ?? 0),
    uploadId: handle.uploadId,
  }
}

async function createUpload(
  services: QaFrameRemoteServices,
  bytes: Buffer,
  fileName: string,
): Promise<UploadRef> {
  const handle = await beginUpload(services, bytes, fileName)
  await sendParts(services, bytes, handle)
  return completeUpload(services, handle, bytes, fileName)
}

function jobBody(source: UploadRef): Json {
  return {
    intentKey: `cy-cancel-${Date.now()}`,
    projectRevision: 1,
    source: {
      assetId: source.assetId,
      versionId: source.versionId,
      fileName: 'cancel-business.mp4',
      kind: 'sample',
      marker: `STUDIO-${source.versionId}`,
      sha256: source.sha256,
      byteSize: source.byteSize,
      objectVersion: source.versionId,
      authorizationExpiresAt: new Date(Date.now() + 600_000).toISOString(),
      width: 640,
      height: 360,
    },
    selection: {
      strategy: 'timestamp',
      point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 12_000 },
    },
    mapping: {
      version: 'probe-cfr-1_12000-24_1',
      timeBaseNumerator: 1,
      timeBaseDenominator: 12_000,
      frameIndex: 0,
      frameStartPts: 0,
      frameEndPts: 500,
    },
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
    attachmentsBefore: 0,
  }
}

async function createJob(
  services: QaFrameRemoteServices,
  upload: UploadRef,
): Promise<{ status: number; body: Json; jobId: string; createdJob: Json }> {
  const jobBase = `${services.apiBase}${services.jobApiPath(services.project.id)}`
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Cookie: services.account.cookie,
  }
  const created = await fetch(jobBase, { method: 'POST', headers, body: JSON.stringify(jobBody(upload)) })
  const body = recordOf(await created.json())
  const createdJob = recordOf(body.job)
  const jobId = stringOf(createdJob.jobId)
  if (created.status !== 201 || jobId.length === 0) {
    throw new Error(`创建取消任务失败 ${created.status} ${JSON.stringify(body).slice(0, 300)}`)
  }
  return { status: created.status, body, jobId, createdJob }
}

async function cancelJob(
  services: QaFrameRemoteServices,
  jobBase: string,
  jobId: string,
): Promise<{ status: number; body: Json }> {
  const response = await fetch(`${jobBase}/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers: { Accept: 'application/json', Cookie: services.account.cookie },
  })
  return { status: response.status, body: recordOf(await response.json()) }
}

async function jobEvidence(
  services: QaFrameRemoteServices,
  jobBase: string,
  jobId: string,
): Promise<{ job: Json; events: Json[] }> {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Cookie: services.account.cookie,
  }
  const detailResponse = await fetch(`${jobBase}/${encodeURIComponent(jobId)}`, { headers })
  const detailBody = recordOf(await detailResponse.json())
  const eventsResponse = await fetch(`${jobBase}/${encodeURIComponent(jobId)}/events`, { headers })
  const eventsBody = recordOf(await eventsResponse.json())
  const events = Array.isArray(eventsBody.events) ? (eventsBody.events as Json[]) : []
  return { job: recordOf(detailBody.job), events }
}

function reservationView(reservation: Json): Json {
  return {
    reservationId: reservation.id ?? reservation.reservationId ?? null,
    unit: reservation.unit ?? null,
    status: reservation.status ?? null,
    settledAmount: reservation.settledAmount ?? null,
    releasedAmount: reservation.releasedAmount ?? null,
    releaseReason: reservation.releaseReason ?? null,
  }
}

function reportBaseOf(services: QaFrameRemoteServices): Json {
  return {
    generatedAt: new Date().toISOString(),
    remotePlatformBaseUrl: services.upstreamBaseUrl,
    storageBoundary: 'remote platform-api with local COS filesystem simulator directory (not real COS)',
    namespace: services.namespace,
    scopeHash: sha256(
      JSON.stringify([
        services.identity.clientId,
        services.identity.environment,
        services.identity.tenantId,
        services.namespace,
      ]),
    ).slice(0, 32),
  }
}

function cancelViewOf(status: number, cancelledJob: Json): Json {
  return {
    status,
    jobStatus: cancelledJob.status ?? null,
    cancelRequested: cancelledJob.cancelRequested ?? null,
    cancelState: cancelledJob.cancelState ?? null,
    errorCode: recordOf(cancelledJob.error).code ?? null,
    output: cancelledJob.output ?? null,
  }
}

function detailViewOf(job: Json, reservations: Json[]): Json {
  return {
    status: job.status ?? null,
    cancelRequested: job.cancelRequested ?? null,
    cancelState: job.cancelState ?? null,
    errorCode: recordOf(job.error).code ?? null,
    output: job.output ?? null,
    reservations: reservations.map(reservationView),
  }
}

function eventViewsOf(events: Json[]): Json[] {
  return events.map((event) => ({ type: event.type, payload: event.payload ?? null }))
}

async function runCancelFlow(services: QaFrameRemoteServices, clip: Buffer): Promise<Json> {
  const upload = await createUpload(services, clip, 'cancel-business.mp4')
  const usageBefore = await services.usageSummary(services.project.id)
  const jobBase = `${services.apiBase}${services.jobApiPath(services.project.id)}`
  const created = await createJob(services, upload)
  const cancelResponse = await cancelJob(services, jobBase, created.jobId)
  const cancelledJob = recordOf(cancelResponse.body.job)
  const { job, events } = await jobEvidence(services, jobBase, created.jobId)
  const cleanup = events.filter((event) => event.type === 'frame.cleanup_recorded')
  const reservations = Array.isArray(job.reservations) ? (job.reservations as Json[]) : []
  return {
    ...reportBaseOf(services),
    upload: {
      assetId: upload.assetId,
      versionId: upload.versionId,
      byteSize: upload.byteSize,
      uploadId: upload.uploadId,
    },
    create: {
      status: created.status,
      jobId: created.jobId,
      statusField: created.createdJob.status ?? null,
      attachmentCount: null,
    },
    cancel: cancelViewOf(cancelResponse.status, cancelledJob),
    detail: detailViewOf(job, reservations),
    events: eventViewsOf(events),
    cleanup: cleanup.at(-1)?.payload ?? null,
    usageBefore,
    usageAfter: await services.usageSummary(services.project.id),
  }
}

async function main(): Promise<void> {
  const services = await startQaFrameRemoteServices()
  try {
    const report = await runCancelFlow(services, readFileSync(resolve(archive, 'CFR24.mp4')))
    writeFileSync(evidencePath, `${JSON.stringify(report, null, 2)}\n`)
    console.log('namespace', report.namespace, report.scopeHash)
    console.log('cancel', JSON.stringify(report.cancel))
    console.log('cleanup', JSON.stringify(report.cleanup).slice(0, 500))
    console.log('events', (report.events as Json[]).map((event) => event.type).join(','))
  } finally {
    await services.close()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error))
  process.exitCode = 1
})
