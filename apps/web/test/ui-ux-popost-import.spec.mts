import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { bundleFixture, bundleItem, pixel } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import { IC014_VIEWER_EMAIL, setupPopostRuntime } from './support/ic-014-popost-runtime.mts'
import { openPopostPage } from './support/ic-014-popost-ui.mts'

const samples = [
  { title: '海上来信', heading: '晨光', kind: 'ic-popost' },
  { title: '山中小路', heading: '松林', kind: 'ic-popost' },
  { title: '图文手记', heading: '潮声', kind: 'ic-pages' },
]
function releaseSamples(files: ReturnType<typeof bundleFixture>) {
  const video = readFileSync(new URL('../public/ic-013/fixtures/cuts.mp4', import.meta.url))
  const items = samples.map(({ title, heading, kind }, index) => {
    const pages = kind === 'ic-pages'
    const media = pages
      ? [files.asset(pixel, 'first'), files.asset(pixel, 'last')]
      : [files.asset(video, 'clip', 'shared', 'video/mp4')]
    const scenes = [heading, '结束'].map((text) => ({
      heading: text,
      body: '海浪与风',
      narration: '',
      seconds: 3,
    }))
    return {
      ...bundleItem('sample-' + index, media),
      kind,
      title,
      payload: { documents: { 'canvas.json': { ratio: pages ? '4:5' : '9:16', scenes } } },
    }
  })
  return files.release([...items, { ...bundleItem('other'), kind: 'ic-remake', title: '其他工具' }])
}
async function openProject(page: Page, h: Harness, origin: string, release: string) {
  const admin = await harnessAdminSession({
    base: h.base,
    space: h.space,
    request: h.context().client.request,
  })
  const { group, project } = await h.scenario('popost-import')
  await login(page, origin, admin.cookie)
  await page.goto(origin + '/admin/bundles')
  await page.getByLabel('批次摘要', { exact: true }).fill(release)
  for (const name of ['预检', '发布', '确认发布'])
    await page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('status')).toContainText('已发布')
  await login(page, origin, group.account.cookie)
  await page.goto(
    origin + '/workbench/ic/projects/' + project.id + '/popost?workspaceId=' + group.workspaceId,
  )
  await expect(page.getByTestId('popost-editor-panel')).toBeVisible()
}
async function seeOriginal(page: Page, sample: (typeof samples)[number]) {
  const dialog = page.getByRole('dialog', { name: '导入工程' })
  const trigger = page.getByRole('button', { name: '导入工程', exact: true })
  await expect(trigger).toBeVisible()
  await trigger.click()
  await expect(dialog.getByText('其他工具')).toHaveCount(0)
  await dialog.getByRole('button', { name: sample.title, exact: true }).click()
  await expect(dialog).toContainText(sample.heading)
  if (sample.kind === 'ic-pages') {
    const images = dialog.getByRole('img')
    await expect(images).toHaveCount(2)
    for (const image of await images.all())
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  } else {
    const film = dialog.locator('video').first()
    await film.evaluate(async (el: HTMLVideoElement) => {
      await el.play()
      el.pause()
    })
    await expect.poll(() => film.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBeGreaterThan(0)
  }
  await page.screenshot({ path: test.info().outputPath(sample.title + '.png') })
  return dialog.getByRole('button', { name: '导入为新草稿' })
}
async function editAndReopen(page: Page, sample: (typeof samples)[number], writes: string[]) {
  await page.getByTestId('popost-scene-1-heading').focus()
  const before = writes.length
  const load = await seeOriginal(page, sample)
  await load.click()
  const heading = page.getByTestId('popost-scene-0-heading')
  await expect(heading).toHaveValue(sample.heading)
  await expect(page.getByTestId('popost-format-select')).toHaveValue(
    sample.kind === 'ic-pages' ? 'graphic' : 'video',
  )
  await expect(page.getByTestId('popost-name-input')).toHaveValue(sample.title)
  await expect(page.getByRole('region', { name: '分镜草稿预览' })).toContainText(sample.heading)
  await expect(page.getByTestId('popost-save-button')).toBeDisabled()
  await heading.fill(sample.title + ' 副本')
  expect(writes).toHaveLength(before)
  await page.getByTestId('popost-create-button').click()
  await expect(page.getByTestId('popost-save-button')).toBeEnabled()
  await heading.fill(sample.title + ' 二稿')
  await page.getByTestId('popost-save-button').click()
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  await page.reload()
  await page.getByTestId('popost-project-item').filter({ hasText: sample.title }).first().click()
  await expect(heading).toHaveValue(sample.title + ' 二稿')
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  expect(writes).toHaveLength(before + 2)
}
test('Popost 逐项查看视频和多页图文、导入、编辑并重开，不覆盖草稿或派发渲染', async ({ page }) => {
  const files = bundleFixture()
  try {
    const release = releaseSamples(files)
    await withAssistant(
      page,
      async (h, origin) => {
        await openProject(page, h, origin, release)
        const writes: string[] = []
        page.on('request', (req) => {
          if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method()))
            writes.push(new URL(req.url()).pathname)
        })
        const name = page.getByTestId('popost-name-input')
        const initial = await name.inputValue()
        await name.fill('保留草稿')
        await expect(await seeOriginal(page, samples[0]!)).toBeDisabled()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('button', { name: '导入工程' })).toBeFocused()
        await expect(name).toHaveValue('保留草稿')
        await name.fill(initial)
        await page.route('**/bundles/bnd_*', (route) => route.fulfill({ status: 409, json: {} }), {
          times: 1,
        })
        await page.getByRole('button', { name: '导入工程' }).click()
        const dialog = page.getByRole('dialog', { name: '导入工程' })
        await dialog.getByRole('button', { name: samples[0]!.title, exact: true }).click()
        await expect(dialog.getByRole('alert')).toContainText('已更新')
        await expect(dialog.getByRole('button', { name: '导入为新草稿' })).toHaveCount(0)
        await page.keyboard.press('Escape')
        await expect(name).toHaveValue(initial)
        expect(writes).toEqual([])
        for (const sample of samples) await editAndReopen(page, sample, writes)
        expect(writes.filter((p) => /render|model|preview/u.test(p))).toEqual([])
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

test('只读成员没有工程导入入口，也不自动读取共享资料', async () => {
  const runtime = await setupPopostRuntime()
  try {
    await runPopostLoggedInFlow({
      runtime,
      email: IC014_VIEWER_EMAIL,
      run: async ({ page }) => {
        const reads: string[] = []
        page.on('request', (req) => {
          if (req.url().includes('/bundles')) reads.push(req.url())
        })
        await openPopostPage(page, runtime, false)
        await expect(page.getByTestId('popost-editor-panel')).toBeVisible()
        await expect(page.getByRole('button', { name: '导入工程' })).toHaveCount(0)
        expect(reads).toEqual([])
      },
    })
  } finally {
    await runtime.close()
  }
})
