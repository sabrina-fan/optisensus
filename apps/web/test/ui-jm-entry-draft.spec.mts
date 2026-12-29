import {
  createProject,
  inviteMember,
  revokeEntitlement,
} from '../../api/test/support/permissions-http-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'

const copy = '清晨沿着海岸，穿过灯塔下的花园。'
async function views(page: Page, name: string) {
  const sizes = [
    { width: 390, height: 844 },
    { width: 820, height: 900 },
    { width: 1440, height: 900 },
  ]
  for (const size of sizes) {
    await page.setViewportSize(size)
    await page.evaluate(() => window.scrollTo(0, 0))
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(page.getByTestId('narration-task-script')).toHaveValue(copy)
      await expect(page.getByRole('radio', { name: '场景带看' })).toBeChecked()
      await page.screenshot({
        path: test.info().outputPath(name + '-' + size.width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    }
  }
}

async function enterByKeyboard(page: Page, home: string, studio: string) {
  const script = page.getByTestId('narration-task-script')
  const enter = page.getByTestId('jm-start-project')
  const arrange = page.getByRole('button', { name: '行程安排', exact: true })
  await page.goto(home)
  await script.fill('口播暂存')
  await page.getByRole('button', { name: '新建带看' }).click()
  await script.fill(copy)
  await page.getByTestId('narration-task-name').fill('海岸漫步')
  await arrange.press('Enter')
  await page.getByRole('radio', { name: '跟随他拍', exact: true }).press('ArrowRight')
  await page.keyboard.press('Escape')
  await views(page, 'home')
  const dialogs: string[] = []
  page.on('dialog', async (d) => {
    dialogs.push(d.type())
    if (dialogs.length === 1) await d.dismiss()
    else await d.accept()
  })
  await enter.press('Enter')
  await expect.poll(() => dialogs.slice()).toEqual(['beforeunload'])
  await expect(page).toHaveURL(home)
  await expect(script).toHaveValue(copy)
  await enter.press('Enter')
  await expect(page).toHaveURL(studio)
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
  await expect(script).toBeVisible()
  await views(page, 'studio')
  return dialogs
}

async function editAcrossHistory(page: Page) {
  const script = page.getByTestId('narration-task-script')
  await script.fill(copy + '向东走。')
  await page.goBack()
  await expect(script).toHaveValue(copy + '向东走。')
  await script.fill(copy + '向南走。')
  await page.goForward()
  await expect(script).toHaveValue(copy + '向南走。')
  await script.fill(copy + '向东走。')
  await page.goBack()
  await expect(script).toHaveValue(copy + '向东走。')
}

test('JM 首页明确进制作台，保留带看机位、两类新稿，返回取最新稿，保存后不复活', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group, project } = await h.scenario('jm-entry', 'jm')
    await login(page, origin, group.account.cookie)
    const home = origin + '/workbench/jm?workspaceId=' + group.workspaceId
    const studio =
      origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId
    const script = page.getByTestId('narration-task-script')
    const enter = page.getByTestId('jm-start-project')
    const arrange = page.getByRole('button', { name: '行程安排', exact: true })
    const writes: string[] = []
    let reads = 0
    page.context().on('request', (r) => {
      if (r.method() !== 'GET') writes.push(r.method() + ' ' + new URL(r.url()).pathname)
      else if (new URL(r.url()).pathname.startsWith('/api/')) reads++
    })
    const dialogs = await enterByKeyboard(page, home, studio)
    console.log({ reads, writes, dialogs })
    await expect(script).toHaveValue(copy)
    await expect(page.getByRole('radio', { name: '场景带看' })).toBeChecked()
    await expect(page.getByTestId('narration-task-name')).toHaveValue('海岸漫步')
    await arrange.press('Enter')
    await expect(page.getByRole('radio', { name: '手持自拍', exact: true })).toBeChecked()
    await page.keyboard.press('Escape')
    await editAcrossHistory(page)
    await page.getByTestId('narration-task-new').click()
    await expect(script).toHaveValue('口播暂存')
    await page.getByTestId('narration-task-name').fill('口播')
    await enter.click()
    await expect(page).toHaveURL(studio)
    await expect(script).toHaveValue('口播暂存')
    expect(writes).toEqual([])
    await page.getByTestId('narration-task-save').click()
    await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
    await page.getByTestId('back-to-workbench').click()
    await expect(page).toHaveURL(home)
    await expect(page.getByTestId('narration-task-item')).toHaveCount(1)
    await expect(script).toHaveValue('')
    await page.getByRole('button', { name: '新建带看' }).click()
    await expect(script).toHaveValue(copy + '向东走。')
    const item = page.getByTestId('narration-task-item')
    const taskId = await item.getAttribute('data-task-id')
    expect(taskId).toBeTruthy()
    await page.goto(studio + '&taskId=' + taskId)
    await expect(item).toHaveAttribute('aria-current', 'true')
    await expect(script).toHaveValue('口播暂存')
    await page.goBack()
    await expect(script).toHaveValue(copy + '向东走。')
    expect(h.simulator.executions.size).toBe(0)
    expect(writes).toEqual([expect.stringMatching(/^POST .*\/jm\/tasks$/)])
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
    console.log({ reads, writes, dialogs })
  })
})

async function checkNewTab(page: Page, home: string) {
  const popup = page.waitForEvent('popup')
  await page.evaluate((url) => window.open(url, '_blank') && true, home)
  const tab = await popup
  await expect(tab.getByTestId('narration-task-script')).toHaveValue('')
  await tab.close()
}

test('JM 新稿只在本标签明确入口交接，独立历史、其他项目、换号和撤权不读取', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group, project } = await h.scenario('jm-guard', 'jm')
    const { account, workspaceId } = group
    const peer = (await h.scenario('jm-peer', 'jm')).group.account
    await inviteMember(h.context(), account.cookie, workspaceId, peer.email, 'member')
    const other = await createProject(h.context(), account.cookie, workspaceId, 'jm', '另一个项目')
    const home = origin + '/workbench/jm?workspaceId=' + workspaceId + '&projectId=' + project.id
    const studio = origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + workspaceId
    const script = page.getByTestId('narration-task-script')
    const enter = page.getByTestId('jm-start-project')
    const writes: string[] = []
    page.context().on('request', (r) => {
      if (r.method() !== 'GET') writes.push(r.method())
    })
    page.on('dialog', (d) => d.accept())
    await login(page, origin, account.cookie)
    await page.goto(studio)
    await script.fill('独立历史的稿件')
    await page.goto(home)
    await expect(script).toHaveValue('')
    await script.fill(copy)
    await page.goBack()
    await expect(script).toHaveValue('独立历史的稿件')
    await checkNewTab(page, home)
    await page.goForward()
    await expect(script).toHaveValue(copy)
    await page.goto(studio)
    await expect(script).toHaveValue('')
    await page.goto(home)
    await expect(script).toHaveValue(copy)
    const picker = page.getByRole('combobox', { name: '当前项目' })
    await picker.selectOption(other.id)
    await expect(picker).toHaveValue(other.id)
    await expect(script).toHaveValue('')
    await picker.selectOption(project.id)
    await expect(script).toHaveValue(copy)
    // 等切项目时的账号核对完成，再单独验证离页时切号的交接边界。
    await expect(page.getByTestId('narration-loading')).toHaveCount(0)
    await page.waitForLoadState('networkidle')
    await login(page, origin, peer.cookie)
    await enter.click()
    await expect(page).toHaveURL(studio)
    await expect(script).toBeEditable()
    await expect(script).toHaveValue('')
    await page.waitForLoadState('networkidle')
    await login(page, origin, account.cookie)
    await page.goto(home)
    await expect(script).toHaveValue(copy)
    await page.waitForLoadState('networkidle')
    await revokeEntitlement(h.context(), account.cookie, workspaceId, 'jm')
    await enter.click()
    await expect(page.getByTestId('narration-denied')).toBeVisible()
    await expect(script).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText(copy)
    expect(writes).toEqual([])
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
    expect(h.simulator.executions.size).toBe(0)
  })
})
