import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { freePort, startOnPort } from '../../../../tools/dev/services-harness.mts'
import { startRemakePlanHarness } from '../../../api/test/support/remake-plan-http-harness.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { blockExternal } from './identity-web-support.mts'

export type Harness = Awaited<ReturnType<typeof startRemakePlanHarness>>
export async function login(page: Page, origin: string, cookie: string) {
  const i = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1).split(';')[0]!, url: origin }])
}
async function open(page: Page, h: Harness, origin: string) {
  const { group } = await h.scenario('history')
  seedLProfile(h.modelSimulator, group.namespace, { profileKey: 'aaa-first', modelId: 'first-v1' })
  seedLProfile(h.modelSimulator, group.namespace, {
    profileKey: 'canvas-chat',
    modelId: 'vendor-l-canvas-chat-v1',
  })
  await login(page, origin, group.account.cookie)
  await page.goto(origin + '/ic-010/assistant-lab?workspaceId=' + group.workspaceId)
  await page.getByTestId('canvas-create').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await page.getByTestId('model-profile-select').selectOption('canvas-chat')
}

export async function withAssistant(
  page: Page,
  run: (h: Harness, origin: string) => Promise<void>,
  env: Record<string, string> = {},
  webEnv: Record<string, string> = {},
) {
  const h = await startRemakePlanHarness()
  let web: Awaited<ReturnType<typeof startOnPort>> | undefined
  try {
    const port = await freePort()
    const origin = 'http://127.0.0.1:' + port
    const blocked: string[] = []
    await blockExternal(page, origin, blocked)
    await h.restart({ OPTISENSUS_PUBLIC_WEB_URL: origin, ...env })
    web = await startOnPort(port, {
      args: [resolve('scripts/start.mts')],
      cwd: process.cwd(),
      env: (p) => ({
        ...process.env,
        ...webEnv,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(p),
        OPTISENSUS_API_BASE_URL: h.base,
        OPTISENSUS_PUBLIC_WEB_URL: origin,
      }),
      health: (p) => 'http://127.0.0.1:' + p + '/api/health',
      label: 'IC-010 画布助手',
    })
    await run(h, origin)
    expect(blocked).toEqual([])
  } finally {
    await web?.stop()
    await h.close()
  }
}
export async function withChat(page: Page, run: (page: Page) => Promise<void>) {
  await withAssistant(page, async (h, origin) => {
    await open(page, h, origin)
    await run(page)
  })
}
export function observePosts(page: Page, suffix: string) {
  const requests: Record<string, unknown>[] = []
  page.on('request', (r) => {
    if (r.url().endsWith(suffix)) requests.push(r.postDataJSON())
  })
  return requests
}
export async function submitQuestion(page: Page, question: string) {
  await page.getByTestId('assistant-message').fill(question)
  await page.getByTestId('assistant-run').click()
}
export function chatControls(page: Page) {
  const field = (id: string) => page.getByTestId(id)
  const panel = field('history-transcript')
  const requests = observePosts(page, '/assistant/run')
  async function send(question: string) {
    await submitQuestion(page, question)
    await expect(field('assistant-message')).toHaveValue('')
    await expect(panel).toContainText(question)
  }
  return { field, panel, requests, send }
}
