import assert from 'node:assert/strict'
import { parseRunBody, runRequestHash } from '../../src/image-workflows/policy.ts'
import { activeHarness as harness } from './budgeted-call-http-fixtures.mts'
import {
  imageWorkflowsPath,
  runBody,
  workbenchBase,
  type RunView,
  type Setup,
} from './ic-006-image-workflow-support.mts'

export async function persistBatch(state: Setup, accepted: boolean) {
  // 只持久化批次和运行项，可选地通过生成入口受理首项，不执行工作流回写。
  const { connectImageWorkflowStore } = (await import(
    new URL('../../dist/image-workflow-store.js', import.meta.url).href
  )) as typeof import('../../src/image-workflow-store.ts')
  const { newRunRecord, newItemRecord } = (await import(
    new URL('../../dist/image-workflows/runtime.js', import.meta.url).href
  )) as typeof import('../../src/image-workflows/runtime.ts')
  const { workspaceId, namespace: ownerNamespace, account } = state.sc.group
  const scope = { workspaceId, ownerNamespace, projectId: state.projectId }
  const runtime = { scope, userId: account.userId, cookieHeader: account.cookie }
  const parsed = parseRunBody(runBody(state, 'ic006-stop'))
  assert.ok(parsed.ok)
  const store = await connectImageWorkflowStore(harness.space.runtimeEnv.OPTISENSUS_WORKFLOWS_DATABASE_URL!)
  try {
    const binding = await store.findBinding(scope, state.bindingId)
    assert.ok(binding)
    const now = new Date().toISOString()
    const record = newRunRecord(runtime, binding, {
      idempotencyKey: parsed.value.idempotencyKey,
      requestHash: runRequestHash(parsed.value),
      now,
      total: 2,
    })
    const items = ['水彩风格的湖面', '油画风格的山峦'].map((prompt, position) =>
      newItemRecord(runtime, record.id, now, {
        position,
        label: parsed.value.items[position]!.label,
        rendered: {
          prompt,
          parameters: { prompt },
          variables: position === 0 ? { subject: '湖面', style: '水彩' } : { subject: '山峦', style: '油画' },
        },
      }),
    )
    await store.createRunWithItems(record, items)
    if (accepted) {
      const response = await harness.request(
        `${workbenchBase(state.sc)}/projects/${state.projectId}/models/generate`,
        {
          method: 'POST',
          cookie: account.cookie,
          body: {
            purpose: 'media.generate',
            profileKey: binding.config.profileKey,
            kind: 'image',
            aspectRatio: '1:1',
            parameters: items[0]!.parameters,
            idempotencyKey: `iwf-${record.id}-0`,
          },
        },
      )
      assert.equal(response.status, 202, response.text)
    }
  } finally {
    await store.disconnect()
  }
}

export async function interruptedBatch(state: Setup, accepted = true) {
  await persistBatch(state, accepted)
  const list = await harness.request(`${imageWorkflowsPath(state.sc, state.projectId)}/runs`, {
    cookie: state.sc.group.account.cookie,
  })
  const run = (list.body as { runs: RunView[] }).runs[0]!
  assert.deepEqual(
    run.items.map((item) => item.status),
    ['pending', 'pending'],
  )
  return run
}
