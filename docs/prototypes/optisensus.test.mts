import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, expect, type Browser, type Page } from '@playwright/test'

const prototype = new URL('./optisensus.html', import.meta.url)
const sample = fileURLToPath(new URL('../../apps/web/public/ic-013/fixtures/cuts.mp4', import.meta.url))
let browser: Browser
before(async () => {
  browser = await chromium.launch({ timeout: 10000 })
})
after(async () => browser?.close())

async function open(page: Page, route: string) {
  await page.goto(prototype.href)
  await page.locator('#access .cta').click()
  await page.waitForURL('**#home')
  await page.goto(prototype.href + '#' + route)
}

function scenario(title: string, route: string, check: (page: Page) => Promise<void>) {
  test(title, { timeout: 30000 }, async () => {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await open(page, route)
      await check(page)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
}

function controls(page: Page) {
  const sheet = page.locator('#sheet')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const action = (name: string) => sheet.getByRole('button', { name, exact: true }).click()
  return { sheet, click, action }
}

scenario('IC-016 断网刷新后恢复同一笔任务', 'ic-depth', async (page) => {
  const { sheet, click, action } = controls(page)
  await page.locator('#depthScenario').selectOption('中途断网')
  await click('开始捕捉')
  await expect(sheet).toContainText('查询原任务')
  const receipt = await sheet.innerText()
  await page.reload()
  await open(page, 'ic-depth')
  await click('任务进度')
  assert.equal(await sheet.innerText(), receipt)
  await action('查询原任务')
  await expect(sheet).toContainText('捕捉完成')
})

scenario('IC-006 工作流恢复完成、取消和等待状态', 'ic-flows', async (page) => {
  const { sheet, click, action } = controls(page)
  await click('批量执行')
  await action('运行模拟')
  await sheet.getByText('查单', { exact: true }).first().click()
  await sheet.getByText('取消', { exact: true }).first().click()
  const state = await sheet.innerText()
  await page.reload()
  await open(page, 'ic-flows')
  await click('任务记录')
  assert.equal(await sheet.innerText(), state)
  await action('回填完成结果')
  await expect(page.locator('#canvas')).toBeVisible()
})

scenario('IC-010 助手失败后重试和撤销保留原画布', 'ic-board', async (page) => {
  const { sheet, click, action } = controls(page)
  const original = page.locator('#canvas')
  await expect(original).toBeVisible()
  const element = await original.elementHandle()
  await click('画布助手')
  await action('查看操作建议')
  await sheet.locator('#failAssistant').check()
  await action('确认创建')
  await expect(sheet).toContainText('原画布和输入已保留')
  await action('重试创建')
  await click('撤销助手创作')
  await action('确认撤销')
  await expect(original).toBeVisible()
  assert.ok(await element.evaluate((node) => node === document.querySelector('#canvas')))
})

scenario('CY-001 旧版草稿不能按新版导出', 'cy-edit', async (page) => {
  const { sheet, click, action } = controls(page)
  await page.locator('#cutText').fill('已确认的新版')
  await click('保存工程')
  await click('历史版本')
  await sheet.getByText('查看', { exact: true }).last().click()
  await action('基于此版编辑')
  await page.locator('#cutText').fill('旧版草稿')
  await click('保存工程')
  await action('保留草稿')
  await click('导出成片')
  await expect(sheet).toContainText('版本冲突')
  await expect(sheet.getByText('工程 ZIP')).toHaveCount(0)
  await action('载入最新版本')
  await expect(page.locator('#cutText')).toHaveValue('已确认的新版')
})

scenario('CY-015 续作保留已完成项，失败和取消的任务没有下载入口', 'cy-book', async (page) => {
  const { sheet, click, action } = controls(page)
  await click('批量出片')
  await click('开始制作')
  await expect(sheet).toContainText('排队中')
  await page.reload()
  await open(page, 'cy-book')
  await click('查看批次')
  await action('继续批次')
  const failed = sheet.locator('.box').filter({ hasText: '旁白 02' })
  await expect(failed).toContainText('模拟失败')
  await expect(failed.getByText('下载样片')).toHaveCount(0)
  await action('取消剩余任务')
  await expect(failed).toContainText('已取消')
  await expect(failed.getByRole('button')).toHaveCount(0)
  await expect(sheet.getByText('下载样片')).toHaveCount(1)
})

scenario('JM-011 待核对时阻止二次提交，唯一匹配才恢复', 'jm', async (page) => {
  const { sheet, click, action } = controls(page)
  await click('检查素材与报价')
  await action('模拟提交中断')
  const order = await sheet.getByText(/模拟任务 /).innerText()
  await action('关闭')
  await click('检查素材与报价')
  await expect(sheet).toContainText(order)
  await expect(sheet.getByText('开始模拟生成')).toHaveCount(0)
  await sheet.locator('#matchRun').selectOption('多个匹配')
  await action('继续剩余片段')
  await expect(sheet).toContainText('无法唯一匹配')
  await sheet.locator('#matchRun').selectOption('唯一匹配')
  await action('继续剩余片段')
  await action('关闭')
  await click('检查素材与报价')
  await expect(sheet).toContainText('已消费 60 ')
})

scenario('JM-012/014 片段切版与历史成片下载使用对应媒体', 'jm', async (page) => {
  const { sheet, click, action } = controls(page)
  await page.locator('#script').fill('第一段')
  await click('复核片段')
  await action('导入已有片段')
  const upload = async () => {
    await sheet.locator('input[type=file]').setInputFiles(sample)
    await action('确认导入')
    await expect(sheet.locator('video')).toBeVisible()
    return sheet.locator('video').getAttribute('src')
  }
  const first = await upload()
  await action('替换片段')
  const second = await upload()
  assert.notEqual(first, second)
  await action('台词与版本')
  await action('版本 1')
  await expect(sheet.locator('video')).toHaveAttribute('src', String(first))
  await action('确认本段')
  await sheet.locator('#reviewNote').fill('试听通过')
  await action('确认本版')
  await action('合成已有片段')
  await action('关闭')
  await click('复核片段')
  await action('台词与版本')
  await action('版本 2')
  await expect(sheet.locator('video')).toHaveAttribute('src', String(second))
  await action('关闭')
  await click('历史与重制')
  await action('历史成片')
  await action('查看此版')
  await expect(sheet.locator('video')).toHaveAttribute('src', String(first))
  const download = page.waitForEvent('download')
  await action('下载第 1 段')
  assert.equal((await download).suggestedFilename(), '片段-1-V1-cuts.mp4')
})
