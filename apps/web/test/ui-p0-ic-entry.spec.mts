import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import { makeSyntheticPng } from '../../api/test/support/popost-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { submitBrowserLogin } from './support/permissions-web-browser.mts'
import { button } from './support/ui-004-node-gestures.mts'

let services: WebServices
const email = 'ic-entry@example.test'
test.use({ viewport: { width: 1440, height: 900 } })
test.beforeAll(async () => {
  services = await startWebServices()
  const api = services.apiBase
  const account = await createSessionAccount(api, email, '海岸工作室')
  const ws = await createWorkspace(api, email, '海岸创作空间')
  await grantEntitlement(api, account.cookie, ws, 'ic')
})
test.afterAll(async () => {
  await services?.close()
})
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(12000)
  await blockExternal(page, services.webBase, services.blocked)
  await submitBrowserLogin(page, services.webBase, email)
  await page
    .getByTestId('workbench-link')
    .getByRole('link', { name: /无限画布/ })
    .click()
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
})
test.afterEach(() => expect(services.blocked).toEqual([]))
const output = (name: string) => test.info().outputPath(name)
async function shot(page: Page, name: string) {
  await page.screenshot({ path: output(name + '.png'), animations: 'disabled' })
}

async function editCamera(page: Page) {
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /导入素材/ })).toBeVisible()
  const file = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /导入素材/ }).click()
  await (
    await file
  ).setFiles({ name: 'coast.png', mimeType: 'image/png', buffer: makeSyntheticPng(640, 320, 'Coast') })
  const nodes = page.getByTestId('board-node')
  await expect(nodes).toHaveCount(2)
  await nodes.last().press('Enter')
  const dialog = page.getByRole('dialog', { name: '节点属性' })
  await expect(dialog.getByLabel('启用相机')).not.toBeChecked()
  await expect(dialog.getByLabel('焦距')).toHaveValue('50')
  await expect(dialog.getByLabel('光圈')).toHaveValue('4')
  await dialog.getByLabel('启用相机').check()
  await dialog.getByLabel('焦距').selectOption('65')
  await dialog.getByLabel('光圈').selectOption('5.6')
  await dialog.getByLabel('全景图').check()
  const preview = dialog.getByLabel('拖动旋转全景')
  await preview.hover()
  await page.mouse.down()
  const box = await preview.boundingBox()
  await page.mouse.move(box!.x + 20, box!.y + 40, { steps: 5 })
  await page.mouse.up()
  await page.mouse.wheel(0, -100)
  const angle = dialog.getByLabel(/水平角/)
  await expect(angle).not.toHaveValue('0')
  const yaw = await angle.inputValue()
  await button(page, '应用修改').click()
  return yaw
}
async function reopen(page: Page, yaw: string) {
  await page.reload()
  const nodes = page.getByTestId('board-node')
  await expect(nodes).toHaveCount(2)
  await expect(nodes.first()).toContainText('潮水退去，礁石浮现')
  await nodes.last().press('Enter')
  const dialog = page.getByRole('dialog', { name: '节点属性' })
  await expect(dialog.getByLabel('全景图')).toBeChecked()
  await expect(dialog.getByLabel(/水平角/)).toHaveValue(yaw)
  await expect(dialog.getByLabel('启用相机')).toBeChecked()
  await expect(dialog.getByLabel('焦距')).toHaveValue('65')
  await expect(dialog.getByLabel('光圈')).toHaveValue('5.6')
  await expect(dialog.getByLabel('拖动旋转全景')).toBeVisible()
  await shot(page, 'camera-reopened')
  await page.keyboard.press('Escape')
  await shot(page, 'saved')
}
test('IC-001/002/004 登录首页新建、编辑全景与相机、保存重开并核对下载', async ({ page }) => {
  const writes: string[] = []
  const recoveries: Promise<{ path: string; body: string | null; status: number; result: string }>[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.endsWith('/node-orders') && request.method() === 'POST') {
      recoveries.push(
        request.response().then(async (response) => {
          if (!response) throw Error('原单查询没有回执')
          return { path, body: request.postData(), status: response.status(), result: await response.text() }
        }),
      )
      return
    }
    if (path.startsWith('/api/ic/canvas/') && request.method() !== 'GET')
      writes.push(request.method() + ' ' + path.split('/').at(-1))
  })
  await button(page, '新建画布').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await button(page, '添加文本').click()
  await page
    .getByTestId('board-node')
    .getByText(/双击编辑/)
    .dblclick()
  await page.getByRole('dialog').getByLabel('正文').fill('潮水退去，礁石浮现')
  await button(page, '应用修改').click()
  const yaw = await editCamera(page)
  await button(page, '适应').click()
  await page.getByTestId('board').press('Control+s')
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await Promise.all(recoveries)
  await reopen(page, yaw)
  await button(page, '画布库').click()
  const download = page.waitForEvent('download')
  await page.getByTestId('archive-export-button').click()
  const bytes = await readFile(await (await download).path())
  const archive = parseImportArchive(bytes, { workbench: 'ic', fileName: 'canvas.zip' })
  expect(archive.report.ready).toBe(true)
  expect(archive.projects).toHaveLength(1)
  const snapshot = JSON.stringify(archive.projects[0]?.snapshot)
  expect(snapshot).toContain('潮水退去，礁石浮现')
  expect(snapshot).toContain('"focalLength":65')
  expect(snapshot).toContain('"aperture":5.6')
  expect(writes).toEqual(['POST canvases', 'PUT document'])
  const records = await Promise.all(recoveries)
  const { searchParams } = new URL(page.url())
  const workspaceId = searchParams.get('workspaceId')
  const canvasId = searchParams.get('canvasId')
  const path = `/api/ic/canvas/${workspaceId}/canvases/${canvasId}/node-orders`
  expect(records.length).toBeGreaterThan(0)
  for (const record of records) {
    expect(record.path).toBe(path)
    expect(JSON.parse(record.body ?? 'null')).toEqual({ action: 'resume' })
    expect(record.status).toBe(200)
    expect(JSON.parse(record.result)).toEqual({ status: 'ok', results: [], errors: [] })
  }
  await writeFile(output('node-orders.json'), JSON.stringify(records, null, 2))
  await writeFile(output('canvas.zip'), bytes)
})
test('IC 首页建项目，窄屏从项目更多创作和工作台链接打开正式工具', async ({ page }) => {
  await button(page, '新建图片工作流').click()
  await page.getByLabel('项目名称').fill('海湾记录')
  await button(page, '创建并打开').click()
  await expect(page.getByTestId('image-workflow-workspace')).toBeVisible()
  await page.goBack()
  const project = page.getByTestId('detail-project-item').filter({ hasText: '海湾记录' })
  await expect(project).toHaveCount(1)
  await shot(page, 'home')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [name, marker] of [
    ['AI 图片创作', 'image-creation-workbench'],
    ['视频翻拍', 'remake-workbench'],
    ['AI 视频创作', 'video-workspace'],
    ['Hypit 视频复刻', 'hypit'],
    ['Popost 场景', 'popost-workspace'],
    ['脚本视频', 'script-video-workspace'],
  ] as const) {
    await expect(button(page, '开始创作')).toBeVisible()
    const link = page.getByRole('link', { name, exact: true })
    if (!(await link.isVisible())) await project.locator('summary').press('Enter')
    await link.scrollIntoViewIfNeeded()
    await expect(link).toBeInViewport()
    if (marker === 'hypit') await shot(page, 'more-390')
    await link.click()
    if (marker === 'hypit') await expect(page.getByLabel('上传视频')).toBeVisible()
    else await expect(page.getByTestId(marker)).toBeVisible()
    await page.goBack()
    await expect(project).toBeVisible()
  }
})
