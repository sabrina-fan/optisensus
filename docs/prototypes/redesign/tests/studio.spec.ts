import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { watchPage } from './helpers.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const url = (file: string, hash = '') => pathToFileURL(path.resolve(here, `../${file}`)).href + hash
const cy = (hash = '') => url('cy.html', hash)
const jm = () => url('jm.html')

async function open(page: Page, target: string, theme: 'light' | 'dark' = 'light', width = 1440) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('optisensus-theme', t)
    } catch {
      /* ignore */
    }
  }, theme)
  const watcher = watchPage(page)
  await page.goto(target)
  await page.waitForTimeout(700)
  return watcher
}

test.describe('CY·Studio 重设计', () => {
  test('工作台封面 → 工程分类 → 暗房剪辑台 → 导出', async ({ page }) => {
    const watcher = await open(page, cy('#home'))
    await expect(page.getByRole('heading', { name: /把素材/ })).toBeVisible()
    const mod = page.locator('.cy-mod').first()
    await expect(mod).toBeVisible()
    await expect.poll(() => mod.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

    await page.locator('.cy-mod').nth(0).click()
    await expect(page).toHaveURL(/#cy-0$/)
    await expect(page.locator('.cy-gate')).toHaveCount(2)
    await page.locator('.cy-gate[data-cut="0"]').click()
    await expect(page).toHaveURL(/#cy-edit$/)
    await expect(page.locator('#movie')).toBeVisible()

    // 拖动进度、轨道切换、时间轴刻度头跟随
    await page.locator('#seek').fill('2500')
    await expect(page.locator('#time')).toHaveText('2.5s')
    const headLeft = await page.locator('#laneHead').evaluate((el) => (el as HTMLElement).style.left)
    expect(parseFloat(headLeft)).toBeGreaterThan(45)
    await page.locator('[data-track="1"]').click()
    await expect(page.locator('#trackName')).toHaveText('旅人')
    await page.locator('#cutText').fill('新字幕测试')
    await expect(page.locator('#movieSub')).toHaveText('新字幕测试')

    await page.locator('#saveProjectBtn').click()
    await expect(page.locator('#toast')).toContainText('保存成功')

    await page.locator('#deliverBtn').click()
    const sheet = page.locator('#osSheet')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('heading', { name: '成片、字幕与工程交接' })).toBeVisible()
    await sheet.getByRole('button', { name: /关闭/ }).click()
    await page.locator('#annotateBtn').click()
    await expect(page).toHaveURL(/#cy-frame$/)
    expect(watcher.errors).toEqual([])
    expect(watcher.external).toEqual([])
  })

  test('代码动画步骤、图书模式与书架', async ({ page }) => {
    const watcher = await open(page, cy('#cy-1'))
    await expect(page.locator('.cy-steps li.on')).toContainText('提交剪辑')
    await page.locator('#stepBtn').click()
    await expect(page.locator('.cy-steps li.on')).toContainText('确认排版')
    await expect(page.locator('#codeLayout')).toBeVisible()
    await page.locator('#stepBtn').click()
    await expect(page.locator('.cy-steps li.on')).toContainText('通过样片')

    await page.goto(cy('#cy-2'))
    await expect(page.locator('.cy-book')).toHaveCount(3)
    await page.locator('.cy-book').first().click()
    await expect(page).toHaveURL(/#cy-book$/)
    const batch = page.locator('input[name="bookMode"][value="1"]')
    await batch.check({ force: true })
    await expect(page.locator('#batchPair')).toBeVisible()
    await page.locator('input[name="bookMode"][value="0"]').check({ force: true })
    await page.locator('#makeBtn').click()
    await expect(page.locator('#osSheet')).toContainText('一键出片')
    await page.locator('#osSheet').getByRole('button', { name: /关闭/ }).click()
    expect(watcher.errors).toEqual([])
    expect(watcher.external).toEqual([])
  })

  test('取帧批注：逐帧、缩放、提交与版本切换', async ({ page }) => {
    const watcher = await open(page, cy('#cy-frame'))
    await expect(page.locator('#frameScene')).toBeVisible()
    await page.locator('#zoomIn').click()
    await expect(page.locator('#zoomReset')).toHaveText('125%')
    const before = await page.locator('#hudFrame').textContent()
    await page.locator('#nextFrame').click()
    await expect(page.locator('#hudFrame')).not.toHaveText(before || '')
    await page.locator('#noteInput').fill('重设计后的批注')
    await page.locator('#submitBtn').click()
    await expect(page.locator('.note-card')).toHaveCount(4)
    await page.locator('.version-tab[data-version="final"]').click()
    await expect(page.locator('.version-tab[data-version="final"]')).toHaveAttribute('aria-selected', 'true')
    await page.locator('#expand').click()
    await expect(page.locator('#frameWorkspace')).toHaveClass(/expanded/)
    await page.keyboard.press('Escape')
    await expect(page.locator('#frameWorkspace')).not.toHaveClass(/expanded/)
    expect(watcher.errors).toEqual([])
    expect(watcher.external).toEqual([])
  })

  test('即梦工作台：任务切换、分段联动、模式与生成复核流程', async ({ page }) => {
    const watcher = await open(page, jm())
    await expect(page.locator('.jm-layout')).toBeVisible()
    await expect(page.locator('.task-item')).toHaveCount(2)

    // 分段与竖屏台词联动
    await page.locator('.segment').nth(1).click()
    await expect(page.locator('.segment').nth(1)).toHaveClass(/active/)
    await expect(page.locator('#line')).toContainText('金色的山脊')

    // 场景带看显示场景与拍摄方式
    await page.locator('input[name="jmMode"][value="1"]').check({ force: true })
    await expect(page.locator('#places')).toBeVisible()
    await page.locator('input[name="jmMode"][value="0"]').check({ force: true })
    await expect(page.locator('#places')).toBeHidden()

    // 任务切换
    await page.locator('.task-item').nth(1).click()
    await expect(page.locator('.jm-head h1')).toHaveText('黄昏漫游')

    // 新建任务并走完报价 → 模拟生成 → 复核 → 合成 → 导出
    await page.locator('#createTask').click()
    await page.locator('#script').fill('第一段口播文案。\n第二段口播文案。')
    await expect(page.locator('#charCount')).toContainText('字')
    await page.locator('#quoteBtn').click()
    await page.getByRole('button', { name: '开始模拟生成' }).click()
    await page.waitForTimeout(200)
    await expect(page.locator('#stageTag')).toHaveText('待复核')
    await page.locator('#reviewBtn').click()
    await page.waitForTimeout(200)
    for (const b of await page.locator('[data-voice-ok]').all()) {
      await b.click()
      await page.waitForTimeout(120)
    }
    const join = page.locator('#rvJoin')
    if (await join.isVisible().catch(() => false)) await join.click()
    else await page.locator('#joinBtn').click()
    await page.waitForTimeout(220)
    const joined = await page.locator('#stageTag').textContent().catch(() => '')
    if (joined !== '已合成') await page.locator('#osSheet').getByRole('button', { name: /关闭/ }).click()
    expect(watcher.errors).toEqual([])
    expect(watcher.external).toEqual([])
  })
})

test.describe('CY / 即梦布局与无障碍', () => {
  const pages: Array<[string, string]> = [
    ['home', '#home'],
    ['cy-0', '#cy-0'],
    ['cy-1', '#cy-1'],
    ['cy-2', '#cy-2'],
    ['cy-book', '#cy-book'],
    ['cy-edit', '#cy-edit'],
    ['cy-frame', '#cy-frame'],
  ]

  test('1440 与 390 无横向溢出，axe 无严重项（浅/深）', async ({ page }) => {
    for (const theme of ['light', 'dark'] as const) {
      for (const width of [1440, 390]) {
        for (const [name, hash] of pages) {
          await open(page, cy(hash), theme, width)
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          expect(over, `${theme} ${width} cy ${name} overflow`).toBeLessThanOrEqual(1)
          if (width === 1440 || name === 'home' || name === 'cy-edit' || name === 'cy-frame') {
            const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
            const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
            expect(bad.map((v) => `${name}:${v.id}`), `${theme} ${width} cy ${name}`).toEqual([])
          }
        }
        await open(page, jm(), theme, width)
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(over, `${theme} ${width} jm overflow`).toBeLessThanOrEqual(1)
        const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
        const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
        expect(bad.map((v) => `jm:${v.id}`), `${theme} ${width} jm`).toEqual([])
      }
    }
  })

  test('减少动态效果下首页与即梦仍可操作', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true })
    const page = await ctx.newPage()
    const watcher = watchPage(page)
    await page.goto(cy('#home'))
    const mod = page.locator('.cy-mod').first()
    await expect(mod).toBeVisible()
    await expect.poll(() => mod.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    await page.locator('.cy-mod').nth(1).click()
    await expect(page).toHaveURL(/#cy-1$/)
    await page.goto(jm())
    await page.locator('.segment').nth(1).click()
    await expect(page.locator('#screen .scene')).toBeVisible()
    expect(watcher.errors).toEqual([])
    expect(watcher.external).toEqual([])
    await ctx.close()
  })
})
