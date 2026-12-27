/* 生成证据录屏：node scripts/record-evidence.mjs
 * 用本地 Chromium 离线打开 index.html，录制正常动效与减少动态效果两段流程。
 * 仅写入 .cache/evidence/recordings/。 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const url = pathToFileURL(path.join(root, 'index.html')).href
const outDir = path.join(root, '.cache', 'evidence', 'recordings')
fs.mkdirSync(outDir, { recursive: true })

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const VIEWPORT = { width: 1440, height: 900 }

async function drag(page, from, to, steps = 14) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps })
  await page.mouse.up()
}

async function record(name, { reducedMotion = false }, flow) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({
    viewport: VIEWPORT,
    offline: true,
    reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
    recordVideo: { dir: outDir, size: VIEWPORT },
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const tmp = await (async () => {
    await page.goto(url)
    await page.getByRole('group', { name: /镜头预览，视频节点/ }).waitFor()
    await page.waitForTimeout(700)
    await flow(page)
    await page.waitForTimeout(700)
    return page.video()
  })()
  await page.close()
  const target = path.join(outDir, `${name}.webm`)
  await tmp.saveAs(target)
  await ctx.close()
  await browser.close()
  const size = fs.statSync(target).size
  console.log(`saved ${path.relative(root, target)} (${(size / 1024).toFixed(0)} KB) errors=${errors.length}`)
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}

const group = (page, name, kind) => page.getByRole('group', { name: `${name}，${kind}节点`, exact: true })

async function editNodes(page) {
  // 拖动视频节点并撤销
  const vb = await group(page, '镜头预览', '视频').boundingBox()
  await drag(page, { x: vb.x + 140, y: vb.y + 16 }, { x: vb.x + 140 + 60, y: vb.y + 16 + 40 })
  await page.waitForTimeout(420)
  await page.keyboard.press(`${MOD}+z`)
  await page.waitForTimeout(420)

  // 新建文本节点并输入
  await page.getByRole('button', { name: '新建节点', exact: true }).click()
  await page.waitForTimeout(260)
  await page.getByRole('menuitem', { name: '新建文本' }).click()
  await page.waitForTimeout(420)
  const created = group(page, '文本', '文本')
  const ta = created.locator('textarea')
  await ta.click()
  await ta.pressSequentially('海浪退去，留下细碎的银光。', { delay: 55 })
  await page.waitForTimeout(420)

  // 连线：镜头脚本 → 新建文本
  await page.getByRole('button', { name: '连线', exact: true }).click()
  await page.waitForTimeout(220)
  await group(page, '镜头脚本', '文本').click({ position: { x: 120, y: 14 } })
  await page.waitForTimeout(320)
  await page.mouse.move(created ? (await created.boundingBox()).x + 120 : 600, (await created.boundingBox()).y + 14, { steps: 12 })
  await page.waitForTimeout(260)
  await created.click({ position: { x: 120, y: 14 } })
  await page.waitForTimeout(480)

  // 框选两个节点 → 复制 → 粘贴 → 撤销
  await page.getByRole('button', { name: '框选', exact: true }).click()
  const sb = await group(page, '镜头脚本', '文本').boundingBox()
  const cb = await created.boundingBox()
  await drag(
    page,
    { x: Math.min(sb.x, cb.x) - 12, y: Math.min(sb.y, cb.y) - 12 },
    { x: Math.max(sb.x + sb.width, cb.x + cb.width) + 10, y: Math.max(sb.y + sb.height, cb.y + cb.height) + 10 },
    16,
  )
  await page.waitForTimeout(360)
  await tape(page, cb)
  await page.getByRole('button', { name: '框选', exact: true }).click()
  await page.keyboard.press(`${MOD}+c`)
  await page.waitForTimeout(260)
  await page.keyboard.press('Escape')
  await page.keyboard.press(`${MOD}+v`)
  await page.waitForTimeout(520)
  await page.keyboard.press(`${MOD}+z`)
  await page.waitForTimeout(420)
}

async function navigateCanvas(page) {
  // 缩放、平移、适应
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await page.waitForTimeout(420)
  const sf = await page.locator('#surface').boundingBox()
  await page.mouse.move(sf.x + sf.width / 2, sf.y + sf.height / 2)
  await page.mouse.wheel(0, -260)
  await page.waitForTimeout(420)
  await page.keyboard.down('Space')
  await drag(
    page,
    { x: sf.x + sf.width / 2, y: sf.y + sf.height / 2 },
    { x: sf.x + sf.width / 2 + 90, y: sf.y + sf.height / 2 + 40 },
  )
  await page.keyboard.up('Space')
  await page.waitForTimeout(420)
  await page.getByRole('button', { name: '适应', exact: true }).click()
  await page.waitForTimeout(700)
}

async function previewPanels(page) {
  // 左侧面板：展开、切换、收起
  await page.getByRole('button', { name: '画布元素', exact: true }).click()
  const panel = page.getByRole('complementary', { name: '画布面板' })
  await panel.waitFor()
  await page.waitForTimeout(600)
  await panel.getByRole('tab', { name: '资产' }).click()
  await page.waitForTimeout(650)
  await panel.getByRole('tab', { name: '提示词' }).click()
  await page.waitForTimeout(650)
  await panel.getByRole('tab', { name: '元素' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: '收起画布面板', exact: true }).click()
  await page.waitForTimeout(560)

  // 镜头设置：切换运动与时长，预览、暂停、关闭
  await group(page, '镜头预览', '视频').getByRole('button', { name: '镜头设置' }).click()
  const inspector = page.getByRole('complementary', { name: '检查器' })
  await inspector.waitFor()
  await page.waitForTimeout(520)
  await inspector.getByRole('radio', { name: '平稳横移' }).check({ force: true })
  await page.waitForTimeout(420)
  await inspector.getByRole('radio', { name: '8 s' }).check({ force: true })
  await page.waitForTimeout(420)
  await inspector.getByRole('button', { name: '预览动效' }).click()
  await page.waitForTimeout(1800)
  await inspector.getByRole('button', { name: '暂停预览' }).click()
  await page.waitForTimeout(420)
  await page.getByRole('button', { name: '关闭右侧面板' }).click()
  await page.waitForTimeout(520)

  // 画布库
  await page.getByRole('button', { name: '画布库', exact: true }).click()
  await page.waitForTimeout(700)
  await page.locator('#libraryBack').click()
  await page.waitForTimeout(650)
}

await record('canvas-flow', {}, async (page) => {
  await editNodes(page)
  await navigateCanvas(page)
  await previewPanels(page)
})

async function tape(page, box) {
  // 从节点中部划过，让连线的悬停预览可被看见
  await page.mouse.move(box.x + 60, box.y + 60)
  await page.mouse.move(box.x + 240, box.y + 30, { steps: 10 })
}

await record('canvas-reduced-motion', { reducedMotion: true }, async (page) => {
  await page.getByRole('button', { name: '画布元素', exact: true }).click()
  const panel = page.getByRole('complementary', { name: '画布面板' })
  await panel.waitFor()
  await page.waitForTimeout(500)
  await panel.getByRole('button', { name: '新建视频节点' }).click()
  await page.waitForTimeout(500)
  await panel.getByRole('tab', { name: '资产' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: '收起画布面板', exact: true }).click()
  await page.waitForTimeout(500)
  await page.keyboard.press(`${MOD}+z`)
  await page.waitForTimeout(500)
  await group(page, '镜头预览', '视频').getByRole('button', { name: '镜头设置' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: '预览动效' }).click()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: '暂停预览' }).click()
  await page.waitForTimeout(500)
})
