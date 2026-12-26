import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { assertArchivedAssets } from './support/ic-007-image-assertions.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { createWorkspace, createProject, grantEntitlement } from './support/permissions-web-api.mts'
import { root } from './support/identity-fixtures.mts'
import {
  expectTaskStatus,
  expectSucceededTask,
  parseBody,
  dropFirstGenerateResponse,
  blockLocal,
  fillImageForm,
  loginImageUser,
  openImageWorkbench,
  submitImageForm,
  toggleReference,
  recordGenerationTraffic,
} from './support/ic-007-image-flow.mts'
import {
  setupImageCreationRuntime,
  IC007_REFS,
  IC007_EMAIL,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

test('IC-007 参考图保留版本，预览与最终模型请求一致，撤权阻断新单', { timeout: 180000 }, async (t) => {
  const runtime = await setupImageCreationRuntime()
  t.after(() => runtime.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1024 } })
  const blocked = await blockLocal(page, runtime)
  seedPanorama(runtime)
  const save = promptSaver(runtime)
  await save('  水墨🌙  ')
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  await verifyInitialImage(page, runtime)
  await mask(page, runtime)
  await panorama(page, runtime)
  await recover(page, runtime, save)
  await denyPrompt(page, runtime, traffic)
  await switchWorkspace(page, runtime)
  assert.equal(traffic.submits.length, 6)
  expect(parseBody(traffic.submits[5]!.body)).toMatchObject({
    parameters: { prompt: '独立输入' },
    kind: 'image',
    count: 1,
    aspectRatio: '16:9',
  })
  assert.deepEqual(blocked, [])
})

function promptSaver(runtime: ImageCreationRuntime) {
  const { services, workspaceId, owner } = runtime
  const path = '/workbench/workspaces/' + workspaceId + '/workbenches/ic/models/system-prompts'
  return async (image: string) => {
    const res = await fetch(services.apiBase + '/v1' + path, {
      method: 'PUT',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, text: '', video: '', workflow: '', workflowAgent: '' }),
    })
    assert.equal(res.status, 200)
  }
}

async function verifyInitialImage(page: Page, runtime: ImageCreationRuntime) {
  await fillImageForm(page, { prompt: '山水', profileKey: 'ic-image' })
  await toggleReference(page, IC007_REFS.a.assetId)
  const expected = '水墨🌙\n\n山水'
  await expect(page.getByTestId('image-creation-workbench')).toContainText(expected)
  await submitImageForm(page)
  const artifacts = await expectSucceededTask(page, {
    prompt: expected,
    profileKey: 'ic-image',
    aspectRatio: '16:9',
    count: 1,
    referenceAssetIds: [IC007_REFS.a.assetId],
  })
  await assertArchivedAssets(runtime, artifacts)
  await expect(page.getByTestId('image-prompt-input')).toHaveValue('山水')
  const sim = runtime.services.modelSimulator
  await expect.poll(() => sim.operations.length).toBe(1)
  assert.equal(sim.operations[0]?.configVersion, 1)
  const outgoing = sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')
  expect(outgoing?.body).toMatchObject({
    parameters: { prompt: expected },
    input: {
      generation: {
        kind: 'image',
        count: 1,
        aspectRatio: '16:9',
        references: [
          {
            role: 'reference',
            sample: {
              assetVersionId: IC007_REFS.a.versionId,
              digest: IC007_REFS.a.digest,
              mediaType: 'image/png',
            },
          },
        ],
      },
    },
  })
  await page.screenshot({ path: resolve(root, '.cache/qa71/image.png'), fullPage: true })
}

async function denyPrompt(
  page: Page,
  runtime: ImageCreationRuntime,
  traffic: ReturnType<typeof recordGenerationTraffic>,
) {
  const path = '/workbench/workspaces/' + runtime.workspaceId + '/workbenches/ic/models/system-prompts'
  await page.route(runtime.services.webBase + '/api' + path, (r) =>
    r.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: '无权读取' } }),
  )
  await submitImageForm(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('系统提示词')
  assert.equal(traffic.submits.length, 5)
}

async function mask(page: Page, { services }: ImageCreationRuntime) {
  const sim = services.modelSimulator
  const url = services.webBase + '/synthetic.png'
  await page.route(services.webBase + '/**/read-grants', (r) =>
    r.fulfill({
      json: {
        status: 'ok',
        grant: {
          versionId: new URL(r.request().url()).pathname.split('/').at(-2),
          method: 'GET',
          purpose: 'transfer',
          url,
        },
      },
    }),
  )
  await page.route(url, (r) =>
    r.fulfill({
      path: resolve(root, 'apps/web/public/ic-003/fixtures/mask-sample.png'),
      contentType: 'image/png',
    }),
  )
  await page.getByRole('button', { name: '局部重绘' }).click()
  const editor = page.getByTestId('mask-editor')
  await editor.getByLabel('修改要求').fill('换色')
  await editor.locator('canvas').click()
  const marked = await editor.locator('p').filter({ hasText: '蓝色高亮' }).textContent()
  assert.ok(marked && marked.startsWith('水墨🌙\n\n参考图') && marked.endsWith('换色'))
  await editor.screenshot({ path: resolve(root, '.cache/qa71/mask.png') })
  await editor.getByRole('button', { name: '确认重绘' }).click()
  await expect(page.getByTestId('image-task-prompt')).toHaveText(marked)
  await expectTaskStatus(page, 'succeeded')
  const edited = sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')
  expect(edited?.body).toMatchObject({
    parameters: { prompt: marked },
    input: {
      generation: {
        references: [
          {
            role: 'reference',
            sample: {
              assetVersionId: expect.any(String),
              digest: expect.any(String),
              mediaType: 'image/png',
            },
          },
        ],
      },
    },
  })
  assert.ok(!JSON.stringify(edited?.body).includes(IC007_REFS.a.versionId))
}
async function panorama(page: Page, { services }: ImageCreationRuntime) {
  const sim = services.modelSimulator
  const option = page.locator('[data-testid="image-asset-option"][data-asset-id="ast_ic_ref_a"]')
  await option.click()
  await expect(option).toHaveAttribute('data-selected', 'false')
  await fillImageForm(page, { prompt: '云雾', profileKey: 'pano' })
  await page.getByLabel('720度球形全景').check()
  const pano = await page.getByTestId('image-wire-prompt').textContent()
  assert.ok(pano && pano.startsWith('水墨🌙\n\n这是文字生成720度') && pano.endsWith('云雾'))
  await page.getByTestId('image-wire-prompt').screenshot({ path: resolve(root, '.cache/qa71/panorama.png') })
  await submitImageForm(page)
  await expect(page.getByTestId('image-task-prompt')).toHaveText(pano)
  await expectTaskStatus(page, 'succeeded')
  expect(
    sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')?.body,
  ).toMatchObject({
    parameters: { prompt: pano },
    input: { generation: { kind: 'image', count: 1, aspectRatio: '2:1', references: [] } },
  })
  await page.getByLabel('720度球形全景').uncheck()
}
async function recover(
  page: Page,
  { services }: ImageCreationRuntime,
  save: (image: string) => Promise<void>,
) {
  const sim = services.modelSimulator
  const traffic = recordGenerationTraffic(page)
  await fillImageForm(page, { prompt: '新图', profileKey: 'ic-image' })
  await dropFirstGenerateResponse(page)
  await submitImageForm(page)
  await expectTaskStatus(page, 'uncertain')
  await save('新配置')
  await page.reload()
  await page.getByTestId('image-task-recover').click()
  await expectTaskStatus(page, 'succeeded')
  assert.equal(traffic.submits.length, 2)
  assert.equal(traffic.submits[0]?.body, traffic.submits[1]?.body)
  assert.equal(sim.operations.filter((o) => o.kind === 'submit').length, 4)
  await expect(page.getByTestId('image-task-prompt')).toHaveText('水墨🌙\n\n新图')
  await expect(page.getByTestId('image-wire-prompt')).toHaveText('新配置\n\n新图')
}
function seedPanorama(runtime: ImageCreationRuntime) {
  const { services } = runtime
  seedLProfile(services.modelSimulator, runtime.namespace, {
    profileKey: 'pano',
    modelId: 'vendor-l-ic-image-v1',
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: { prompt: { type: 'string', required: true, maxLength: 2048 } },
    generation: {
      kinds: ['image'],
      resolutions: [],
      aspectRatios: ['2:1'],
      maxCount: 1,
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [],
    },
  })
}

async function switchWorkspace(page: Page, { services, owner }: ImageCreationRuntime) {
  const { apiBase } = services
  const id = await createWorkspace(apiBase, IC007_EMAIL, '合成隔离空间')
  const namespace = await grantEntitlement(apiBase, owner.cookie, id, 'ic')
  seedLProfile(services.modelSimulator, namespace, {
    profileKey: 'ic-image',
    modelId: 'vendor-l-ic-image-v1',
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
    generation: {
      kinds: ['image'],
      resolutions: [],
      aspectRatios: ['1:1', '16:9'],
      maxCount: 10,
      referenceRoles: ['reference'],
      maxReferences: 8,
      workflows: [],
    },
  })
  await configureWebModelBudget(apiBase, owner, {
    workspaceId: id,
    workbench: 'ic',
    operation: 'media.generate',
    model: 'vendor-l-ic-image-v1',
  })
  const project = await createProject(apiBase, owner.cookie, id, 'ic', '另一项目')
  await page.reload()
  await page.getByTestId('image-workspace-select').selectOption(id)
  await expect(page.getByTestId('image-creation-workbench')).toHaveAttribute('data-project-id', project.id)
  await expect(page.getByTestId('image-prompt-input')).toHaveValue('')
  await fillImageForm(page, { prompt: '独立输入', profileKey: 'ic-image' })
  await expect(page.getByTestId('image-generate-button')).toBeEnabled()
  await expect(page.getByTestId('image-wire-prompt')).toHaveCount(0)
  await expect(page.getByTestId('image-task-prompt')).toHaveCount(0)
  await expect(page.getByTestId('image-creation-workbench')).not.toContainText(/水墨|新配置/u)
  await submitImageForm(page)
  await expectTaskStatus(page, 'succeeded')
}
