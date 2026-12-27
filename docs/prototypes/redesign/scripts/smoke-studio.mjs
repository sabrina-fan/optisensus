import { chromium } from '@playwright/test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const out = path.resolve(root, '.cache/evidence/screens')
fs.mkdirSync(out, { recursive: true })
const url = (file, hash = '') => pathToFileURL(path.resolve(root, file)).href + hash

const cases = [
  ['cy', '#home', 'cy-home'],
  ['cy', '#cy-0', 'cy-0'],
  ['cy', '#cy-1', 'cy-1'],
  ['cy', '#cy-2', 'cy-2'],
  ['cy', '#cy-book', 'cy-book'],
  ['cy', '#cy-edit', 'cy-edit'],
  ['cy', '#cy-frame', 'cy-frame'],
  ['jm', '', 'jm'],
]

const browser = await chromium.launch()
const errors = []
for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, offline: true })
    await ctx.addInitScript((t) => {
      try {
        localStorage.setItem('optisensus-theme', t)
      } catch {
        /* ignore */
      }
    }, theme)
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(`[${theme}-${width}] ${e.message}`))
    for (const [file, hash, name] of cases) {
      await page.goto(url(file + '.html', hash))
      await page.waitForTimeout(750)
      const info = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        h: document.documentElement.scrollHeight,
      }))
      if (info.sw > info.cw) errors.push(`OVERFLOW ${theme} ${width} ${name}: ${info.sw} > ${info.cw}`)
      await page.screenshot({ path: path.join(out, `studio-${theme}-${width}-${name}.png`) })
    }
    await ctx.close()
  }
}
console.log('errors', errors.length, errors.slice(0, 6).join(' | '))
await browser.close()
if (errors.length) process.exitCode = 1
