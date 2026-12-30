import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
import { setupVideoRuntime, submitInvocationsOf, IC008_ASSETS } from './support/ic-008-video-runtime.mts'
import { createVideoScene, seedControls, openVideo, videoCanvas } from './support/ic-video-draft.mts'
test.use({ actionTimeout: 10000, viewport: { width: 1440, height: 1000 } })
const { grid } = IC008_ASSETS
test('IC-VIDEO-ELEMENTS 元素角色与授权素材版本独立于普通参考', async ({ page }) => {
  const runtime = await setupVideoRuntime({ TC_PLATFORM_MP005_VERSION: '0.9.0' })
  try {
    const sim = runtime.services.modelSimulator
    seedControls(runtime, {
      elements: {
        maxCount: 2,
        maxReferencesPerElement: 2,
        mediaKinds: ['image'],
        roles: ['product', 'scene'],
        modes: ['text2video'],
      },
    })
    const scene = await createVideoScene(runtime)
    await openVideo(page, runtime, 'elements', scene.id)
    await expect(page.locator('output')).toContainText('画布版本')
    await page.getByLabel('名称').fill('旅行箱')
    await page.getByLabel('角色').selectOption('product')
    await page.getByLabel('项目素材').selectOption(grid.versionId)
    await page.getByText('保存绑定').click()
    await expect(page.locator('output')).toContainText('画布版本 3')
    await page.reload()
    await expect(page.getByLabel('项目素材')).toHaveValue(grid.versionId)
    await page.locator('main').screenshot({ path: resolve(root, '.cache/config/elements-html.png') })
    await page.getByText('按元素生成').click()
    await page.getByRole('button', { name: '确认生成', exact: true }).click()
    await expect(page.locator('output')).toHaveText('succeeded')
    expect(submitInvocationsOf(sim)).toHaveLength(1)
    const first = sim.requests.findLast((r) => r.path.endsWith('/invocations'))?.body
    expect(first).toMatchObject({
      contractVersion: '0.9.0',
      input: {
        generation: {
          references: [],
          elements: [
            {
              name: '旅行箱',
              role: 'product',
              references: [
                {
                  sample: {
                    assetVersionId: grid.versionId,
                    digest: grid.digest,
                    mediaType: grid.contentType,
                  },
                },
              ],
            },
          ],
        },
      },
    })
    expect(JSON.stringify(first)).not.toContain(grid.assetId)
    await rejectElements(runtime)
    await editElements(page, runtime, scene)
  } finally {
    await runtime.close()
  }
})

type Runtime = Awaited<ReturnType<typeof setupVideoRuntime>>
async function rejectElements(runtime: Runtime) {
  const {
    services: { apiBase, modelSimulator: sim },
    owner,
    viewer,
    workspaceId,
    projectId,
  } = runtime
  const url = `${apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/models/generate/video/quote`
  const bind = ({ assetId, versionId }: typeof grid | typeof IC008_ASSETS.voice) => ({ assetId, versionId })
  const element = { name: '旅行箱', role: 'product', references: [bind(grid)] }
  const post = (elements: unknown[], cookie = owner.cookie) =>
    fetch(url, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'video',
        purpose: 'media.generate',
        profileKey: 'video-test',
        expectedModel: { modelId: 'vendor-l-video-ic-v1', configVersion: 1 },
        parameters: { prompt: '合成' },
        resolution: '1080p',
        idempotencyKey: 'bad-element',
        elements,
      }),
    })
  const count = () => sim.requests.filter((r) => r.path.endsWith('/cost/quote')).length
  const before = count()
  expect((await post([element], viewer.cookie)).status).toBe(403)
  expect((await post([element, element, element])).status).toBe(422)
  expect((await post([{ ...element, role: 'forbidden' }])).status).toBe(422)
  const dangling = await post([{ ...element, references: [{ ...bind(grid), versionId: 'revoked' }] }])
  expect(dangling.status).toBe(403)
  expect(await dangling.text()).toContain('第 1 个元素')
  const unsupported = await post([{ ...element, references: [bind(IC008_ASSETS.voice)] }])
  expect(unsupported.status).toBe(422)
  expect(await unsupported.text()).toContain('第 1 个元素')
  sim.setAuthorization(runtime.namespace, 'video-test', 'revoked', null)
  expect((await post([element])).status).toBe(403)
  sim.setAuthorization(runtime.namespace, 'video-test', 'active', null)
  expect(count()).toBe(before)
  expect(submitInvocationsOf(sim)).toHaveLength(1)
}

async function editElements(
  page: import('@playwright/test').Page,
  runtime: Runtime,
  scene: Awaited<ReturnType<typeof createVideoScene>>,
) {
  const open = await videoCanvas(page, runtime, Promise.resolve(scene))
  const panel = await open()
  const editor = panel.locator('details').filter({ hasText: '视频元素' })
  const { tail } = IC008_ASSETS
  const sim = runtime.services.modelSimulator
  const saved = page.getByTestId('canvas-version')
  await editor.locator('summary').click()
  await expect(editor.getByLabel('素材 1')).toHaveValue(grid.versionId)
  await editor.getByLabel('角色').selectOption('scene')
  await editor.getByLabel('元素名称').fill('码头')
  await editor.getByLabel('素材 1').selectOption(tail.versionId)
  await editor.getByText('添加元素').click()
  await expect(editor).toContainText('第 2 个元素')
  await expect(editor.getByText('保存元素')).toBeDisabled()
  await editor.getByText('解绑元素').last().click()
  await editor.getByText('保存元素').click()
  await expect(saved).toHaveText('v4')
  await page.reload()
  await open()
  await editor.locator('summary').click()
  await expect(editor.getByLabel('素材 1')).toHaveValue(tail.versionId)
  await expect(editor.getByLabel('角色')).toHaveValue('scene')
  await editor.screenshot({ path: resolve(root, '.cache/config/elements-react.png') })
  await panel.getByRole('button', { name: '提交生成' }).click()
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(saved).toHaveText('v5')
  const task = panel.getByRole('group', { name: '当前节点生成任务' })
  await expect(task).toContainText('succeeded')
  await task.getByRole('button', { name: '查询原单', exact: true }).click()
  await expect(task.getByRole('button', { name: '查询原单', exact: true })).toBeEnabled()
  await expect(saved).toHaveText('v5')
  await expect(task).toContainText('succeeded')
  await task.screenshot({ path: resolve(root, '.cache/config/elements-written.png') })
  verifyScene(sim)
  await editor.getByText('解绑元素').click()
  await editor.getByText('保存元素').click()
  await expect(saved).toHaveText('v6')
  await page.reload()
  await open()
  await expect(editor.locator('summary')).toContainText('0 / 2')
  verifyHistorical(runtime)
}
function verifyHistorical(runtime: Runtime) {
  const sim = runtime.services.modelSimulator
  const first = submitInvocationsOf(sim)[0]
  if (!first) throw Error('缺首笔任务')
  expect(sim.invocation(runtime.namespace, first.invocationId)?.generation).toMatchObject({
    elements: [
      { name: '旅行箱', role: 'product', references: [{ sample: { assetVersionId: grid.versionId } }] },
    ],
  })
}

function verifyScene(sim: Runtime['services']['modelSimulator']) {
  const { tail } = IC008_ASSETS
  expect(submitInvocationsOf(sim)).toHaveLength(2)
  const calls = sim.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
  expect(calls[1]?.body).toMatchObject({
    input: {
      generation: {
        references: [],
        elements: [
          {
            name: '码头',
            role: 'scene',
            references: [{ sample: { assetVersionId: tail.versionId, digest: tail.digest } }],
          },
        ],
      },
    },
  })
  expect(JSON.stringify(calls[1]?.body)).not.toContain(tail.assetId)
}
