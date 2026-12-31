import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { asRecord } from '../../apps/web/lib/identity-client.ts'
import { expect, type Page, type BrowserContext } from '@playwright/test'
const task = '**/jm/tasks/*'
async function editStandalone(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator('#name')).toHaveValue('沙丘之上')
  await page.locator('#t-cast').click()
  await expect(page.locator('#cap')).toHaveValue('1')
  await expect(page.locator('#scene')).toHaveValue('JM-010 合成场景')
  await expect(page.locator('#speed')).toHaveValue('4')
  await expect(page.locator('#credits')).toHaveValue('600')
  await expect(page.locator('#model')).toHaveValue('video-generation')
  const library = await page.locator('#library').inputValue()
  assert.ok(library)
  await expect(page.locator('#materials')).toContainText('人物参考.mp4')
  await expect(page.locator('#materials')).toContainText('音色参考.mp3')
  await page.locator('#scene').fill('独立页蓝色港湾')
  await page.locator('#speed').fill('5.2')
  await page.locator('#cap').fill('1.23')
  await page.locator('#credits').fill('713')
  const saved = page.waitForResponse(task)
  await page.locator('#save').click()
  const response = await saved
  assert.equal(response.status(), 200)
  await expect(page.locator('#status')).toHaveText('v3')
  return library
}
async function editReact(react: Page, url: string, library: string) {
  const field = (name: string) => react.getByTestId('narration-task-' + name)
  await react.goto(new URL('/connected.html', url).href)
  await react.getByTestId('narration-task-item').filter({ hasText: '沙丘之上' }).click()
  await expect(field('version')).toHaveText('v3')
  await expect(field('scene')).toHaveValue('独立页蓝色港湾')
  await expect(field('speed')).toHaveValue('5.2')
  await expect(field('budget')).toHaveValue('1.23')
  await expect(field('credit-budget')).toHaveValue('713')
  await expect(react.getByTestId('narration-library-select')).toHaveValue(library)
  await expect(field('media')).toContainText('人物参考.mp4')
  await expect(field('media')).toContainText('音色参考.mp3')
  await expect(react.getByTestId('model-param-prompt')).toHaveValue('合成默认提示')
  await field('script').fill('新版海岸，白帆远去。')
  if (!(await field('scene').isVisible()))
    await react.locator('button[aria-controls="jm-settings"]:visible').first().click()
  await field('scene').fill('')
  await field('budget').fill('2.34')
  await field('speed').fill('6.1')
  await field('credit-budget').fill('824')
  await react.keyboard.press('Escape')
  if (!(await react.getByTestId('narration-model-select').isVisible()))
    await react.locator('button[aria-controls="jm-model"]:visible').first().click()
  await react.getByTestId('narration-model-select').selectOption('video-async')
  await react.getByTestId('model-param-prompt').fill('新版模型白帆')
  await react.getByTestId('model-param-durationSec').fill('7')
  await react.keyboard.press('Escape')
  const updated = react.waitForResponse(task)
  await field('save').click()
  const result = await updated
  assert.equal(result.status(), 200)
  await expect(field('version')).toHaveText('v4')
}
async function verifyWrites(page: Page, library: string, writes: unknown[]) {
  await page.reload()
  await expect(page.locator('#script')).toHaveValue('新版海岸，白帆远去。')
  await expect(page.locator('#scene')).toHaveValue('')
  await expect(page.locator('#model')).toHaveValue('video-async')
  await expect(page.locator('#library')).toHaveValue(library)
  await expect(page.locator('#cap')).toHaveValue('2.34')
  await expect(page.locator('#credits')).toHaveValue('824')
  await expect(page.locator('#speed')).toHaveValue('6.1')
  await page.locator('#name').fill('海岸终稿')
  await page.locator('#save').click()
  await expect(page.locator('#status')).toHaveText('v5')
  assert.equal(writes.length, 3)
  assert.deepEqual(
    writes.map((entry) => asRecord(entry)?.expectedVersion),
    [2, 3, 4],
  )
  for (const entry of writes.slice(1)) {
    const body = asRecord(entry)
    assert.ok(body)
    assert.equal(body.scene, '')
    assert.equal(body.script, '新版海岸，白帆远去。')
    assert.equal(body.speed, 6.1)
    assert.equal(body.credit_budget, 824)
    assert.deepEqual(body.budget_cny, { currency: 'CNY', amount: '2.340000' })
    assert.equal(body.budget, undefined)
    assert.equal(body.modelProfileKey, 'video-async')
    assert.equal(asRecord(body.modelParameters)?.prompt, '新版模型白帆')
    assert.equal(asRecord(body.modelParameters)?.durationSec, 7)
  }
  console.log('保存请求', writes)
}
async function exportDraft(page: Page) {
  await page.locator('#t-tools').click()
  const downloaded = page.waitForEvent('download')
  await page.locator('#export').click()
  const file = await downloaded
  await file.saveAs('.cache/jm-home/export.json')
  const exported = asRecord(JSON.parse(await readFile(await file.path(), 'utf8')))
  assert.ok(exported)
  assert.equal(exported.task_version, 5)
  assert.equal(exported.script, '新版海岸，白帆远去。')
  assert.equal(exported.scene, '')
  assert.equal(exported.speed, 6.1)
  assert.equal(exported.task_name, '海岸终稿')
  assert.deepEqual(exported.budget_cny, { currency: 'CNY', amount: '2.340000' })
  const media = asRecord(exported.media)
  assert.equal(asRecord(media?.person)?.file_name, '人物参考.mp4')
  assert.equal(asRecord(media?.voice)?.file_name, '音色参考.mp3')
  return exported
}
async function verifyMediaAndBudget(page: Page, library: string, writes: unknown[]) {
  await page.route('**/jm/library', async (route) => {
    const data = asRecord(await (await route.fetch()).json())
    assert.ok(data && Array.isArray(data.libraries))
    const libraries: unknown[] = data.libraries
    const item = libraries.map(asRecord).find((row) => row?.id === library)
    const pair = asRecord(item?.media)
    assert.ok(item && pair)
    item.assetRevision = 3
    pair.person = { ...asRecord(pair.person), fileName: '新版人物.mp4' }
    pair.voice = { ...asRecord(pair.voice), fileName: '新版音色.mp3' }
    await route.fulfill({ json: data })
  })
  await page.reload()
  await page.getByRole('button', { name: /海岸终稿/u }).click()
  await page.locator('#t-cast').click()
  await expect(page.locator('#materials')).toContainText('已套用 人物参考.mp4 · 音色参考.mp3')
  await expect(page.locator('#materials')).toContainText('待套用 新版人物.mp4 · 新版音色.mp3')
  await page.screenshot({ path: '.cache/jm-home/reopen.png', animations: 'disabled' })
  await page.route(task, async (route) => {
    const data = asRecord(await (await route.fetch()).json())
    const original = asRecord(data?.task)
    assert.ok(original)
    original.budget = 99000000
    original.credit_budget = null
    await route.fulfill({ json: data })
  })
  await page.reload()
  await expect(page.locator('#name')).toHaveValue('海岸终稿')
  await page.locator('#t-cast').click()
  await expect(page.locator('#cap')).toHaveValue('')
  await expect(page.locator('#credits')).toHaveValue('')
  await page.locator('#save').click()
  await expect(page.locator('#cap')).toBeFocused()
  assert.equal(writes.length, 3)
  await page.unroute(task)
  await page.unroute('**/jm/library')
}
export async function verifyRoundTrip({
  page,
  context,
  url,
}: {
  page: Page
  context: BrowserContext
  url: string
}) {
  const react = await context.newPage()
  react.setDefaultTimeout(10000)
  const writes: unknown[] = []
  let submissions = 0
  context.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/generation/submit')) submissions++
    if (request.method() === 'PUT' && /\/jm\/tasks\/[^/]+$/u.test(request.url())) {
      writes.push(request.postDataJSON())
    }
  })
  const library = await editStandalone(page, url)
  await editReact(react, url, library)
  await verifyWrites(page, library, writes)
  const exported = await exportDraft(page)
  await verifyMediaAndBudget(page, library, writes)
  await page.reload()
  await expect(page.locator('#name')).toHaveValue('海岸终稿')
  await page.locator('#generate').click()
  const confirm = page.getByRole('button', { name: '确认提交第 1 段' })
  await expect(confirm).toBeVisible()
  const submitted = page.waitForResponse('**/generation/submit')
  await confirm.click()
  const receipt = await submitted
  assert.equal(receipt.status(), 200)
  const attempt = asRecord(asRecord(await receipt.json())?.attempt)
  assert.ok(attempt && Array.isArray(exported.planned_segments))
  const segment = asRecord(exported.planned_segments[0])
  assert.ok(segment)
  const parameters = asRecord(attempt.parameters)
  assert.ok(parameters)
  assert.equal(attempt.profileKey, 'video-async')
  assert.equal(parameters.durationSec, segment.duration)
  assert.equal(parameters.prompt, segment.prompt)
  assert.match(String(parameters.prompt), /新版海岸，白帆远去。/u)
  assert.equal(submissions, 1)
  assert.equal(writes.length, 3)
  console.log('合成提交', submissions, attempt.profileKey, attempt.status, parameters.durationSec)
}
