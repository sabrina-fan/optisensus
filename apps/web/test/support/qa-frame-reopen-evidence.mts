import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { assetsPathOf, usagesOf } from './frame-studio-web-fixtures.mts'
import type { FrameStudioWebServices } from './frame-studio-web-services.mts'

export type QaFrameArtifacts = {
  readonly projectId: string
  readonly rotated: {
    readonly jobId: string
    readonly assetId: string
    readonly versionId: string
    readonly outputVersionId: string
    readonly marker: string
  }
  readonly nonzero: {
    readonly jobId: string
    readonly assetId: string
    readonly versionId: string
    readonly outputVersionId: string
    readonly marker: string
  }
  readonly failed: { readonly jobId: string; readonly assetId: string; readonly versionId: string }
}

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value === null || typeof value !== 'object') return value
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (/token|authorization|grant|url|signature|secret/iu.test(key)) continue
    output[key] = redact(entry)
  }
  return output
}

export async function screenshot(page: Page, evidenceDir: string, name: string): Promise<void> {
  await mkdir(evidenceDir, { recursive: true })
  await page.screenshot({ path: resolve(evidenceDir, name), fullPage: true })
}

export async function writeReport(evidenceDir: string, report: Record<string, unknown>): Promise<void> {
  await mkdir(evidenceDir, { recursive: true })
  await writeFile(resolve(evidenceDir, 'reconciliation.json'), `${JSON.stringify(report, null, 2)}\n`)
}

function executionViewOf(services: FrameStudioWebServices, executionId: string) {
  const execution = services.platform.executions.get(executionId)
  if (execution === undefined) return null
  return {
    executionId: execution.executionId,
    usageId: execution.usageId,
    assetVersionId: execution.assetVersionId,
    idempotencyKey: execution.idempotencyKey,
    requestDigest: execution.requestDigest,
    status: execution.status,
    progress: execution.progress,
    cancelRequested: execution.cancelRequested,
    usageState: execution.usageState,
    usageTotals: execution.usageTotals,
    output: execution.output,
    error: execution.error,
    events: execution.events.map((event) => ({
      seq: event.seq,
      type: event.type,
      attemptId: event.attemptId,
      payload: redact(event.payload),
      createdAt: event.createdAt,
    })),
  }
}

export async function collectReconciliation(
  services: FrameStudioWebServices,
  projectId: string,
  jobId: string,
): Promise<Record<string, unknown>> {
  const base = `${services.jobApiPath(projectId)}/${encodeURIComponent(jobId)}`
  const jobResponse = await services.api(base, { cookie: services.account.cookie })
  const eventsResponse = await services.api(`${base}/events`, { cookie: services.account.cookie })
  const assetsResponse = await services.api(assetsPathOf(services, projectId), {
    cookie: services.account.cookie,
  })
  const usage = await services.usageSummary(projectId, jobId)
  const job = jobResponse.body.job as Record<string, unknown> | undefined
  const executionId = typeof job?.executionId === 'string' ? job.executionId : ''
  return {
    jobId,
    jobHttpStatus: jobResponse.status,
    eventsHttpStatus: eventsResponse.status,
    assetsHttpStatus: assetsResponse.status,
    job: redact(jobResponse.body),
    events: redact(eventsResponse.body),
    assets: redact(assetsResponse.body),
    usageSummary: redact(usage),
    platformExecution: executionViewOf(services, executionId),
    platformUploads: services.platform.uploads.filter((entry) => entry.executionId === executionId),
  }
}

export async function backendSummary(
  services: FrameStudioWebServices,
  projectId: string,
): Promise<Record<string, unknown>> {
  return {
    platformExecutions: services.platform.executions.size,
    platformUploads: services.platform.uploads.length,
    usageTotal: usagesOf(await services.usageSummary(projectId)),
    executionStatuses: [...services.platform.executions.values()].map((entry) => ({
      executionId: entry.executionId,
      status: entry.status,
      usageState: entry.usageState,
    })),
  }
}

export async function assetIdOfVersion(
  services: FrameStudioWebServices,
  projectId: string,
  versionId: string,
): Promise<string> {
  const response = await services.api(assetsPathOf(services, projectId), {
    cookie: services.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  const assets = response.body.assets as {
    id: string
    versions?: { versionId: string }[]
    currentVersion?: { versionId: string }
  }[]
  const match = assets.find(
    (asset) =>
      asset.currentVersion?.versionId === versionId ||
      (asset.versions ?? []).some((version) => version.versionId === versionId),
  )
  assert.ok(match, `未找到版本 ${versionId} 对应素材`)
  return match.id
}

export async function holdForRemote(
  services: FrameStudioWebServices,
  artifacts: QaFrameArtifacts,
): Promise<void> {
  const holdMs = Number(process.env.QA_FRAME_REMOTE_HOLD_MS ?? '0')
  const statePath = process.env.QA_FRAME_REMOTE_STATE
  if (holdMs <= 0 || !statePath) return
  const releasePath = process.env.QA_FRAME_REMOTE_RELEASE ?? `${statePath}.release`
  const state = {
    webPort: new URL(services.webBase).port,
    workspaceId: services.workspaceId,
    projectId: artifacts.projectId,
    accountEmail: services.account.email,
    rotated: artifacts.rotated,
    nonzero: { ...artifacts.nonzero, actualPts: 237_500 },
    failed: artifacts.failed,
  }
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
  const deadline = Date.now() + holdMs
  while (Date.now() < deadline && !existsSync(releasePath)) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
}
