import { createApiClient } from '../../api/test/support/identity-http-client.mts'
import * as identity from '../../api/test/support/identity-http-fixtures.mts'
import * as roles from '../../api/test/support/permissions-http-flow.mts'
import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import * as tasks from '../../api/test/support/tasks-http-harness.mts'
import { root, webDir, webEntry } from './support/identity-fixtures.mts'
const directory = resolve(root, '.cache/qa-budget-version-1229')
export const evidence = resolve(directory, 'live')
export const panel = (page: Page) => page.getByRole('region', { name: '预算待核' })
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export async function startLive() {
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const h = await tasks.startTaskHarness({ extraEnv: { OPTISENSUS_PUBLIC_WEB_URL: origin } })
  try {
    const sc = await h.scenario('ic')
    const web = await startOnPort(port, {
      args: [webEntry],
      cwd: webDir,
      env: () => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: h.base,
        OPTISENSUS_PUBLIC_WEB_URL: origin,
      }),
      health: () => origin + '/api/health',
      label: 'BPA-06 管理待核',
    })
    return { h, sc, origin, web }
  } catch (error) {
    await h.close()
    throw error
  }
}

export async function matrix(
  page: Page,
  prefix: 'panel' | 'oldest' | 'detail' | 'closed' | 'third' = 'panel',
) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo(0, 0)
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      const suffix = width + '-' + colorScheme + '.png'
      if (prefix !== 'oldest' && prefix !== 'panel') {
        if (prefix === 'detail')
          await panel(page).screenshot({
            animations: 'disabled',
            path: resolve(directory, 'panel-' + suffix),
          })
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({
          fullPage: true,
          animations: 'disabled',
          path: resolve(directory, prefix + '-' + suffix),
        })
        continue
      }
      if (prefix === 'panel')
        await page.screenshot({
          path: resolve(evidence, 'full-' + prefix + '-' + suffix),
          animations: 'disabled',
          fullPage: true,
        })
      const clip = await panel(page).boundingBox()
      if (!clip) throw Error('未显示待核面板')
      await page.screenshot({ path: resolve(evidence, prefix + '-' + suffix), clip, fullPage: true })
    }
  }
}
export function permissions(h: tasks.TaskHarness): roles.PermissionContext {
  return {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: h.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identity.identityConfig, environment: 'test' },
    probes: [],
    output: () => h.output(),
    adminToken: identity.adminToken,
    sessionSecret: identity.sessionSecret,
    privatePem: identity.privatePem,
  }
}

export async function loseReceipt(page: Page, origin: string) {
  const session = await page.context().newCDPSession(page)
  await session.send('Fetch.enable', {
    patterns: [{ urlPattern: origin + '/*/reviews/*/actions', requestStage: 'Response' }],
  })
  return {
    done: new Promise<number | undefined>((resolveLoss, reject) => {
      session.once('Fetch.requestPaused', (event) => {
        session
          .send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'ConnectionReset' })
          .then(() => session.detach())
          .then(() => resolveLoss(event.responseStatusCode), reject)
      })
    }),
  }
}
