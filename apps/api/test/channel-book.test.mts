import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import {
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  creationResponseBody,
  creationRunOf,
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'
import { videoPrice } from './support/ic-video-price.mts'

test('QA-CHANNEL 图书无预算无价时校验确认摘要，提交后保留原单', async (t) => {
  const harness = await startBookStudioApiHarness({
    apiEnv: { OPTISENSUS_MODEL_METER_ONLY: 'true', OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' },
  })
  t.after(() => harness.stop())
  const { ctx, simulator } = harness
  const group = await createSyntheticGroup(ctx, 'channel-biz', 'cy')
  seedFreeProfiles(harness, group.namespace)
  videoPrice(simulator, 'free-default')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const response = await createCreation(ctx, group, book.id, draft.id, {
    mode: 'free',
    brief: '合成阅读画面',
    profileKey: 'free-default',
  })
  const run = creationRunOf(creationResponseBody(response))
  assert.equal(run.billing?.status, 'usage_only')
  assert.match(run.billing?.description ?? '', /待核/u)
  const confirm = (billingDigest: string) =>
    confirmCreation(ctx, group, book.id, run.id, {
      confirmationId: run.confirmation?.id,
      billingDigest,
      confirmed: true,
    })
  assert.ok(run.confirmation)
  assert.ok((await confirm('a'.repeat(64))).status >= 400)
  const result = await confirm(String(run.confirmation.digest))
  assert.equal(creationRunOf(creationResponseBody(result)).status, 'completed', result.text)
  const summary = await ctx.client.request(
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/cy/usage/summary',
    { cookie: group.account.cookie },
  )
  assert.equal(summary.status, 200)
  const rows = (summary.body as { reservations: { model: string; usageId: string }[] }).reservations.filter(
    (r) => r.model === 'synthetic-book-free',
  )
  assert.equal(rows.length, 1)
  assert.ok(rows[0]?.usageId)
})
