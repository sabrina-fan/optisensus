import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import {
  assertComposedClip,
  sha256Of,
  syntheticClip,
} from '../../api/test/support/jm-014-composition-media.mts'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { configureSegmentReviewBudgets, createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  seedTourProgressProfile,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import {
  LINE,
  setSegmentReviewScenario,
  uploadClipThroughUi,
} from './support/jm-013-segment-review-web-flow.mts'
import {
  clickCompose,
  downloadCompositionThroughUi,
  previewCompositionThroughUi,
  reviewSegmentThroughUi,
} from './support/jm-014-composition-web-flow.mts'
import type { Composition } from './support/jm-014-composition-web-asserts.mts'
import { videoBill } from './support/jm-cny-gateway.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const output = (name: string) => test.info().outputPath(name)
const shot = (page: Page, name: string) =>
  page.screenshot({ path: output(name + '.png'), animations: 'disabled' })
type Kind = '口播' | '带看'
async function enter(page: Page, s: NarrationWebServices, kind: Kind) {
  await loginNarration(page, s)
  const card = page.locator('[data-testid="workbench-link"][data-workbench="jm"]')
  await expect(card.getByTestId('workbench-permission')).toHaveAttribute('data-can-write', 'true')
  await shot(page, '01-home')
  await card.getByRole('link', { name: /即梦工作台/u }).click()
  await expect(page).toHaveURL(s.webBase + '/workbench/jm?workspaceId=' + s.workspaceId)
  await shot(page, '02-jm')
  await page.getByRole('button', { name: '新建' + kind, exact: true }).click()
  await expect(page.getByRole('radio', { name: kind === '带看' ? '场景带看' : '连续口播' })).toBeChecked()
  await page.getByTestId('narration-task-script').fill(LINE)
  await shot(page, '02-selected')
  await page.getByTestId('jm-start-project').click()
  await waitNarrationPage(page, s, true)
  await expect(page.getByRole('radio', { name: kind === '带看' ? '场景带看' : '连续口播' })).toBeChecked()
  await expect(page.getByTestId('narration-task-script')).toHaveValue(LINE)
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('6.3')
  await expect(page.getByTestId('narration-task-credit-budget')).toHaveValue('600')
  await expect(page.getByTestId('narration-task-budget')).toHaveValue('100')
  if (kind === '带看') {
    await expect(page.getByTestId('tour-theme')).toHaveValue('factory')
    await expect(page.getByTestId('tour-style')).toHaveValue('natural')
    await page.getByTestId('tour-style').selectOption('urban')
  }
}
async function create(page: Page, kind: Kind, library: string) {
  const field = (name: string) => page.getByTestId('narration-' + name)
  await field('task-name').fill(kind + '样片')
  if (kind === '口播') await field('task-scene').fill('公园门口')
  await field('model-select').selectOption(kind === '口播' ? WEB_GEN_PROFILE : 'tour-progress-async')
  await page.getByTestId('model-param-prompt').fill('自然光下跟随讲解')
  await page.getByTestId('model-param-durationSec').fill('5')
  await clickAndAwait(page, field('task-save'), 'POST', '/jm/tasks', 201)
  await expect(field('task-version')).toHaveText('v1')
  const item = field('task-item').filter({ hasText: kind + '样片' })
  await expect(item).toHaveCount(1)
  const id = await item.getAttribute('data-task-id')
  if (!id) throw new Error('未取得任务编号')
  await field('library-select').selectOption(library)
  await clickAndAwait(page, field('apply-library'), 'POST', '/apply-library', 200)
  await expect(field('task-version')).toHaveText('v2')
  await field('task-name').fill(kind + '样片修订')
  await clickAndAwait(page, field('task-save'), 'PUT', '/jm/tasks/' + id, 200)
  await expect(field('task-version')).toHaveText('v3')
  await page.reload()
  await item.click()
  await expect(field('task-name')).toHaveValue(kind + '样片修订')
  await expect(field('task-script')).toHaveValue(LINE)
  await expect(field('task-version')).toHaveText('v3')
  if (kind === '带看') await expect(page.getByTestId('tour-style')).toHaveValue('urban')
  await shot(page, '03-reopen')
  await clickAndAwait(page, field('plan'), 'POST', '/plan', 200)
  await expect(field('task-version')).toHaveText('v4')
  return id
}
async function narrow(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  const play = page.getByRole('button', { name: '播放分镜台词' })
  const first = page.getByRole('button', { name: /^预览第 1 段/u })
  await play.click({ timeout: 6000 })
  await page.getByRole('button', { name: '暂停分镜台词' }).click({ timeout: 3000 })
  await first.click({ timeout: 6000 })
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('jm-preview-line')).toHaveText(LINE)
  await first.click({ button: 'right' })
  console.log('页面右键菜单数', await page.getByRole('menu').count())
  await page.keyboard.press('Escape')
  await play.scrollIntoViewIfNeeded()
  await shot(page, '04-390')
  await page.getByRole('button', { name: '分段生成', exact: true }).press('Enter')
  await expect(page.getByRole('dialog', { name: '中断恢复与分段生成' })).toBeVisible()
  await shot(page, '05-generation')
  await page.keyboard.press('Escape')
}
async function generate(page: Page, id: string, kind: Kind) {
  const button = page.getByTestId('narration-generation-submit-1')
  await expect(button).toBeEnabled({ timeout: 10000 })
  const res = await clickAndAwait(page, button, 'POST', '/tasks/' + id + '/generation/submit', 200)
  const data = (await res.json()) as { attempt: { resolution: string; invocationId: string } }
  expect(data.attempt.resolution).toBe(kind === '口播' ? '720p' : '480p')
  expect(data.attempt.invocationId).toBeTruthy()
  const state = page.getByTestId('narration-generation-state-1')
  await expect(state).toHaveAttribute('data-status', 'succeeded', { timeout: 30000 })
  await state.scrollIntoViewIfNeeded()
  await shot(page, '06-receipt')
}
async function compose(page: Page, s: NarrationWebServices, id: string, kind: Kind) {
  // 本机生成模拟器只返回音频。用换片入口上传可解码的合成视频，再复核和下载。
  const color = kind === '口播' ? 'red' : 'blue'
  await page.setViewportSize({ width: 1180, height: 860 })
  await uploadClipThroughUi(
    page,
    0,
    { name: kind + '合成素材.mp4', mimeType: 'video/mp4', buffer: syntheticClip({ color, seconds: 4 }) },
    201,
  )
  setSegmentReviewScenario(s, LINE)
  await reviewSegmentThroughUi(page, id, 0)
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'passed')
  await page.getByTestId('segment-state-0').scrollIntoViewIfNeeded()
  await shot(page, '07-review')
  await expect(page.getByTestId('final-compose-button')).toBeDisabled()
  await page.getByTestId('final-preserve-confirm').check()
  const res = await clickCompose(page, id)
  expect(res.status()).toBe(201)
  const { composition } = (await res.json()) as { composition: Composition }
  await previewCompositionThroughUi(page, id, composition.compositionId)
  const player = page.getByTestId('final-preview-player')
  await expect(player).toBeVisible()
  await player.scrollIntoViewIfNeeded()
  await shot(page, '08-final')
  const download = await downloadCompositionThroughUi(page, composition.compositionId)
  expect(sha256Of(download.bytes)).toBe(composition.output.sha256)
  const probe = assertComposedClip(download.bytes, { durationSeconds: 4, colors: [{ atSeconds: 2, color }] })
  await writeFile(output('download.mp4'), download.bytes)
  await writeFile(output('probe.json'), JSON.stringify({ id, probe, digest: composition.output.sha256 }))
}
for (const kind of ['口播', '带看'] as const)
  test('P0-JM 首页进入' + kind + '，编辑重开、生成回执、换片复核与成片下载', async ({ page }) => {
    const s = await startNarrationWebServices({
      bill: videoBill(),
      media: true,
      screenshotDir: output('screens'),
    })
    const blocked: string[] = []
    const actions: string[] = []
    try {
      await blockExternal(page, s.webBase, blocked, [s.assetsBase])
      await configureSegmentReviewBudgets(s)
      seedGenerationWebProfiles(s)
      seedTourProgressProfile(s)
      await seedGenerationWebUsage(s)
      const library =
        kind === '口播'
          ? s.authorizedLibraryId
          : await createLibrary(s.apiBase, s.ownerCookie, s.workspaceId, {
              name: '带看素材',
              validUntil: null,
              tourPortrait: singlePortrait(),
            })
      page.on('request', (r) => {
        const path = new URL(r.url()).pathname
        if (r.method() === 'POST' && /\/(jm\/tasks|generation\/submit|final-compositions)$/u.test(path))
          actions.push(path)
      })
      await enter(page, s, kind)
      const id = await create(page, kind, library)
      await narrow(page)
      await generate(page, id, kind)
      await compose(page, s, id, kind)
      expect(actions.map((a) => a.split('/').pop())).toEqual(['tasks', 'submit', 'final-compositions'])
      expect(blocked).toEqual([])
    } finally {
      await writeFile(output('traffic.json'), JSON.stringify({ actions, blocked }))
      await s.close()
    }
  })
