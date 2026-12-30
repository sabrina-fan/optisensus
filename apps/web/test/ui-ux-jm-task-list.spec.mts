import { createJm015Task, getJm015Task } from './support/jm-015-web-flow.mts'
import { removeMember } from './support/permissions-web-api.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { seedGenerationWebProfiles, WEB_GEN_PROFILE } from './support/jm-010-generation-web-flow.mts'

test.use({ hasTouch: true, actionTimeout: 8000 })
let s: NarrationWebServices
const title = '山海之间'
const edit = '第七段保留修改 777'
let first: string
let second: string
async function createTask(copy: string) {
  const segments = Array.from({ length: 12 }, (_, i) => ({
    text: copy + '第' + (i + 1) + '段，沿海边的小路走向灯塔。',
    duration: 5,
  }))
  const task = await createJm015Task(s, {
    name: title,
    segments,
    script: segments.map((x) => x.text).join('\n'),
    scene: '家',
    speed: 4,
    budget: 5000,
    modelProfileKey: WEB_GEN_PROFILE,
    modelParameters: { prompt: '合成', durationSec: 5 },
  })
  expect(task.version).toBe(1)
  return task.id
}
test.beforeAll(async () => {
  s = await startNarrationWebServices({
    screenshotDir: '.cache/jm/rail',
    batch: 'jmrail',
    label: 'JM-001-rail',
  })
  seedGenerationWebProfiles(s)
  first = await createTask('清晨')
  second = await createTask('黄昏')
})
test.afterAll(async () => s?.close())
const item = (page: Page, id: string) =>
  page.locator('[data-testid="narration-task-item"][data-task-id="' + id + '"]')
const toggle = (page: Page) => page.getByRole('button', { name: /^(展开|折叠)任务侧栏$/ })
async function enter(page: Page, home: boolean) {
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [s.assetsBase])
  await login(page, s.webBase, s.ownerCookie)
  const route = home
    ? '/workbench/jm?projectId=' + s.projectId
    : '/workbench/jm/projects/' + s.projectId + '/narration?kind=tour'
  await page.goto(s.webBase + route + '&workspaceId=' + s.workspaceId)
  await expect(item(page, first)).toBeEnabled()
  return blocked
}

async function checkReturn(page: Page, width: number, theme: string) {
  const task = item(page, first)
  const button = toggle(page)
  await task.focus()
  await expect(task).toBeFocused()
  await expect(task).toBeInViewport()
  const y = await page.evaluate(() => window.scrollY)
  await page.screenshot({
    path: test.info().outputPath(width + '-' + theme + '.png'),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await expect(button).toBeFocused()
  await expect(button).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(y)
  await expect(task).toBeHidden()
  if (width === 390) {
    // 直接触碰屏内按钮，避免定位器在触碰前自动滚动页面。
    const rect = await button.boundingBox()
    if (!rect) throw Error('任务侧栏触发器不可见')
    await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2)
  } else await page.keyboard.press('Enter')
  await expect(task).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  console.log(width, theme, 'Esc 回焦，开合滚动位置', y)
}

for (const home of [true, false]) {
  test('JM-001 同名侧栏与第七段 · ' + (home ? '工作台' : '带看入口'), async ({ page }) => {
    const blocked = await enter(page, home)
    const task = item(page, first)
    await task.press('Enter')
    const cue = page.getByRole('button', { name: /^预览第 7 段/ })
    await cue.press('Enter')
    const field = page.getByLabel('分镜 07 台词')
    const submits = submitOperationCount(s)
    const writes: string[] = []
    page.on('request', (r) => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(r.method()))
        writes.push(r.method() + ' ' + new URL(r.url()).pathname)
    })
    const backup = page.waitForResponse(
      (r) => r.url().endsWith('/' + first + '/draft') && r.request().method() === 'POST',
      { timeout: 4000 },
    )
    await field.fill(edit + (home ? '甲' : '乙'))
    expect((await backup).ok()).toBe(true)
    console.log('编辑', writes)
    expect(writes).toHaveLength(1)
    writes.length = 0
    for (const width of [390, 820, 1440]) {
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
        await page.emulateMedia({
          colorScheme,
          reducedMotion: colorScheme === 'light' ? 'reduce' : 'no-preference',
        })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        if (home && width === 390 && colorScheme === 'light') {
          await expect(task).toBeHidden()
          await page.getByRole('button', { name: '切换任务与更多' }).press('Enter')
          await expect(task).toBeVisible()
        }
        await checkReturn(page, width, colorScheme)
        await field.focus()
        await expect(field).toBeFocused()
        await expect(field).toBeInViewport()
        await expect(task).toHaveAttribute('aria-current', 'true')
        await expect(cue).toHaveAttribute('aria-pressed', 'true')
        await expect(field).toHaveValue(edit + (home ? '甲' : '乙'))
      }
    }
    console.log('开合', writes)
    expect(submitOperationCount(s)).toBe(submits)
    expect(await getJm015Task(s, first)).toMatchObject({ version: 1, spent: 0 })
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
    for (const id of [first, second]) {
      await expect(item(page, id)).toContainText(id.slice(-6))
      await expect(item(page, id)).toHaveAccessibleName(new RegExp(title + '.*' + id))
    }
  })
}

test('JM-001/016 保存重开与同名删除不串稿，嵌套 Esc 逐层返回', async ({ page }) => {
  const blocked = await enter(page, true)
  const top = page.getByTestId('narration-task-item').first()
  await expect(top).toHaveAttribute('data-task-id', second)
  const target = item(page, first)
  const other = item(page, second)
  const field = page.getByLabel('分镜 07 台词')
  const grip = page.getByRole('separator', { name: '调整任务侧栏宽度' })
  await grip.press('Home')
  await expect(grip).toHaveAttribute('aria-valuenow', '205')
  const box = await grip.boundingBox()
  if (!box) throw Error('无法定位拖动柄')
  await page.mouse.move(box.x + 2, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 42, box.y + 10)
  await page.mouse.up()
  await expect(grip).toHaveAttribute('aria-valuenow', '245')
  await other.tap()
  await expect(field).toHaveValue(/黄昏/)
  await target.press('Enter')
  await expect(target).toHaveAttribute('aria-current', 'true')
  await field.fill('正式保存第七段')
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().endsWith('/' + first + '/segments'),
  )
  await page.getByRole('button', { name: '保存分镜' }).click()
  expect((await saved).ok()).toBe(true)
  await expect(target).toHaveAttribute('data-version', '2')
  await page.reload()
  await expect(top).toHaveAttribute('data-task-id', first)
  await target.tap()
  await expect(field).toHaveValue('正式保存第七段')
  await expect(target).toContainText(first.slice(-6))
  await expect(other).toContainText(second.slice(-6))
  const remove = page.getByRole('button', { name: new RegExp('删除任务.*' + second) })
  const confirm = page.getByTestId('narration-recycle-confirm')
  await remove.press('Enter')
  await page.screenshot({ path: test.info().outputPath('confirm.png') })
  await expect(confirm).toContainText(second.slice(-6))
  await expect(confirm).toHaveAttribute('data-task-id', second)
  await page.keyboard.press('Escape')
  await expect(confirm).toBeHidden()
  await expect(remove).toBeFocused()
  await remove.tap()
  await confirm.getByTestId('narration-recycle-confirm-submit').tap()
  await expect(other).toHaveCount(0)
  await expect(target).toHaveAttribute('aria-current', 'true')
  await expect(field).toHaveValue('正式保存第七段')
  const trash = page.getByTestId('narration-trash-toggle')
  if ((await trash.getAttribute('aria-expanded')) === 'false') await trash.click()
  await expect(page.getByTestId('narration-trash-entry')).toHaveAttribute('data-task-id', second)
  await trash.press('Escape')
  await expect(trash).toBeFocused()
  await expect(trash).toHaveAttribute('aria-expanded', 'false')
  await target.dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true')
  await target.press('Escape')
  await expect(toggle(page)).toBeFocused()
  expect(blocked).toEqual([])
})

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

test('JM-001 只读可返回，切账号与撤权重载隔离迟到的任务响应', async ({ page }) => {
  const blocked = await enter(page, true)
  await item(page, first).click()
  await expect(page.getByLabel('分镜 07 台词')).toBeEditable()
  await page.context().clearCookies()
  await login(page, s.webBase, s.viewerCookie)
  await page.reload()
  await expect(page.locator('[data-testid="narration-task-item"][aria-current]')).toHaveCount(0)
  await expect(page.getByTestId('narration-readonly-note')).toBeVisible()
  await expect(page.getByTestId('narration-task-delete')).toHaveCount(0)
  const task = item(page, first)
  await task.click()
  const readonly = page.getByLabel('分镜 07 台词')
  await expect(readonly).toBeDisabled()
  const oldCopy = await readonly.inputValue()
  await expect(page.getByTestId('jm-cost-summary')).toBeAttached()
  await expect(page.getByRole('button', { name: '保存分镜' })).toBeDisabled()
  await expect(page.getByTestId('narration-task-generate')).toBeDisabled()
  await task.press('Escape')
  await expect(toggle(page)).toBeFocused()
  await toggle(page).press('Enter')
  const held = signal()
  const release = signal()
  const done = signal()
  await page.route(
    '**/jm/tasks/' + first,
    async (route) => {
      const response = await route.fetch()
      held.resolve()
      await release.promise
      await route.fulfill({ response })
      done.resolve()
    },
    { times: 1 },
  )
  await task.click()
  await held.promise
  await removeMember(s.apiBase, s.ownerCookie, s.workspaceId, s.viewerUserId)
  await page.reload()
  release.resolve()
  await done.promise
  await expect(task).toHaveCount(0)
  await expect(page.getByTestId('jm-cost-summary')).toHaveCount(0)
  await expect(page.getByTestId('narration-task-script')).toHaveCount(0)
  await expect(page.getByTestId('narration-task-save')).toHaveCount(0)
  await expect(readonly).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(oldCopy)
  expect(blocked).toEqual([])
})
