import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const url = (file, hash = '') => pathToFileURL(path.resolve(root, file)).href + hash

const pages = [
  ['cy.html', '#home', 'cy-home'],
  ['cy.html', '#cy-0', 'cy-0'],
  ['cy.html', '#cy-1', 'cy-1'],
  ['cy.html', '#cy-2', 'cy-2'],
  ['cy.html', '#cy-book', 'cy-book'],
  ['cy.html', '#cy-edit', 'cy-edit'],
  ['cy.html', '#cy-frame', 'cy-frame'],
  ['jm.html', '', 'jm'],
]

const browser = await chromium.launch()
let total = 0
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
    for (const [file, hash, name] of pages) {
      await page.goto(url(file, hash))
      await page.waitForTimeout(650)
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      if (bad.length) {
        total += bad.length
        console.log(`${theme} ${width} ${name}: ` + bad.map((v) => `${v.id}(${v.nodes.length}) ${v.nodes[0].target.join(' ')}`).join(' | '))
      }
    }
    await ctx.close()
  }
}
console.log('serious/critical total', total)
await browser.close()
if (total) process.exitCode = 1
