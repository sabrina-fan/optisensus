import { expect } from '@playwright/test'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { startOnPort, freePort } from '../../../tools/dev/services-harness.mts'
import {
  startApiHttpTestEnvironment,
  createTestFlowContext,
} from '../../api/test/support/api-http-test-env.mts'
import { startAssetsPlatformStub } from '../../api/test/support/assets-platform-stub.mts'
import { startPlatformGateway } from '../../api/test/support/platform-gateway.mts'
import { startMp003Simulator } from '../../api/test/support/mp-003-simulator.mts'
import { identityConfig, publicKey } from '../../api/test/support/identity-http-fixtures.mts'
import { closeResources, type CleanupStep } from '../../api/test/support/startup-cleanup.mts'
import type { Page } from '@playwright/test'
import type { SyntheticGroup } from '../../api/test/support/projects-http-flow.mts'
import { createSyntheticGroup } from '../../api/test/support/projects-http-flow.mts'
import {
  createActiveAccount,
  inviteMember,
  revokeEntitlement,
  acceptInvitation,
} from '../../api/test/support/permissions-http-flow.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'

export type Live = {
  platform: Awaited<ReturnType<typeof startAssetsPlatformStub>>
  simulator: Awaited<ReturnType<typeof startMp003Simulator>>
  readerCookie: string
  owner: SyntheticGroup
  containerName: string
  revokeIc: () => Promise<void>
  origin: string
}
async function startMedia(steps: CleanupStep[]) {
  // 预览读取须与网关同源，转码传输由 MP-002 桩独立签发回环授权。
  let host = ''
  const platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: 65536,
    readGrantHost: () => host,
  })
  steps.unshift(() => platform.close())
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  steps.unshift(() => simulator.close())
  const gateway = await startPlatformGateway({
    routes: ['/v2/', '/v3/'].map((prefix) => ({ prefix, target: simulator.url })),
    fallback: platform.url,
  })
  steps.unshift(() => gateway.close())
  host = new URL(gateway.url).host
  return { platform, simulator, gateway }
}
export async function withBoard(page: Page, run: (env: Live) => Promise<void>) {
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
  const steps: CleanupStep[] = []
  try {
    const { platform, simulator, gateway } = await startMedia(steps)
    const env = await startApiHttpTestEnvironment({
      batch: 'icderivelive',
      label: 'IC-003 正式画布',
      extraEnv: { OPTISENSUS_PUBLIC_WEB_URL: origin, TC_PLATFORM_BASE_URL: gateway.url },
    })
    steps.unshift(() => env.stop())
    const web = await startOnPort(port, {
      args: [webEntry],
      cwd: webDir,
      env: () => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: env.base,
        OPTISENSUS_PUBLIC_WEB_URL: origin,
      }),
      health: () => origin + '/api/health',
      label: 'IC-003 Web',
    })
    steps.unshift(() => web.stop())
    const ctx = createTestFlowContext(env)
    const owner = await createSyntheticGroup(ctx, 'derive-board', 'ic')
    const reader = await createActiveAccount(ctx, 'derive-read@example.test', '只读演示')
    const invitation = await inviteMember(
      ctx,
      owner.account.cookie,
      owner.workspaceId,
      reader.email,
      'viewer',
    )
    await acceptInvitation(ctx, reader.cookie, invitation)
    await login(page, origin, owner.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + owner.workspaceId)
    await run({
      platform,
      simulator,
      owner,
      containerName: env.container.containerName,
      readerCookie: reader.cookie,
      revokeIc: () => revokeEntitlement(ctx, owner.account.cookie, owner.workspaceId, 'ic'),
      origin,
    })
  } finally {
    await closeResources(steps)
    expect(blocked).toEqual([])
  }
}
