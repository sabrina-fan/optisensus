import { expect, test, type Page } from '@playwright/test'
import {
  configureNarrationSpeechBudget,
  seedSpeechAnalysisProfile,
} from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { expectNotice, loginNarration, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.cache/pace35',
    label: 'JM-005',
    batch: 'jm005parity',
    email: 'web-jm-005-owner@example.test',
    viewerEmail: 'web-jm-005-viewer@example.test',
  })
  seedSpeechAnalysisProfile(services.simulator, services.namespace, 'analysis-default')
  await configureNarrationSpeechBudget(services, 'speech.analyze')
})

test.afterAll(async () => {
  await services?.close()
})

async function openNarration(page: Page, services: NarrationWebServices, canWrite: boolean): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, canWrite)
}

test('套用并测量保留当前语速，手改未保存时拦截重排与应用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  await openNarration(page, services, true)
  const field = (id: string) => page.getByTestId('narration-' + id)
  await field('task-new').click()
  await field('task-name').fill('音色参考与分段核对')
  await field('task-script').fill('沿着石板路往前走。穿过小桥就能看见茶园。')
  await field('task-scene').fill('春日茶园')
  await field('duration-source').selectOption('text')
  await clickAndAwait(page, field('task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  const text = field('segment-text-0')
  const original = await text.inputValue()
  await text.fill('手改台词待保存。')
  await field('plan').click()
  await expectNotice(page, 'error', '请先保存文案和分段修改')
  await expect(text).toHaveValue('手改台词待保存。')
  await text.fill(original)
  await field('library-select').selectOption(services.authorizedLibraryId)
  await clickAndAwait(page, field('apply-and-measure'), 'POST', '/pace-measurements', 200)
  await expect(field('pace-badge')).toHaveText('已测量，未应用')
  await expect(field('task-speed')).toHaveValue('6.3')
  await expect(field('pace-profile')).toContainText('参考语速 4.55 字/秒')
  await field('pace-profile').scrollIntoViewIfNeeded()
  await field('timing-panel').screenshot({ path: '../../.cache/pace35/measured.png' })
  await text.fill('第二次手改。')
  await field('calibrate-pace').click()
  await expectNotice(page, 'error', '请先保存文案和分段修改')
  await expect(text).toHaveValue('第二次手改。')
  await text.fill(original)
  await clickAndAwait(page, field('calibrate-pace'), 'POST', '/calibrate', 200)
  await expect(field('task-speed')).toHaveValue('4.55')
  await expect(field('pace-badge')).toHaveText('已校准')
  await field('timing-panel').screenshot({ path: '../../.cache/pace35/applied.png' })
  expect(blocked).toEqual([])
})
