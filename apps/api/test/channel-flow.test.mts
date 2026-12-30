import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSample, failInitialCanvasNodes } from './support/workflows-http-flow.mts'
import { startWorkflowHarness, runOf, stepOf } from './support/workflows-http-harness.mts'

test('QA-CHANNEL 工作流无预算仍受理两项并保留原单', async (t) => {
  const previous = process.env.OPTISENSUS_MODEL_METER_ONLY
  process.env.OPTISENSUS_MODEL_METER_ONLY = 'true'
  t.after(() => {
    if (previous === undefined) delete process.env.OPTISENSUS_MODEL_METER_ONLY
    else process.env.OPTISENSUS_MODEL_METER_ONLY = previous
  })
  const h = await startWorkflowHarness()
  t.after(() => h.close())
  const sc = await h.scenario('ic')
  const { sample, workflowId } = await createSample(h, sc, '无价计量')
  const run = runOf(await h.createRun(sc, workflowId, sample.inputs), 201)
  assert.partialDeepStrictEqual(run, { meterOnly: true, progress: { running: 2 } })
  assert.equal((await h.listTasks(sc)).length, 2)

  await failInitialCanvasNodes(h, sc, run.runId, stepOf(run, 'node-source'))
  const summary = await h.request(
    '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/usage/summary',
    { cookie: sc.group.account.cookie },
  )
  assert.equal(summary.status, 200, summary.text)
  const rows = (summary.body as { reservations: { status: string; usageId: string }[] }).reservations
  assert.equal(rows.length, 2)
  const settled = rows.find((row) => row.status === 'settled')
  assert.ok(settled?.usageId)
  assert.partialDeepStrictEqual(settled, {
    meterOnly: true,
    measuredQuantity: 360,
    usage: [{ unit: 'compute_ms', measured: 1200 }],
  })
  assert.ok(rows.some((row) => row.status === 'released'))
})
