import { chromium } from '@playwright/test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const url = (file, hash = '') => pathToFileURL(path.resolve(root, file)).href + hash

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true })
const page = await ctx.newPage()
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`) })
page.on('request', (r) => { const u = r.url(); if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) errors.push(`[external] ${u}`) })

const step = async (name, fn) => {
  const before = errors.length
  try {
    await fn()
    await page.waitForTimeout(120)
    console.log((errors.length > before ? 'FAIL ' : 'ok   ') + name + (errors.length > before ? ' :: ' + errors.slice(before).join(' | ') : ''))
  } catch (e) {
    errors.push(name + ' :: ' + e.message.split('\n')[0])
    console.log('ERR  ' + errors.at(-1))
  }
}

// ── workspace
await step('ws login → home (creator)', async () => {
  await page.goto(url('workspace.html', '#login'))
  await page.locator('#enter').click()
  await page.waitForFunction(() => location.hash === '#home')
  const h = await page.locator('h1').first().textContent()
  if (!h.includes('创作空间')) throw new Error('home not shown: ' + h)
})
await step('ws home tile → cy', async () => {
  await page.locator('.home-tile').nth(1).click()
  await page.waitForURL(/#cy-1|cy\.html/)
  await page.goto(url('workspace.html', '#home'))
})
await step('ws forgot → waiting', async () => {
  await page.goto(url('ic.html', '#account'))
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.getByRole('button', { name: /忘记密码/ }).click()
  await page.getByRole('button', { name: '提交申请' }).click()
  await page.waitForFunction(() => location.hash === '#waiting')
  await page.getByRole('button', { name: '返回登录' }).click()
})
await step('ws admin login → review reset', async () => {
  await page.waitForURL(/#login$/)
  await page.getByRole('radio', { name: '管理员体验' }).check()
  await page.locator('#enter').click()
  await page.getByRole('link', { name: '管理后台', exact: true }).click()
  await page.getByRole('button', { name: '通过', exact: true }).click()
  await page.getByText('已通过', { exact: true }).waitFor()
  await page.getByRole('button', { name: /成员与权限/ }).click()
  await page.getByRole('button', { name: '调整角色' }).first().click()
})
await step('ws admin sections', async () => {
  for (const n of ['模型配置', '用量统计', '技能管理', '操作日志', '空间设置', '积分日志', 'AI 调用日志']) {
    await page.getByRole('button', { name: new RegExp(n) }).click()
  }
})

// ── ic
await step('ic gallery + new board → canvas blank', async () => {
  await page.goto(url('ic.html', '#gallery'))
  await page.getByRole('button', { name: '新建画布' }).click()
  await page.waitForURL(/index\.html/)
  await page.waitForTimeout(400)
})
await step('ic image generate preview', async () => {
  await page.goto(url('ic.html', '#image'))
  await page.getByRole('button', { name: /生成预览/ }).click()
  await page.waitForTimeout(200)
  await page.locator('#osSheet').getByRole('button', { name: /关闭/ }).click()
})
await step('ic script → create canvas with nodes', async () => {
  await page.goto(url('ic.html', '#script'))
  await page.getByRole('button', { name: /载入四条文案/ }).click()
  await page.getByRole('button', { name: '创建画布' }).click()
  await page.waitForURL(/index\.html/)
  await page.waitForTimeout(500)
  const n = await page.locator('article.node').count()
  if (n < 3) throw new Error('nodes after script board: ' + n)
})
await step('ic director drag + wheel', async () => {
  await page.goto(url('ic.html', '#director'))
  const box = await page.locator('#stage3d').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 20, { steps: 5 })
  await page.mouse.up()
  await page.mouse.wheel(0, -120)
  await page.waitForTimeout(150)
})
await step('ic flows batch', async () => {
  await page.goto(url('ic.html', '#flows'))
  await page.getByRole('button', { name: /运行|批量|开始/ }).first().click()
})

// ── cy
await step('cy edit play/save/deliver', async () => {
  await page.goto(url('cy.html', '#cy-edit'))
  await page.getByRole('button', { name: '保存工程' }).click()
  await page.getByRole('button', { name: '导出成片' }).click()
  await page.locator('#osSheet').getByRole('button', { name: /关闭/ }).click()
})
await step('cy frame annotate + zoom + keys', async () => {
  await page.goto(url('cy.html', '#cy-frame'))
  await page.locator('#zoomIn').click()
  await page.keyboard.press('ArrowRight')
  await page.locator('#noteInput').fill('测试批注')
  await page.locator('#submitBtn').click()
  const n = await page.locator('.note-card').count()
  if (n !== 4) throw new Error('notes: ' + n)
  await page.keyboard.press('Escape')
  await page.locator('.version-tab[data-version="final"]').click()
})
await step('cy book make', async () => {
  await page.goto(url('cy.html', '#cy-book'))
  await page.getByRole('button', { name: '开始制作' }).click()
  await page.waitForTimeout(200)
  await page.locator('#osSheet').getByRole('button', { name: /关闭/ }).click()
})
await step('cy book batch mode', async () => {
  await page.locator('input[name="bookMode"][value="1"]').check({ force: true })
  await page.waitForTimeout(150)
  await page.getByRole('button', { name: '开始制作' }).click()
  await page.waitForTimeout(200)
  await page.locator('#osSheet').getByRole('button', { name: /关闭/ }).click()
})
await step('cy-1 code steps', async () => {
  await page.goto(url('cy.html', '#cy-1'))
  for (let i = 0; i < 2; i++) {
    await page.locator('#stepBtn').click()
    await page.waitForTimeout(100)
  }
})

// ── jm
await step('jm edit + quote + run', async () => {
  await page.goto(url('jm.html'))
  await page.locator('#script').fill('第一段口播文案。\n第二段口播文案。')
  await page.getByRole('button', { name: '检查素材与报价' }).click()
  await page.getByRole('button', { name: '开始模拟生成' }).click()
  await page.waitForTimeout(200)
  const tag = await page.locator('#stageTag').textContent()
  if (tag !== '待复核') throw new Error('stage: ' + tag)
})
await step('jm review + confirm + join + export', async () => {
  await page.getByRole('button', { name: '复核片段' }).click()
  await page.waitForTimeout(200)
  for (const b of await page.locator('[data-voice-ok]').all()) {
    await b.click()
    await page.waitForTimeout(150)
  }
  await page.locator('#rvJoin').click().catch(async () => {
    await page.getByRole('button', { name: '合成已有片段' }).click()
  })
  await page.waitForTimeout(300)
  const t = await page.locator('#osSheet h2').textContent().catch(() => '')
  console.log('   export sheet:', t)
})
await step('jm interrupt + recovery', async () => {
  await page.goto(url('jm.html'))
  await page.getByRole('button', { name: '检查素材与报价' }).click()
  await page.getByRole('button', { name: '模拟提交中断' }).click()
  await page.waitForTimeout(250)
  await page.locator('#matchRun').selectOption('唯一匹配')
  await page.locator('#resumeRemain').click()
  await page.waitForTimeout(250)
})
await step('jm trash + restore', async () => {
  await page.goto(url('jm.html'))
  await page.getByRole('button', { name: '移入回收站' }).click()
  await page.getByRole('button', { name: '确认移入' }).click()
  await page.waitForTimeout(150)
  await page.locator('#trashBtn').click()
  await page.locator('[data-restore-task]').first().click()
  await page.waitForTimeout(150)
})

console.log('TOTAL ERRORS', errors.length)
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
await browser.close()
