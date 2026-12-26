import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startFrameStudioWebServices } from './support/frame-studio-web-services.mts'
import {
  assertJobAccepted,
  assertTerminalJob,
  getJob,
  openTerminalJobAfterReopen,
  submitJobInBrowser,
  waitPlatformExecution,
  waitPlatformExecutionSucceeded,
  waitWorkerJobSucceeded,
} from './support/qa-shared-worker-browser-checks.mts'

type Services = Awaited<ReturnType<typeof startFrameStudioWebServices>>

async function submitAcceptedJob(
  services: Services,
  blocked: string[],
): Promise<{ jobId: string; executionId: string; acceptedStatus: string }> {
  const browser = await chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    await blockExternal(page, services.webBase, blocked)
    const submitted = await submitJobInBrowser(page, services, services.project.id)
    const execution = await waitPlatformExecution(services, submitted.versionId)
    const accepted = await getJob(services, services.project.id, submitted.jobId)
    assertJobAccepted(accepted, '页面提交后任务尚未终态')
    await context.close()
    return {
      jobId: submitted.jobId,
      executionId: execution.executionId,
      acceptedStatus: String(accepted.status),
    }
  } finally {
    await browser.close()
  }
}

async function reopenInFreshBrowser(services: Services, blocked: string[], jobId: string): Promise<void> {
  const browser = await chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    await blockExternal(page, services.webBase, blocked)
    await openTerminalJobAfterReopen(page, services, services.project.id, jobId)
    await context.close()
  } finally {
    await browser.close()
  }
}

test('关闭浏览器后已受理取帧任务由独立业务 Worker 自动推进到终态', { timeout: 180000 }, async () => {
  const services = await startFrameStudioWebServices()
  const blocked: string[] = []
  try {
    const accepted = await submitAcceptedJob(services, blocked)
    const browserClosedAt = Date.now()
    await waitPlatformExecutionSucceeded(services, accepted.executionId)
    const afterClose = await getJob(services, services.project.id, accepted.jobId)
    assertJobAccepted(afterClose, '关闭浏览器后尚未经 Worker 对账')
    assert.ok(Date.now() >= browserClosedAt)
    const workerResult = await waitWorkerJobSucceeded(services, services.project.id, accepted.jobId)
    assert.match(workerResult.output, /"event":"worker\.ready"/u)
    assert.ok(workerResult.workerPid > 0)
    await assertTerminalJob(services, services.project.id, accepted.jobId, workerResult.job)
    await reopenInFreshBrowser(services, blocked, accepted.jobId)
    assert.deepEqual(blocked, [])
    console.log(
      `QA_SHARED_WORKER_RECORD ${JSON.stringify({
        jobId: accepted.jobId,
        executionId: accepted.executionId,
        acceptedStatus: accepted.acceptedStatus,
        afterCloseStatus: afterClose.status,
        workerPid: workerResult.workerPid,
        terminalStatus: workerResult.job.status,
        reopened: true,
      })}`,
    )
  } finally {
    await services.close()
  }
})
