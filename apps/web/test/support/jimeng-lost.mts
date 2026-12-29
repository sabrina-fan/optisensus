import { asRecord } from '../../lib/identity-client.ts'
import { expect, type Page } from '@playwright/test'
import { seedCredential } from '../../../api/test/support/mp-005-test-support.mts'
import { fillPrompt, selectModel } from './ic-008-video-flow.mts'
import { submitInvocationsOf } from './ic-008-video-runtime.mts'
import { blockExternal } from './identity-web-support.mts'
import { price, profileKey, project, type startPricing } from './mp-video-price-project.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { interceptLostReceipt } from './ic-008-video-recovery-flow.mts'

type Services = Awaited<ReturnType<typeof startPricing>>
async function localProject(page: Page, services: Services) {
  const target = await project(services, 'ic', 'lost')
  const sim = services.modelSimulator
  seedCredential(sim, target.ns, 'local', 'http')
  const modelId = 'seedance2.0mini'
  const generation = {
    kinds: ['video' as const],
    resolutions: ['720p'],
    aspectRatios: ['9:16'],
    maxCount: 1,
    referenceRoles: [],
    maxReferences: 0,
    workflows: [],
  }
  sim.seedProfile(target.ns, {
    purpose: 'media.generate',
    profileKey: 'local',
    provider: 'http',
    credentialAlias: 'local',
    modelId,
    capabilities: ['generation.video'],
    parameters: {
      aspectRatio: { type: 'enum', enum: ['9:16'], default: '9:16', required: false },
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
      durationSec: { type: 'integer', required: false, min: 4, max: 15, default: 6 },
    },
    generation,
  })
  await target.fund(modelId)
  price('admin', '0.200000')
  await blockExternal(page, services.webBase, services.blocked, [services.assets.url])
  await loginBrowserAccount(page, services.webBase, target.email)
  // 本用例只模拟浏览器收到的获批档案，实际请求走隔离 HTTP 模型和业务账本。
  await page.route('**/models/capabilities?*', async (route) => {
    const response = await route.fetch()
    const json = localCatalog(await response.json())
    await route.fulfill({ response, json })
  })
  page.setDefaultTimeout(8000)
  await page.goto(target.url)
  await selectModel(page, 'local')
  await page.getByTestId('video-resolution').selectOption('720p')
  await fillPrompt(page, '晴朗的海边，海浪轻轻拍打岸边。')
  return target.usage
}
export async function checkLostLocal(page: Page, services: Services) {
  const usage = await localProject(page, services)
  expect((await usage()).reservations).toHaveLength(0)
  const sim = services.modelSimulator
  const before = sim.operations.length
  const captured: Record<string, unknown>[] = []
  const keys: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/models/generate') || r.url().endsWith('/video/recover'))
      keys.push(String(asRecord(r.postDataJSON())?.idempotencyKey))
  })
  await interceptLostReceipt(page, captured)
  const submit = page.getByTestId('video-submit')
  await submit.click()
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  const task = page.getByTestId('video-task-item')
  await expect(task).toHaveAttribute('data-status', 'recovering')
  const key = await task.getAttribute('data-idempotency-key')
  expect(captured).toHaveLength(1)
  const held = await usage()
  expect(held.reservations.find((r) => r.unit === 'provider_fee_micros')).toMatchObject({
    status: 'reserved',
    estimatedAmount: 200000,
  })
  expect(held.reservations).toHaveLength(2)
  await page.screenshot({ path: '../../.cache/audit/lost.png', fullPage: true })
  await expect(submit).toBeDisabled()
  await page.reload()
  await selectModel(page, profileKey)
  await fillPrompt(page, '晴朗的海边，海浪轻轻拍打岸边。')
  await expect(submit).toBeDisabled()
  await submit.evaluate((el) => {
    if (el instanceof HTMLButtonElement) el.click()
  })
  expect(keys).toEqual([key])
  await page.route(
    '**/video/recover',
    (route) => route.fulfill({ status: 404, json: { code: 'VIDEO_ORDER_NOT_FOUND' } }),
    { times: 1 },
  )
  const recover = page.getByTestId('video-task-recover')
  await recover.click()
  await page.getByText('暂不生成').click()
  await expect(submit).toBeDisabled()
  expect((await usage()).ledgerEntries).toEqual(held.ledgerEntries)
  await recover.click()
  await expect(task).toHaveAttribute('data-status', 'succeeded')
  expect(keys).toEqual([key, key, key])
  const final = await usage()
  expect(final.ledgerEntries).toEqual(held.ledgerEntries)
  expect(amounts(final.reservations)).toEqual(amounts(held.reservations))
  expect(new Set(final.reservations.map((r) => r.usageId))).toEqual(
    new Set([(captured[0]!.invocation as { usageId: string }).usageId]),
  )
  expect(submitInvocationsOf(sim, before)).toHaveLength(1)
}

const amounts = (
  rows: import('../../../api/test/support/budgeted-call-http-fixtures.mts').ReservationView[],
) =>
  rows.map(({ id, usageId, status, estimatedAmount, settledAmount, measuredQuantity }) => ({
    id,
    usageId,
    status,
    estimatedAmount,
    settledAmount,
    measuredQuantity,
  }))

function localCatalog(input: unknown) {
  const json = asRecord(input)
  if (!Array.isArray(json?.profiles)) throw new Error('合成目录缺失')
  const local = json.profiles.map(asRecord).find((p) => p?.profileKey === 'local')
  const parameters = asRecord(local?.parameters)
  const generation = asRecord(local?.generation)
  if (!local || !parameters || !generation) throw new Error('合成档案缺失')
  local.provider = 'jimeng'
  delete parameters.aspectRatio
  generation.modes = ['text2video']
  return json
}
