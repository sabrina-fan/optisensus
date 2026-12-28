import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { join } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { startOnPort } from '../../../tools/dev/services-harness.mts'
import { buildWebEnv } from '../../../tools/dev/integration/service-env.mts'
import { services, create, type Mixed, type Task } from '../../api/test/qa-jm-mixed-runtime.mts'
import { settle } from '../../api/test/qa-jm-mixed-billing.mts'
import { assertJmError } from '../../api/test/support/jm-http-flow.mts'
import type { SegmentState } from '../../api/test/support/jm-013-segment-review-fixtures.mts'
import type {
  GenerationResponse,
  GenerationAttemptView,
} from '../../api/test/support/jm-010-generation-types.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { taskItem } from './support/jm-013-segment-review-web-flow.mts'

async function open(t: TestContext, base: Mixed, task: Task) {
  const { env, group, project, api } = base
  const { context } = env
  const { ports, databaseName } = context.state
  const origin = 'http://127.0.0.1:' + ports.web
  const web = await startOnPort(ports.web, {
    cwd: webDir,
    args: [webEntry],
    env: () => ({
      ...process.env,
      ...buildWebEnv({ ...context, ports, databaseName }),
      OPTISENSUS_API_BASE_URL: api.base,
    }),
    health: () => origin + '/api/health',
    label: 'JM 混价',
  })
  t.after(() => web.stop())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1420, height: 1050 },
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(12000)
  const blocked: string[] = []
  await blockExternal(page, origin, blocked, [env.gateway.url])
  await login(page, origin, group.account.cookie)
  const url = origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId
  const reload = async () => {
    await page.goto(url)
    await taskItem(page, task.id).click()
    await expect(page.getByTestId('narration-generation-segment-1')).toBeVisible()
  }
  await reload()
  return { page, reload, blocked }
}

async function capture(page: Page, name: string) {
  const dir = process.env.JM_MIXED_EVIDENCE
  if (dir) await page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' })
}
async function send(page: Page, name: string, action: string) {
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/generation/' + action),
  )
  await page.getByTestId('narration-' + name).click()
  const r = await response
  assert.equal(r.status(), 200, await r.text())
  const { attempt } = (await r.json()) as GenerationResponse
  assert.ok(attempt)
  assert.equal(attempt.status, 'succeeded', attempt.errorCode ?? '')
  return attempt
}
async function checkPrice(page: Page, task: Task, index: number, priced: boolean) {
  const row = (await task.budget()).rows[index - 1]
  const expected = index === 1 ? '5.000125' : '6.000150'
  console.log(JSON.stringify(row))
  assert.partialDeepStrictEqual(row, {
    index,
    can_reserve: true,
    price_source: priced ? 'provider' : 'unknown',
    rate_per_second: priced ? 1000025 : null,
    estimated_amount_cny: priced ? { amount: expected } : null,
  })
  const price = page.getByTestId('jm-price-' + index)
  await expect(price).toContainText(priced ? '渠道报价 · 预计 ' + expected + ' 元' : '费用未知，可能超出预算')
  await price.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await capture(page, (priced ? 'priced' : 'unknown') + index)
}
async function segments(task: Task) {
  const r = await task.get('/segment-reviews')
  assert.equal(r.status, 200)
  return (r.body as SegmentState).segments
}
for (const reverse of [false, true]) {
  test(reverse ? '反向 720p 无价 → 480p 有价' : '正向 720p 有价 → 480p 无价', async (t) => {
    const base = await services(t, reverse)
    const task = await create(base, '双仓按段核价')
    const { page, reload, blocked } = await open(t, base, task)
    const { orders } = base.local
    await checkPrice(page, task, 1, !reverse)
    const first = await send(page, 'generation-submit-1', 'submit')
    await settle(base, task, first)
    await task.confirm(first.versionId)
    await reload()
    await checkPrice(page, task, 2, reverse)
    const second = await send(page, 'generation-submit-2', 'submit')
    await settle(base, task, second)
    await reload()
    const old = await segments(task)
    await page.getByTestId('narration-generation-remake-preview-2').click()
    const preview = page.getByTestId('narration-remake-cost-2')
    await expect(preview).toContainText(reverse ? '6.000150 元' : '费用未知')
    await expect(preview).toHaveAttribute('data-additional-amount', reverse ? '6000150' : '')
    await capture(page, 'preview-' + reverse)
    assert.equal(orders.length, 2)
    const remake = await send(page, 'remake-confirm-2', 'remake')
    await settle(base, task, remake)
    await reload()
    const budget = await verifyRemake(base, task, old, second, remake)
    if (!reverse) {
      await base.rotate()
      const changed = await task.generate('replace', {
        expectedVersion: await task.version(),
        segmentIndex: 1,
        idempotencyKey: 'mixed-stale',
        expectedPriceVersion: 'jm-v1',
      })
      assertJmError(changed, base.group, 409, 'JM_BUDGET_REQUEST_CONFLICT')
      const after = await task.budget()
      assert.deepEqual(after.requests, budget.requests)
      assert.deepEqual(after.ledger_entries, budget.ledger_entries)
      t.diagnostic('过期报价 jm-v1 → jm-v2 ' + changed.status + ' ' + changed.text)
      assert.equal(orders.length, 3)
    }
    assert.deepEqual(blocked, [])
  })
}

async function verifyRemake(
  base: Mixed,
  task: Task,
  old: SegmentState['segments'],
  second: GenerationAttemptView,
  remake: GenerationAttemptView,
) {
  const {
    reverse,
    local: { orders },
  } = base
  const now = await segments(task)
  assert.ok(now[1] && old[1] && remake.artifact && second.artifact)
  assert.deepEqual(now[0], old[0])
  const previous = old[1].versions[0]!
  assert.match(previous.sha256, /^[a-f0-9]{64}$/u)
  assert.equal(previous.isActive, true)
  assert.equal(now[1].activeVersionId, remake.versionId)
  assert.notEqual(remake.versionId, previous.versionId)
  assert.equal(remake.versionNumber, 2)
  assert.equal(second.artifact.digest, previous.sha256)
  assert.notEqual(remake.artifact.digest, previous.sha256)
  assert.equal(now[1].versions.find((v) => v.isActive)?.sha256, remake.artifact.digest)
  assert.equal(now[1].versions.length, 2)
  assert.partialDeepStrictEqual(
    now[1].versions.find((v) => v.versionId === previous.versionId),
    { isActive: false, sha256: previous.sha256, versionNumber: 1 },
  )
  const budget = await task.budget()
  assert.equal(budget.requests.length, 3)
  assert.equal(budget.actual_spent_total, 9750000)
  assert.deepEqual(
    budget.ledger_entries.filter((e) => e.kind === 'reserve').map((e) => e.reserved_delta),
    reverse ? [6000150, 6000150] : [5000125],
  )
  assert.deepEqual(
    orders.map((o) => [o.resolution, o.duration]),
    [
      ['720p', 5],
      ['480p', 6],
      ['480p', 6],
    ],
  )
  console.log(
    JSON.stringify({
      orders,
      old: previous.sha256,
      active: remake.versionId,
      newDigest: remake.artifact.digest,
      entries: budget.ledger_entries,
      speech: base.local.speech,
    }),
  )
  return budget
}
