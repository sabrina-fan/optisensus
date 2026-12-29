import { expect, test, type Locator, type Page } from '@playwright/test'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import type { SyntheticGroup } from '../../api/test/support/projects-http-flow.mts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { observeActor } from './support/ic-dir-actor.mts'
import { MODEL, MODEL_SOURCE, publishModel, releaseModel, screenshots } from './support/ic-glb-shared.ts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

async function openSharedDirector(page: Page, origin: string, owner: SyntheticGroup) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await login(page, origin, owner.account.cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + owner.workspaceId)
  await page.getByRole('button', { name: '新建空白画布', exact: true }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  const canvasId = await page.getByTestId('canvas-detail').getAttribute('data-canvas-id')
  if (!canvasId) throw new Error('新建画布缺少编号')
  const actor = observeActor(page)
  await page.getByTestId('canvas-director-new').click()
  const stage = page.getByTestId('director-stage')
  await expect(stage).toHaveAttribute('data-ready', 'true')
  await actor()
  await expect(stage).toHaveAttribute('data-objects', '1')
  await expect(page.getByTestId('director-asset-asset_mannequin')).toHaveAttribute('data-status', 'ready')
  return { canvasId, stage }
}

async function verifySharedRow(page: Page) {
  await page.getByTestId('director-open-library').click()
  const shared = page.getByTestId('director-shared-model')
  await expect(shared).toBeVisible()
  for (const text of [MODEL.title, MODEL.author, MODEL.license, '750464 字节', MODEL.sha256, MODEL.usage])
    await expect(shared).toContainText(text)
  await expect(shared.getByRole('link', { name: '受控原件' })).toHaveAttribute(
    'href',
    /\/bundles\/bnd_[a-f0-9-]+\/media\/model$/u,
  )
  return shared
}

async function addSharedModel(page: Page, shared: Locator, stage: Locator) {
  const add = shared.getByRole('button', { name: '添加到工程', exact: true })
  await add.focus()
  await expect(add).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(stage).toHaveAttribute('data-objects', '2')
  await expect(page.getByTestId('director-library-status')).toContainText('已添加到工程')
  await expect(page.getByTestId('director-save-status')).toContainText('已保存')
}

async function verifySavedDirector(h: Harness, owner: SyntheticGroup, canvasId: string) {
  const saved = await fetch(
    h.base + '/v1/workbench/workspaces/' + owner.workspaceId + '/workbenches/ic/canvases/' + canvasId,
    { headers: { Cookie: owner.account.cookie } },
  )
  expect(saved.status).toBe(200)
  const canvas = parseCanvas(asRecord(await saved.json())?.canvas)
  const director = canvas?.document.nodes.find((node) => node.id === 'director-1')
  const project = asRecord(asRecord(director?.metadata)?.directorProject)
  expect(project?.objects).toHaveLength(2)
}

type ReopenInput = {
  page: Page
  origin: string
  owner: SyntheticGroup
  canvasId: string
  stage: Locator
}

async function reopenDirector(input: ReopenInput) {
  const { page, origin, owner, canvasId, stage } = input
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + owner.workspaceId + '&canvasId=' + canvasId)
  const node = page.getByTestId('canvas-director-director-1')
  await expect(node).toBeVisible()
  const actor = observeActor(page)
  await node.click()
  await expect(stage).toHaveAttribute('data-ready', 'true')
  await expect(stage).toHaveAttribute('data-objects', '2')
  await expect(page.getByTestId('director-asset-asset_mannequin')).toHaveAttribute('data-status', 'ready')
  await actor()
  await page.getByTestId('director-open-library').click()
  await expect(page.getByTestId('director-shared-model')).toBeVisible()
  await expect(page.getByTestId('director-shared-model')).toContainText(MODEL.sha256)
}

test('IC-GLB 导演台从共享素材选用人偶，自动保存并刷新重开', async ({ page }) => {
  test.setTimeout(180_000)
  const { files, release } = releaseModel()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        await publishModel(h, release)
        const owner = (await h.scenario('director-shared', 'ic')).group
        const { canvasId, stage } = await openSharedDirector(page, origin, owner)
        const shared = await verifySharedRow(page)
        await addSharedModel(page, shared, stage)
        await screenshots(page, shared, 'director-shared-model', true)
        await page.getByTestId('director-close').click()
        await expect(stage).toHaveCount(0)
        await verifySavedDirector(h, owner, canvasId)
        await reopenDirector({ page, origin, owner, canvasId, stage })
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
      { OPTISENSUS_DIRECTOR_UE_GLB: '' },
    )
  } finally {
    files.close()
  }
})

test('IC-GLB 未发布共享模型时保留受控环境变量回退', async ({ page }) => {
  test.setTimeout(120_000)
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const owner = (await h.scenario('director-fallback', 'ic')).group
        await login(page, origin, owner.account.cookie)
        await page.goto(origin + '/ic-001/canvas?workspaceId=' + owner.workspaceId)
        await page.getByRole('button', { name: '新建空白画布', exact: true }).click()
        const actor = observeActor(page)
        await page.getByTestId('canvas-director-new').click()
        await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
        await actor()
        await page.getByTestId('director-open-library').click()
        await expect(page.getByTestId('director-shared-model')).toHaveCount(0)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
      { OPTISENSUS_DIRECTOR_UE_GLB: MODEL_SOURCE },
    )
  } finally {
    files.close()
  }
})
