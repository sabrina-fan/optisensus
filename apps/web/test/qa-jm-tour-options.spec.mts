import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { getTask, taskOf } from '../../api/test/support/jm-http-flow.mts'
import { createReadyLibrary } from '../../api/test/support/jm-http-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' })
const stops = (page: Page) => page.getByRole('radiogroup', { name: '选择行程段' }).getByRole('radio')

async function prepare(h: Harness, root: string) {
  const { group, project } = await h.scenario('jm-visit', 'jm')
  const targetUserId = group.account.userId
  const release = execFileSync(
    'python3',
    ['-B', '-m', 'tools.bundle_release.test_jm', root, targetUserId, '1'],
    { timeout: 10000, encoding: 'utf8', cwd: resolve('../..') },
  ).trim()
  const post = (action: string, body: object) =>
    flowAdminRequest(h.context(), '/v1/admin/bundles/' + action, { method: 'POST', body })
  const { body, status } = await post('preflight', { release })
  expect(status).toBe(200)
  const { digest } = body as { digest: string }
  expect((await post('publish', { release, digest, targetUserId })).status).toBe(201)
  const library = await createReadyLibrary(h.context(), group, {
    name: '海岸讲解员',
    purpose: 'tour',
    seed: 53,
  })
  return { group, project, library }
}

async function plan(page: Page, library: string) {
  const field = (name: string) => page.getByTestId('narration-' + name)
  await button(page, '行程安排').click()
  await page.getByTestId('tour-style').selectOption('warm')
  await page.getByTestId('tour-route').selectOption('auto')
  await page.getByTestId('tour-theme').selectOption('villa')
  await expect(page.getByTestId('tour-route')).toHaveValue('theme')
  await expect(page.getByTestId('tour-style')).toHaveValue('natural')
  await page.getByTestId('tour-theme').selectOption('factory')
  await page.getByText('风格说明、服装与拍摄要求', { exact: true }).click()
  await expect(page.getByTestId('tour-available-areas')).toContainText('产品检验区')
  await shot(page, 'settings')
  await page.keyboard.press('Escape')
  await field('task-name').fill('从展厅到海边')
  await field('task-script').fill(
    '上午参观这座工厂，沿着参观通道前行，先看看产品的细节。午后我们来到海边，沿着木栈道走向沙滩。'.repeat(4),
  )
  await button(page, '语速校准与均衡分段').click()
  await field('task-speed').fill('2')
  await page.keyboard.press('Escape')
  await clickAndAwait(page, field('task-save'), 'POST', '/jm/tasks', 201)
  await field('library-select').selectOption(library)
  await expect(field('library-authorization')).toContainText('授权范围')
  await clickAndAwait(page, field('apply-library'), 'POST', '/apply-library', 200)
  await expect(field('task-media')).toContainText(/人物参考.mp4.*海岸讲解员.*音色参考.mp3.*海岸讲解员/u)
  await shot(page, 'cast')
  await button(page, '语速校准与均衡分段').click()
  await clickAndAwait(page, field('plan'), 'POST', '/plan', 200)
  await page.keyboard.press('Escape')
  const id = await field('task-item').first().getAttribute('data-task-id')
  if (!id) throw new Error('没有已保存的任务')
  return id
}

async function checkPresets(page: Page) {
  await button(page, '使用模板').click()
  const panel = page.getByTestId('jm-presets')
  const pick = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  const factory = panel.locator('[data-preset="tour-factory-warm-packing"]')
  await expect(panel.locator('[data-preset^="tour-"]')).toHaveCount(6)
  await expect(button(page, '自动搭配一套')).toBeVisible({ timeout: 500 })
  await factory.click()
  await pick('选用并留存此版本')
  await expect(page.getByTestId('tour-style')).toHaveValue('warm')
  await panel.getByLabel('应用到分段').selectOption('1')
  await pick('设为本段区域')
  await expect(page.getByTestId('tour-plan-area-1')).toHaveValue('packing')
  await shot(page, 'area')
  await pick('机位')
  await pick('车内侧面')
  await expect(panel.getByRole('button', { name: '应用到本段' })).toBeDisabled()
  await shot(page, 'conflict')
  for (const [group, title] of [
    ['机位', '手持自拍'],
    ['场景', '花园'],
    ['服装', '蓝外套'],
  ] as const) {
    await pick(group)
    await pick(title)
    await panel.getByLabel('应用到分段').selectOption('1')
    await pick('应用到本段')
    await expect(panel.getByRole('status')).toContainText('第 2 段')
  }
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
  await expect(page.getByTestId('tour-plan-outfit-custom-1')).toHaveValue('浅蓝外套')
  await pick('带看')
  await factory.click()
  await panel.getByLabel('应用到分段').selectOption('1')
  await pick('设为本段区域')
  await expect(panel.getByRole('status')).toContainText('第 2 段')
  await expect(page.getByTestId('tour-plan-outfit-custom-1')).toHaveValue('浅蓝外套')
  await page.keyboard.press('Escape')
}

async function checkOptions(page: Page) {
  await button(page, '行程安排').click()
  await expect(stops(page).nth(2)).toBeAttached()
  await page.getByTestId('tour-route').selectOption('auto')
  await page.getByTestId('tour-plan-area-0').selectOption('production')
  await page.getByText('段落动线与连贯方式', { exact: true }).click()
  await page.getByTestId('tour-plan-cut-policy-0').selectOption('long_action')
  await shot(page, 'options')
  await expect(page.getByTestId('tour-plan-shot-end-area-0')).toBeHidden({ timeout: 500 })
  await expect(page.getByTestId('tour-plan-ending-pose-0')).toBeHidden({ timeout: 500 })
  await expect(page.getByTestId('tour-plan-theme-0')).toBeVisible({ timeout: 1000 })
  const sound = page.getByTestId('tour-plan-sound-0')
  await expect(sound).toContainText('不加 BGM')
  await expect(page.getByTestId('tour-plan-cut-reason-0')).toBeVisible()
  await page.getByTestId('tour-plan-cut-policy-0').selectOption('reframe')
  await expect(page.getByTestId('tour-plan-cut-reason-0')).toBeHidden()
  await page.getByTestId('tour-plan-shot-end-area-0').selectOption('inspection')
  await expect(sound).toContainText('第二镜 · 产品检验区')
  const policy = page.getByTestId('tour-plan-cut-policy-0')
  await expect(policy.locator('option[value=multi_area]')).toBeDisabled()
  await page.getByTestId('tour-plan-movement-0').selectOption('walk')
  await expect(policy).toHaveValue('continuous')
  await expect(page.getByTestId('tour-plan-shot-end-area-0')).toBeHidden()
  await page.getByTestId('tour-plan-end-area-0').selectOption('inspection')
  await expect(sound).toContainText('步行到达 · 产品检验区')
  await policy.selectOption('reframe')
  await expect(page.getByTestId('tour-plan-movement-0')).toHaveValue('stay')
  await expect(page.getByTestId('tour-plan-end-area-0')).toBeHidden()
  await expect(page.getByTestId('tour-plan-shot-end-area-0')).toHaveValue('')
  await page.getByTestId('tour-plan-theme-0').selectOption('coast')
  await page.getByTestId('tour-plan-area-0').selectOption('car_inside')
  await expect(page.getByTestId('tour-plan-movement-0').locator('option[value=walk]')).toBeDisabled({
    timeout: 500,
  })
  await page.getByTestId('tour-plan-area-0').selectOption('beach')
  await expect(page.getByTestId('tour-plan-movement-0')).toHaveValue('stay')
  await expect(page.getByTestId('tour-plan-end-area-0')).toBeHidden()
  await sound.locator('summary').click()
  await expect(sound).toContainText('海浪')
  await expect(sound).not.toContainText('生产区')
  await shot(page, 'sound')
  await stops(page).nth(2).check()
  await expect(page.getByTestId('tour-plan-ending-pose-2')).toBeVisible()
  await stops(page).nth(3).check()
  await expect(page.getByTestId('tour-plan-ending-pose-3')).toBeHidden()
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 200)
  await expect(page.getByTestId('tour-last-result')).toContainText('保存带看路线')
  await page.keyboard.press('Escape')
}

async function reopen(page: Page, url: string) {
  await page.goto(url)
  await button(page, '行程安排').click()
  await expect(page.getByTestId('tour-plan-theme-0')).toHaveValue('coast')
  await expect(page.getByTestId('tour-plan-area-0')).toHaveValue('beach')
  await expect(page.getByTestId('tour-segment-sound-0')).toContainText('海浪')
  await expect(page.getByTestId('narration-prompt-text-1')).toHaveValue(/BGM/u)
  await stops(page).nth(1).check()
  await expect(page.getByTestId('tour-plan-area-1')).toHaveValue('packing')
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
  await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue('场景：第1版花园')
  await expect(page.getByTestId('tour-plan-outfit-custom-1')).toHaveValue('浅蓝外套')
  await shot(page, 'reopened')
  await page.keyboard.press('Escape')
}

async function narrationPair(page: Page, url: string) {
  await page.goto(url)
  const panel = page.getByTestId('jm-presets')
  const pick = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  await button(page, '使用模板').click()
  await panel.getByLabel('预设分类').selectOption('室外')
  await panel.getByLabel('检索预设').fill('花园')
  await pick('服装')
  await panel.getByLabel('检索预设').fill('蓝外套')
  await pick('场景')
  await expect(panel.getByLabel('预设分类')).toHaveValue('室外')
  await expect(panel.getByLabel('检索预设')).toHaveValue('花园')
  await interruptedPair(page)
  await pick('自动搭配一套')
  await expect(panel.getByRole('status')).toContainText('蓝外套 ＋ 花园')
  await shot(page, 'narration-pair')
  await pick('机位')
  await pick('手持自拍')
  await pick('选用并留存此版本')
  await expect(panel.getByRole('status')).toContainText('已选用')
  await page.keyboard.press('Escape')
  await page.getByTestId('narration-task-name').fill('花园口播')
  await page
    .getByTestId('narration-task-script')
    .fill('花园里的蓝色绣球花开了。午后的阳光穿过树叶，在石阶上洒下斑驳的光点。'.repeat(8))
  const saved = await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  const { task } = (await saved.json()) as { task: { id: string } }
  await page.goto(url + '&taskId=' + task.id)
  await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
  await expect(page.getByTestId('narration-wardrobe')).toHaveValue('浅蓝外套')
  await expect(page.getByTestId('narration-shooting-mode')).toHaveValue('selfie')
  await button(page, '语速校准与均衡分段').click()
  await clickAndAwait(page, page.getByTestId('narration-plan'), 'POST', '/plan', 200)
  await page.keyboard.press('Escape')
  const prompt = page.getByTestId('narration-prompt-text-1')
  await expect(prompt).toHaveValue(/BGM/u)
  await expect(prompt).toHaveValue(/自然环境声/u)
  await button(page, '分镜与提示词').click()
  await expect(page.getByTestId('narration-shooting-mode')).toBeVisible()
  await shot(page, 'narration-prompt')
  await page.keyboard.press('Escape')
  await narrationSegment(page, url, task.id)
}

async function interruptedPair(page: Page) {
  const endpoint = '**/bundles/*/copy'
  let copies = 0
  await page.route(endpoint, (route) =>
    ++copies === 2 ? route.fulfill({ status: 503, json: { message: '合成留存失败' } }) : route.fallback(),
  )
  try {
    await button(page, '自动搭配一套').click()
    const warning = page.getByTestId('jm-presets').getByRole('alert')
    await expect(warning).toBeVisible()
    expect(copies).toBe(2)
    await expect(page.getByTestId('jm-presets').getByText('当前服装')).toHaveCount(0)
    await expect(page.getByTestId('narration-task-scene')).toHaveValue('')
    await shot(page, 'interrupted')
    await expect(warning).toContainText('服装已留存，未应用搭配')
  } finally {
    await page.unroute(endpoint)
  }
}

async function narrationSegment(page: Page, url: string, id: string) {
  const first = page.getByTestId('narration-prompt-text-1')
  const second = page.getByTestId('narration-prompt-text-2')
  const original = await first.inputValue()
  const expected = (await second.inputValue()) + '\n服装：浅蓝外套'
  await button(page, '使用模板').click()
  const panel = page.getByTestId('jm-presets')
  await panel.getByRole('button', { name: '服装', exact: true }).click()
  await panel.getByRole('button', { name: '蓝外套', exact: true }).click()
  await panel.getByLabel('应用到分段').selectOption('1')
  for (let i = 0; i < 2; i++) {
    await clickAndAwait(page, button(page, '应用到本段'), 'POST', '/copy', 200)
    await expect(panel.getByRole('status')).toContainText('第 2 段')
    await expect(second).toHaveValue(expected)
  }
  await shot(page, 'narration-segment')
  await page.keyboard.press('Escape')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'PUT', '/jm/tasks/' + id, 200)
  await page.goto(url + '&taskId=' + id)
  await expect(first).toHaveValue(original)
  await expect(second).toHaveValue(expected)
}

async function tourPair(page: Page) {
  const previous = await page.getByTestId('tour-style').inputValue()
  await button(page, '使用模板').click()
  const panel = page.getByTestId('jm-presets')
  await panel.getByRole('button', { name: '自动搭配一套' }).click()
  await expect(panel.getByRole('status')).toContainText('蓝外套 ＋ 产品工厂')
  await expect(page.getByTestId('tour-style')).not.toHaveValue(previous)
  await expect(page.getByTestId('tour-theme')).toHaveValue('factory')
  await expect(page.getByTestId('tour-route')).toHaveValue('auto')
  await expect(page.getByTestId('tour-plan-theme-0')).toHaveValue('coast')
  await shot(page, 'tour-pair')
  await page.keyboard.press('Escape')
  return page.getByTestId('tour-style').inputValue()
}

test('JM-007 带看逐段地点、条件选项与现场声跟随当前方案', async ({ page }) => {
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const { group, project, library } = await prepare(h, files.root)
        await login(page, origin, group.account.cookie)
        await page.setViewportSize({ width: 1440, height: 1000 })
        const url =
          origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId
        await narrationPair(page, url)
        await page.goto(url + '&kind=tour')
        await expect(page.getByTestId('narration-loading')).toHaveCount(0)
        const id = await plan(page, library.id)
        const read = async () => taskOf(await getTask(h.context(), group, project, id), 200)
        const before = await read()
        await button(page, '分镜与提示词').click()
        await expect(page.getByTestId('narration-wardrobe')).toBeVisible()
        await expect(page.getByTestId('narration-shooting-mode')).toBeHidden({ timeout: 500 })
        await shot(page, 'hidden-camera')
        await page.keyboard.press('Escape')
        await button(page, '作品设置').first().click()
        await expect(page.getByTestId('narration-task-scene')).toBeHidden({ timeout: 500 })
        await shot(page, 'hidden-scene')
        await page.keyboard.press('Escape')
        await checkPresets(page)
        await checkOptions(page)
        await reopen(page, url + '&taskId=' + id)
        const after = await read()
        expect(after.media).toEqual(before.media)
        expect(after.version).toBe(before.version + 1)
        const style = await tourPair(page)
        expect(await read()).toEqual(after)
        await page.getByTestId('narration-task-save').click()
        await expect(page.getByTestId('narration-task-version')).not.toHaveText('v' + after.version)
        await page.goto(url + '&taskId=' + id)
        await expect(page.getByTestId('tour-style')).toHaveValue(style)
        await expect(page.getByTestId('narration-wardrobe')).toHaveValue('浅蓝外套')
        expect((await read()).media).toEqual(before.media)
        await expect(page.getByTestId('tour-plan-theme-0')).toHaveValue('coast')
        await expect(page.getByTestId('tour-plan-outfit-custom-1')).toHaveValue('浅蓝外套')
        expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})
