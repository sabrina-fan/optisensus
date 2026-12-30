import { test, expect } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { resolve } from 'node:path'
import {
  setupVideoRuntime,
  submitInvocationsOf,
  readArchivedVersionLink,
} from './support/ic-008-video-runtime.mts'
import { openVideo, seedControls, videoCanvas } from './support/ic-video-draft.mts'
test.use({ actionTimeout: 10000, viewport: { width: 1440, height: 1000 } })
test('IC-VIDEO-DRAFT 原稿与正片独立归档，转正仅绑定原调用和版本', async ({ page }) => {
  const runtime = await setupVideoRuntime({ TC_PLATFORM_MP005_VERSION: '0.9.0' })
  try {
    seedControls(runtime, { draftPromotion: { resolutions: ['1080p'] } })
    const sim = runtime.services.modelSimulator
    const before = sim.operations.length
    await openVideo(page, runtime, 'draft')
    await expect(page.locator('output')).toContainText('已授权')
    for (const name of ['生成草稿', '转为正片']) {
      await page.getByRole('button', { name }).click()
      if (name === '转为正片') sim.loseNextResponseAfterCommit()
      await page.getByRole('button', { name: '确认生成', exact: true }).click()
    }
    await expect(page.locator('output')).toContainText('正片')
    expect(submitInvocationsOf(sim, before)).toHaveLength(2)
    const calls = sim.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
    expect(calls[0]?.body).toMatchObject({ contractVersion: '0.8.0', parameters: { draft: true } })
    expect(calls[1]?.body).toMatchObject({
      contractVersion: '0.9.0',
      parameters: {},
      input: {
        generation: {
          resolution: '1080p',
          sourceDraft: { invocationId: expect.any(String), platformVersionId: expect.any(String) },
        },
      },
    })
    await page.locator('main').screenshot({ path: resolve(root, '.cache/config/draft-html.png') })
    await denyInvalidPromotions(runtime)
    const open = await videoCanvas(page, runtime)
    for (let n = 0; n < 2; n++) {
      if (n) await page.reload()
      const panel = await open()
      const details = panel.locator('details').filter({ hasText: '草稿转 1080p 正片' })
      await details.locator('summary').click()
      await details.getByText('读取原任务').click()
      await details.getByLabel('原任务').selectOption({ index: 1 })
      await expect(details).toContainText('草稿版本')
      await details.getByText('转正片或查询原单').click()
      await expect(details).toContainText('1080p 正片 ·')
      expect(submitInvocationsOf(sim, before)).toHaveLength(2)
      await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
      await details.screenshot({ path: resolve(root, '.cache/config/draft-react.png') })
    }
  } finally {
    await runtime.close()
  }
})

async function denyInvalidPromotions(runtime: Awaited<ReturnType<typeof setupVideoRuntime>>) {
  const {
    owner,
    viewer,
    namespace,
    workspaceId,
    projectId,
    services: { apiBase, modelSimulator: sim },
  } = runtime
  const path = `${apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/models/generate`
  const [draft, film] = submitInvocationsOf(sim)
  if (!draft || !film) throw Error('未查到草稿和正片')
  const v = sim.invocation(namespace, draft.invocationId)
  const f = sim.invocation(namespace, film.invocationId)
  if (!v || !f) throw Error('原单归属不符')
  expect(f.parameters).toMatchObject({ prompt: '港湾日出', draft: false })
  const output = v.output as {
    draftPromotion: { expiresAt: string; canPromote: boolean; platformVersionId: string }
  }
  const promotion = output.draftPromotion
  const sourceDraft = { invocationId: v.id, platformVersionId: promotion.platformVersionId }
  await verifyPair(runtime, sourceDraft, f)
  const body = {
    purpose: v.purpose,
    profileKey: v.profileKey,
    idempotencyKey: 'rejected',
    expectedModel: { modelId: v.modelId, configVersion: v.configVersion },
    kind: 'video',
    parameters: {},
    resolution: '1080p',
    sourceDraft,
  }
  const quote = (cookie: string, request: unknown) =>
    fetch(path + '/video/quote', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
  const priced = () => sim.requests.filter((r) => r.path.endsWith('/cost/quote')).length
  const count = priced()
  expect((await quote(viewer.cookie, body)).status).toBe(403)
  expect(
    (await quote(owner.cookie, { ...body, sourceDraft: { ...sourceDraft, platformVersionId: 'wrong' } }))
      .status,
  ).toBe(422)
  const expires = promotion.expiresAt
  promotion.expiresAt = '2020-01-01T00:00:00Z'
  expect((await quote(owner.cookie, body)).status).toBe(422)
  promotion.expiresAt = expires
  promotion.canPromote = false
  expect((await quote(owner.cookie, body)).status).toBe(422)
  promotion.canPromote = true
  sim.setAuthorization(namespace, v.profileKey, 'revoked', null)
  expect((await quote(owner.cookie, body)).status).toBe(403)
  sim.setAuthorization(namespace, v.profileKey, 'active', null)
  expect(priced()).toBe(count)
  expect(submitInvocationsOf(sim)).toHaveLength(2)
}

async function verifyPair(
  runtime: Awaited<ReturnType<typeof setupVideoRuntime>>,
  sourceDraft: { invocationId: string; platformVersionId: string },
  film: { generation?: unknown; output: unknown },
) {
  expect(film.generation).toMatchObject({ sourceDraft, resolution: '1080p' })
  const { artifacts } = film.output as { artifacts: [{ platformVersionId: string }] }
  const ids = [sourceDraft.platformVersionId, artifacts[0].platformVersionId]
  expect(new Set(ids).size).toBe(2)
  for (const id of ids)
    expect(await readArchivedVersionLink(runtime, id)).toMatchObject({ platformVersionId: id })
}
