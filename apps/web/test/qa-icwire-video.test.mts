import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Page, type Request } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { interceptLostReceipt } from './support/ic-008-video-recovery-flow.mts'
import { IC008_ASSETS, setupVideoRuntime, type VideoRuntime } from './support/ic-008-video-runtime.mts'
import { loginOwner } from './support/ic-008-video-flow.mts'
import {
  fillFullReferenceForm,
  recordGenerateRequests,
  submitExpectSuccess,
} from './support/ic-008-video-archive-flow.mts'

const EXPECTED_REFERENCES = [
  {
    role: 'first_frame',
    sample: {
      assetVersionId: IC008_ASSETS.grid.versionId,
      digest: IC008_ASSETS.grid.digest,
      mediaType: 'image/png',
    },
  },
  {
    role: 'last_frame',
    sample: {
      assetVersionId: IC008_ASSETS.tail.versionId,
      digest: IC008_ASSETS.tail.digest,
      mediaType: 'image/jpeg',
    },
  },
  {
    role: 'video_reference',
    sample: {
      assetVersionId: IC008_ASSETS.cuts.versionId,
      digest: IC008_ASSETS.cuts.digest,
      mediaType: 'video/mp4',
    },
  },
  {
    role: 'audio_reference',
    sample: {
      assetVersionId: IC008_ASSETS.voice.versionId,
      digest: IC008_ASSETS.voice.digest,
      mediaType: 'audio/wav',
    },
  },
] as const

test('IC-008 预检与最终模型请求保留四种参考和系统词，刷新不重投', { timeout: 180000 }, async (t) => {
  const runtime = await setupVideoRuntime()
  t.after(() => runtime.close())
  const { services } = runtime
  const change = (video: string) => saveVideoPrompt(runtime, video)
  await change('  推镜🌙  ')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1024 } })
  await loginOwner(page, runtime)
  const traffic = recordGenerateRequests(page)
  await fillFullReferenceForm(page, '山谷')
  const expected = '推镜🌙\n\n山谷'
  await expect(page.getByText(expected, { exact: true })).toBeVisible()
  await page.getByText(expected, { exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: resolve(root, '.cache/qa71/video.png') })
  const [pricing] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/models/generate/video/quote'),
    ),
    submitExpectSuccess(page),
  ])
  assert.equal(pricing.status(), 200)
  const { quote } = (await pricing.json()) as { quote: { confirmation: string } }
  assert.equal(traffic.submitBodies.length, 1)
  const { confirmation, ...business } = traffic.submitBodies[0] as Record<string, unknown>
  assert.ok(typeof confirmation === 'string')
  assert.match(confirmation, /^[a-f0-9]{64}$/u)
  assert.equal(confirmation, quote.confirmation)
  assert.deepEqual(business, pricing.request().postDataJSON())
  assert.deepEqual([business], traffic.preflightBodies)
  const body = traffic.submitBodies[0] as {
    parameters: { prompt: string }
    references: { role: string }[]
    count: number
  }
  assert.equal(body.parameters.prompt, expected)
  assert.equal(body.count, 1)
  assert.deepEqual(
    body.references.map((r) => r.role),
    ['first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  )
  await assertFinalInvocation(runtime, expected)
  await change('后续')
  await page.reload()
  await expect(page.getByTestId('video-task-item')).toHaveAttribute('data-status', 'succeeded')
  assert.equal(services.modelSimulator.operations.filter((o) => o.kind === 'submit').length, 1)
  await lostReceipt(page, runtime, change)
  assert.deepEqual(services.blocked, [])
})

async function saveVideoPrompt({ services, workspaceId, owner }: VideoRuntime, video: string) {
  const res = await fetch(
    services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/models/system-prompts',
    {
      method: 'PUT',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: '', text: '', video, workflow: '', workflowAgent: '' }),
    },
  )
  assert.equal(res.status, 200)
}

async function assertFinalInvocation({ services }: VideoRuntime, expected: string) {
  expect(
    services.modelSimulator.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')
      ?.body,
  ).toMatchObject({
    parameters: {
      prompt: expected,
      negativePrompt: '合成负面词',
      duration: '6',
      aspectRatio: '9:16',
      generateAudio: true,
    },
    input: {
      generation: {
        kind: 'video',
        count: 1,
        aspectRatio: '9:16',
        references: EXPECTED_REFERENCES,
      },
    },
  })
}

async function lostReceipt(page: Page, { services }: VideoRuntime, change: (value: string) => Promise<void>) {
  const traffic = recordGenerateRequests(page)
  const committed: Record<string, unknown>[] = []
  const recoveries: Request[] = []
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname.endsWith('/models/generate/video/recover')
    )
      recoveries.push(request)
  })
  await interceptLostReceipt(page, committed)
  await fillFullReferenceForm(page, '流云')
  await page.getByTestId('video-submit').click()
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  const task = page.getByTestId('video-task-item').first()
  await expect(task).toHaveAttribute('data-status', 'recovering')
  assert.equal(committed.length, 1)
  const original = committed[0]!
  assert.equal(original.replayed, false)
  const { invocationId } = original.invocation as { invocationId: string }
  assert.ok(invocationId)
  const { purpose, idempotencyKey } = traffic.submitBodies[0] as { purpose: string; idempotencyKey: string }
  await expect(task).toHaveAttribute('data-idempotency-key', idempotencyKey)
  const submissions = () => services.modelSimulator.operations.filter((o) => o.kind === 'submit').length
  assert.equal(submissions(), 2)
  await change('另一设置')
  await page.reload()
  await task.getByTestId('video-task-recover').click()
  await expect(task).toHaveAttribute('data-status', 'succeeded')
  await expect(task).toContainText('后续\n\n流云')
  assert.equal(traffic.submitBodies.length, 1)
  assert.equal(recoveries.length, 1)
  const recovery = recoveries[0]!
  assert.deepEqual(recovery.postDataJSON(), { operation: purpose, idempotencyKey })
  const response = await recovery.response()
  assert.ok(response)
  assert.equal(response.status(), 200)
  assert.partialDeepStrictEqual(await response.json(), { replayed: true, invocation: { invocationId } })
  await expect(task).toHaveAttribute('data-idempotency-key', idempotencyKey)
  await expect(task).toHaveAttribute('data-invocation-id', invocationId)
  assert.equal(submissions(), 2)
}
