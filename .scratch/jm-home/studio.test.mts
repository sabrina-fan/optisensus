import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import { test, type TestContext } from 'node:test'
import { chromium, expect } from '@playwright/test'
import { asRecord } from '../../apps/web/lib/identity-client.ts'

function barrier() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function openPreview(t: TestContext) {
  const child = spawn(process.execPath, ['.scratch/jm-home/preview.mts'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 170000,
  })
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill()
    await closed
  })
  let url = ''
  for await (const line of createInterface({ input: child.stdout })) {
    if (/^http:\/\/127\.0\.0\.1:\d+\/studio\.html$/u.test(line)) {
      url = line
      break
    }
  }
  assert.ok(url, '合成预览未启动')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 900 },
  })
  await context.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  return { page, context, url }
}

test('JM-001 新稿创建键区分同文另建、断回执重试和改稿', { timeout: 180000 }, async (t) => {
  const { page, url } = await openPreview(t)
  const keys: string[] = []
  const name = page.locator('#name')
  const script = page.locator('#script')
  const text = '海风吹过蓝色码头。'
  const retry = page.getByRole('button', { name: '重新核验' })
  let replay: unknown
  await page.route('**/jm/tasks', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.continue()
    const key = asRecord(request.postDataJSON())?.idempotencyKey
    assert.ok(typeof key === 'string' && key.length >= 16)
    keys.push(key)
    if (replay) return route.fulfill({ json: replay })
    await route.abort('timedout')
  })
  async function newDraft() {
    await page.locator('#new').click()
    await expect(name).toHaveValue('')
    await name.fill('海岸试稿')
    await script.fill(text)
    await page.locator('#t-cast').click()
    await page.locator('#scene').fill('蓝色港湾')
    await page.locator('#cap').fill('1.23')
    await page.locator('#t-copy').click()
  }
  async function attempt() {
    const count = keys.length
    await page.locator('#save').click()
    await expect(page.locator('#app')).not.toHaveAttribute('inert', '')
    await expect(page.locator('#toast')).toContainText('重试')
    assert.equal(keys.length, count + 1)
    return keys[count]
  }
  const current = page.waitForResponse('**/jm/tasks/*')
  await page.goto(url)
  await expect(name).toHaveValue('沙丘之上')
  const receipt: unknown = await (await current).json()
  await newDraft()
  const first = await attempt()
  assert.equal(await attempt(), first)
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.locator('#new').click()
  await expect(script).toHaveValue(text)
  page.once('dialog', (dialog) => dialog.accept())
  await newDraft()
  const second = await attempt()
  assert.notEqual(second, first)
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await expect(name).toHaveValue('海岸试稿')
  await expect(script).toHaveValue(text)
  await expect(page.locator('#toast')).toContainText('已恢复上次提交的新稿')
  await expect(page.locator('#scene')).toHaveValue('蓝色港湾')
  await expect(page.locator('#cap')).toHaveValue('1.23')
  assert.equal(keys.length, 3)
  await page.screenshot({ path: '.cache/jm-home/create-recovery.png', animations: 'disabled' })
  assert.equal(await attempt(), second)
  await script.fill('改稿后，渡船驶离码头。')
  const edited = await attempt()
  assert.notEqual(edited, second)
  await script.fill(text)
  assert.equal(await attempt(), second)
  await page.route('**/api/workbench', (route) =>
    route.fulfill({ json: { status: 'ok', user: { id: 'other-account' } } }),
  )
  await page.locator('#save').click()
  await expect(page.locator('#app')).toHaveCount(0)
  await expect(retry).toBeVisible()
  assert.equal(keys.length, 6)
  await page.route('**/studio-context', async (route) => {
    const project = asRecord(await (await route.fetch()).json())
    assert.ok(project)
    const actor = createHash('sha256').update('other-account').digest('hex')
    await route.fulfill({ json: { ...project, actor } })
  })
  await retry.click()
  await expect(name).toHaveValue('沙丘之上')
  await newDraft()
  assert.notEqual(await attempt(), second)
  await page.unroute('**/studio-context')
  await page.unroute('**/api/workbench')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(retry).toBeVisible()
  await retry.click()
  await expect(name).toHaveValue('海岸试稿')
  // 用本轮预览的已保存任务模拟补回的最新回执，只验前端接收和清理。
  replay = receipt
  await page.locator('#save').click()
  await expect(page.locator('#toast')).toHaveText('已保存口播任务')
  assert.equal(keys.length, 8)
  assert.equal(keys[7], second)
  await page.reload()
  await expect(name).toHaveValue('沙丘之上')
  replay = undefined
  await newDraft()
  assert.notEqual(await attempt(), second)
  console.log(
    '创建请求的键分组',
    keys.map((key) => keys.indexOf(key) + 1),
  )
})

test('JM-001 生成确认框完整展示分镜优先规则', { timeout: 180000 }, async (t) => {
  const { page, url } = await openPreview(t)
  const writes: string[] = []
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method())
  })
  await page.goto(url)
  await expect(page.locator('#name')).toHaveValue('沙丘之上')
  for (const [width, height] of [
    [1440, 900],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.locator('#generate').click()
    const dialog = page.getByRole('dialog')
    const hint = dialog.getByText('生成时采用已保存分镜的时长和提示词，模型参数不会覆盖这两项。', {
      exact: true,
    })
    await expect(hint).toBeVisible()
    await expect(hint).toBeInViewport({ ratio: 1 })
    await expect(dialog).toContainText('5 秒')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    assert.ok(
      await hint.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth),
    )
    await page.screenshot({ path: `.cache/jm-home/notice-${width}.png`, animations: 'disabled' })
    await page.locator('#close').click()
  }
  assert.deepEqual(writes, [])
})

test('JM-001 / SH-001 独立口播页使用当前项目权限', { timeout: 180000 }, async (t) => {
  const { page, context, url } = await openPreview(t)
  const errors: string[] = []
  const writes: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method())) {
      writes.push(request.method() + ' ' + new URL(request.url()).pathname.split('/').at(-1))
    }
  })
  const scope = '**/workbenches/jm/projects'
  const name = page.locator('#name')
  const retry = page.getByRole('button', { name: '重新核验' })
  async function ready() {
    await expect(name).toHaveValue('沙丘之上')
    await expect(page.locator('#app')).not.toHaveAttribute('inert', '')
    await expect(name).toBeVisible()
  }
  async function blocked() {
    await expect(retry).toBeVisible()
    await expect(page.locator('#app')).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('沙丘之上')
    await page.keyboard.press('Control+s')
  }
  async function recover(path: string) {
    await page.unroute(path)
    await retry.click()
    await ready()
  }

  await page.goto(url)
  await ready()
  await page.locator('#new').click()
  await name.fill('合成权限测试')
  await page.locator('#script').fill('海风吹过沙丘。')
  await page.locator('#save').click()
  await expect(page.locator('#tasks')).toContainText('合成权限测试')
  assert.deepEqual(writes, ['POST tasks'])
  await page.reload()
  await ready()
  await expect(page.locator('#tasks')).toContainText('合成权限测试')
  await page.screenshot({ path: '.cache/jm-home/allowed.png' })

  await page.route(scope, (route) => route.fulfill({ status: 403 }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await blocked()
  await page.screenshot({ path: '.cache/jm-home/denied.png' })
  await recover(scope)

  await page.route(scope, async (route) => {
    const response = await route.fetch()
    const detail = asRecord(await response.json())
    assert.ok(detail)
    await route.fulfill({ json: { ...detail, role: 'viewer', canWrite: false } })
  })
  await name.fill('禁止写入')
  await page.locator('#save').click()
  await blocked()
  await recover(scope)
  await expect(page.locator('#tasks')).not.toContainText('禁止写入')

  await page.route(scope, (route) => route.abort())
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await blocked()
  await recover(scope)

  const session = '**/api/workbench'
  const arrived = barrier()
  const resume = barrier()
  const late = '**/jm/tasks/*'
  await page.route(late, async (route) => {
    const response = await route.fetch()
    arrived.resolve()
    await resume.promise
    await route.fulfill({ response })
  })
  await page.getByRole('button', { name: /黄昏漫游/u }).click()
  await arrived.promise
  await page.route(session, (route) =>
    route.fulfill({ json: { status: 'ok', user: { id: 'other-account' } } }),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await blocked()
  const delivered = page.waitForResponse(late)
  resume.resolve()
  await delivered
  await page.unroute(late)
  await blocked()
  await recover(session)

  assert.deepEqual(writes, ['POST tasks'])
  await page.getByRole('button', { name: /双色试片/u }).click()
  await expect(name).toHaveValue('双色试片 · 已合成')
  await page.locator('#download').click()
  await page.getByRole('button', { name: '预览', exact: true }).first().click()
  const video = page.locator('video')
  await expect(video).toHaveAttribute('src', /^blob:/u)
  const media = await video.getAttribute('src')
  assert.ok(media)
  const probe = await context.newPage()
  await probe.goto(new URL('/connected.css', url).href)
  const readable = () =>
    probe.evaluate(async (url) => {
      try {
        return (await fetch(url)).ok
      } catch {
        return false
      }
    }, media)
  assert.equal(await readable(), true)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await blocked()
  await expect(video).toHaveCount(0)
  assert.equal(await readable(), false)
  await probe.close()
  await page.route('**/studio-context', async (route) => {
    const response = await route.fetch()
    const project = asRecord(await response.json())
    assert.ok(project)
    await route.fulfill({ json: { ...project, projectId: 'unknown' } })
  })
  await retry.click()
  await blocked()
  assert.deepEqual(writes, ['POST tasks', 'POST read-grants'])
  assert.deepEqual(errors, [])
})

test('JM-001 双入口重开旧稿、编辑与导出', { timeout: 180000 }, async (t) => {
  const { page, context, url } = await openPreview(t)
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
  const field = (name: string) => react.getByTestId('narration-task-' + name)
  const task = '**/jm/tasks/*'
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
  await page.route('**/jm/library', async (route) => {
    const data = asRecord(await (await route.fetch()).json())
    assert.ok(data && Array.isArray(data.libraries))
    const item = data.libraries.map(asRecord).find((row) => row?.id === library)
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
})
