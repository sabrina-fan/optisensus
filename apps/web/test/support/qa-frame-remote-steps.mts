import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { attachCurrent, locate, waitForJobTerminal } from './qa-frame-reopen-ui.mts'
import { screenshot } from './qa-frame-reopen-evidence.mts'
import {
  assertReleasedReconciliation,
  collectRemoteReconciliation,
  writeRemoteJson,
} from './qa-frame-remote-evidence.mts'
import { REMOTE_PLATFORM_BASE_URL } from './qa-frame-remote-identity.mts'
import { startQaFrameWindowsForward, type QaFrameRemoteServices } from './qa-frame-remote-services.mts'

type Json = Record<string, unknown>

type JobRef = {
  readonly jobId: string
  readonly versionId: string
  readonly outputVersionId: string
  readonly marker: string
}

function jobsOf(report: Json): Json {
  return report.jobs as Json
}

export async function runWrongDigestStep(
  page: Page,
  services: QaFrameRemoteServices,
  report: Json,
  evidenceDir: string,
  nonzero: JobRef,
): Promise<string> {
  const projectId = services.project.id
  services.proxy.setTamperDigest(true)
  try {
    await locate(page, '0.750', { frameIndex: 0, pts: 225_000, actualPts: 225_000 })
    await attachCurrent(page, {
      sequence: 1,
      seconds: '0.750',
      label: '0.75s · nonzero-start.mp4',
      marker: `[cy-frame seq=1 seconds=0.750 version=${nonzero.versionId}]`,
      width: 1280,
      height: 720,
      color: 'red',
    })
    const failedJobId = await waitForJobTerminal(page, nonzero.jobId, 'failed')
    await expect(page.getByTestId('studio-job-error')).toHaveAttribute('data-code', 'DIGEST_MISMATCH')
    await expect(page.getByTestId('studio-output-verification')).toHaveCount(0)
    await expect(page.getByTestId('studio-output-registration')).toHaveCount(0)
    await expect(page.locator('[data-testid="studio-reservation"]')).toHaveCount(2)
    for (const reservation of await page.locator('[data-testid="studio-reservation"]').all()) {
      await expect(reservation).toHaveAttribute('data-status', 'released')
      await expect(reservation).toHaveAttribute('data-settled-amount', '0')
    }
    await expect(page.getByTestId('studio-preview-issue')).toBeDisabled()
    await screenshot(page, evidenceDir, 'remote-mac-08-wrong-digest-failed.png')
    const reconciliation = await collectRemoteReconciliation(services, projectId, failedJobId)
    assertReleasedReconciliation(reconciliation, '错摘要失败单')
    jobsOf(report).wrongDigest = {
      ...reconciliation,
      tamper: {
        layer: 'local_forwarding_proxy_between_business_api_and_remote_platform',
        action: 'GET /v2/executions/{id} response output.sha256 replaced with 64 zeros',
        remoteCompleteWrite:
          'real remote platform rejects with 422 ASSET_DIGEST_MISMATCH; no version registered',
      },
    }
    await writeRemoteJson(evidenceDir, 'reconciliation-remote.json', report)
    return failedJobId
  } finally {
    services.proxy.setTamperDigest(false)
  }
}

async function writeWindowsState(
  services: QaFrameRemoteServices,
  artifacts: Json,
  windowsForward: { host: string; port: number },
): Promise<void> {
  const statePath = process.env.QA_FRAME_REMOTE_STATE
  if (!statePath) return
  const state = {
    webPort: services.webPort,
    apiPort: services.apiPort,
    workspaceId: services.workspaceId,
    projectId: services.project.id,
    accountEmail: services.account.email,
    windowsGateway: windowsForward,
    ...artifacts,
  }
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
}

export async function holdForWindows(services: QaFrameRemoteServices, artifacts: Json): Promise<Json> {
  const holdMs = Number(process.env.QA_FRAME_REMOTE_HOLD_MS ?? '0')
  if (holdMs <= 0 || process.env.QA_FRAME_REMOTE_STATE === undefined) {
    return { held: false, reason: 'hold-disabled' }
  }
  const statePath = process.env.QA_FRAME_REMOTE_STATE!
  const releasePath = process.env.QA_FRAME_REMOTE_RELEASE ?? `${statePath}.release`
  const forward = await startQaFrameWindowsForward(services.webPort)
  try {
    await writeWindowsState(services, artifacts, forward)
    const startedAt = new Date().toISOString()
    const deadline = Date.now() + holdMs
    while (Date.now() < deadline && !existsSync(releasePath)) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 200))
    }
    return {
      held: true,
      startedAt,
      releasedAt: new Date().toISOString(),
      released: existsSync(releasePath),
      windowsGateway: forward,
    }
  } finally {
    await forward.close()
  }
}

export async function remoteEnvironment(services: QaFrameRemoteServices): Promise<Json> {
  let version: unknown = null
  try {
    const response = await fetch(`${REMOTE_PLATFORM_BASE_URL}/version`, { redirect: 'error' })
    version = await response.json()
  } catch {
    version = null
  }
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    webBase: services.webBase,
    apiBase: services.apiBase,
    remotePlatformBaseUrl: REMOTE_PLATFORM_BASE_URL,
    remotePlatformVersion: version,
    storageBoundary: 'remote platform-api with local COS filesystem simulator directory (not real COS)',
    namespace: services.namespace,
    previewTtlSeconds: Number(process.env.QA_FRAME_PREVIEW_TTL_SECONDS ?? '60'),
    proxyTamper: 'only enabled for the wrong digest scenario; all other traffic forwarded unchanged',
    remoteContractVersion: '0.2.0',
    serviceIdentityClientId: services.identity.clientId,
    serviceIdentityKeyId: services.identity.keyId,
    serviceIdentityEnvironment: services.identity.environment,
  }
}

export function assertExpectedVersion(report: Json, expected: string | undefined): void {
  if (expected === undefined) return
  const environment = report.environment as Json
  assert.equal((environment.remotePlatformVersion as Json | null)?.version, expected)
}
