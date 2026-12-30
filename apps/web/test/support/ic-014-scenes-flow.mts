import { expect, type Page, type Request } from '@playwright/test'
import { join } from 'node:path'
import { IC014_EVIDENCE_DIR, type PopostRuntime } from './ic-014-popost-runtime.mts'
import {
  createPopostThroughUi,
  openPopostPage,
  savePopostVersion,
  setPopostSceneField,
  waitPopostActionDone,
  waitPopostActionFailed,
} from './ic-014-popost-ui.mts'
import { script, headings, order, seedScenes, verifyOutput } from './ic-014-scenes-output.mts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const input = (page: Page, index: number, field: string) =>
  page.getByTestId('popost-scene-' + index + '-' + field)
const proof = (page: Page) => page.getByRole('region', { name: '分镜草稿预览' })
const draftName = '海港的三个时刻'

async function checkScene(page: Page, index: number, media: ReturnType<typeof seedScenes>) {
  await expect(input(page, index, 'heading')).toHaveValue('正午')
  await expect(input(page, index, 'body')).toHaveValue('白帆靠岸')
  await expect(input(page, index, 'seconds')).toHaveValue('2')
  await expect(input(page, index, 'narration')).toHaveValue('旁白2')
  await expect(input(page, index, 'visual')).toHaveValue(media[1]!.visualVersionId)
  await expect(input(page, index, 'audio')).toHaveValue(media[1]!.audioVersionId)
  await expect(proof(page)).toContainText('正午')
  await expect(proof(page)).toContainText('0' + (index + 1) + ' / 03')
}

async function move(page: Page, media: ReturnType<typeof seedScenes>) {
  const pick = page.getByRole('group', { name: '选择分镜' })
  await pick.getByText('02 · 正午').click()
  await expect(pick.getByRole('button')).toContainText(headings)
  await button(page, '前移').click()
  await checkScene(page, 0, media)
  await expect(button(page, '前移')).toBeDisabled()
  await button(page, '后移').click()
  await button(page, '后移').click()
  await checkScene(page, 2, media)
  await expect(button(page, '后移')).toBeDisabled()
  await button(page, '前移').click()
  await button(page, '前移').click()
  await expect(pick.getByRole('button')).toContainText(order.map((i) => headings[i]!))
  await checkScene(page, 0, media)
  await expect(page.getByTestId('popost-preview-button')).toBeDisabled()
  await expect(page.getByTestId('popost-render-button')).toBeDisabled()
  await page.getByTestId('popost-editor-panel').screenshot({ path: join(IC014_EVIDENCE_DIR, 'moved.png') })
}

async function checkSplit(page: Page) {
  const text = page.getByTestId('popost-script-input')
  await text.fill(script)
  await expect(button(page, '重新拆分')).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await button(page, '重新拆分').click()
  await expect(page.getByTestId('popost-scene-item')).toHaveCount(3)
  await expect(input(page, 0, 'heading')).toHaveValue('晨雾')
  await expect(page.getByTestId('popost-save-button')).toBeDisabled()
  await text.fill('  ')
  await expect(button(page, '重新拆分')).toBeDisabled()
  for (const [value, error] of [
    ['夜景\n'.repeat(13), '12 镜'],
    ['潮'.repeat(4001), '4000'],
    ['星\u0007海', '无效字符'],
  ] as const) {
    await text.fill(value)
    await button(page, '重新拆分').click()
    await expect(page.getByRole('alert').filter({ hasText: error })).toBeVisible()
    await expect(input(page, 2, 'heading')).toHaveValue('暮色')
  }
  await text.fill(script)
}

async function configure(page: Page, media: ReturnType<typeof seedScenes>) {
  await page.getByTestId('popost-width-input').fill('180')
  await page.getByTestId('popost-height-input').fill('320')
  await page.getByTestId('popost-style-select').selectOption('signal')
  for (const [i, item] of media.entries()) {
    await setPopostSceneField(page, i, 'visual', item.visualVersionId)
    await setPopostSceneField(page, i, 'audio', item.audioVersionId)
    await setPopostSceneField(page, i, 'seconds', String(item.seconds))
    await setPopostSceneField(page, i, 'narration', item.narration)
  }
  await createPopostThroughUi(page, draftName)
}

async function preserveProject(page: Page, media: ReturnType<typeof seedScenes>) {
  await page.getByTestId('popost-script-input').fill('新一镜\n新二镜')
  page.once('dialog', (d) => d.dismiss())
  await button(page, '重新拆分').click()
  await checkScene(page, 0, media)
  await expect(page.getByTestId('popost-grant-panel')).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await button(page, '重新拆分').click()
  await expect(input(page, 0, 'heading')).toHaveValue('新一镜')
  await expect(input(page, 0, 'visual')).toHaveValue('')
  await expect(input(page, 0, 'audio')).toHaveValue('')
  await expect(page.getByTestId('popost-preview-image')).toHaveCount(0)
  await expect(page.getByTestId('popost-grant-panel')).toHaveCount(0)
  await expect(page.getByTestId('popost-manifest-panel')).toHaveAttribute('data-empty', 'true')
  await expect(page.getByTestId('popost-manifest-scene')).toHaveCount(0)
  await createPopostThroughUi(page, '新编排')
  await page.getByTestId('popost-project-item').filter({ hasText: draftName }).click()
  await waitPopostActionDone(page, '打开工程')
  await checkScene(page, 0, media)
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
}

export async function scenesFlow(page: Page, runtime: PopostRuntime) {
  await openPopostPage(page, runtime)
  const media = seedScenes(runtime)
  const calls: Request[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) calls.push(r)
  })
  await checkSplit(page)
  expect(calls).toEqual([])
  await configure(page, media)
  const stale = await page.context().newPage()
  await openPopostPage(stale, runtime)
  calls.length = 0
  await move(page, media)
  expect(calls).toEqual([])
  const patch = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/popost/projects/'))
  await savePopostVersion(page, 2)
  expect((await patch).postDataJSON()).toMatchObject({
    expectedVersion: 1,
    spec: { script, scenes: order.map((i) => ({ ...media[i], heading: headings[i] })) },
  })
  await input(stale, 0, 'heading').fill('另一页草稿')
  await stale.getByTestId('popost-save-button').click()
  await waitPopostActionFailed(stale, '保存新版本', 'POPOST_VERSION_CONFLICT')
  await expect(input(stale, 0, 'heading')).toHaveValue('另一页草稿')
  await stale.close()
  await openPopostPage(page, runtime)
  await checkScene(page, 0, media)
  await verifyOutput(page, media)
  expect(calls.filter((r) => r.method() === 'POST' && r.url().endsWith('/renders'))).toHaveLength(1)
  expect(calls.filter((r) => r.method() === 'POST' && r.url().endsWith('/previews'))).toHaveLength(1)
  await preserveProject(page, media)
  expect(runtime.services.assets.markPendingDelete(media[1]!.visualVersionId)).toBe(true)
  await page.getByTestId('popost-preview-button').click()
  await waitPopostActionFailed(page, '生成预览')
  await expect(page.getByTestId('popost-preview-image')).toHaveCount(0)
}
