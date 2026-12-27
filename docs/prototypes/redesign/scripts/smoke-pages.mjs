import { chromium } from '@playwright/test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const out = path.resolve(root, 'evidence/screens')
fs.mkdirSync(out, { recursive: true })
const url = (file, hash = '') => pathToFileURL(path.resolve(root, file)).href + hash

const pages = [
  ['workspace.html', '#login', 'smoke-workspace-login'],
  ['workspace.html', '#home', 'smoke-workspace-home'],
  ['workspace.html', '#admin', 'smoke-workspace-admin'],
  ['ic.html', '#gallery', 'smoke-ic-gallery'],
  ['ic.html', '#image', 'smoke-ic-image'],
  ['ic.html', '#script', 'smoke-ic-script'],
  ['ic.html', '#director', 'smoke-ic-director'],
  ['ic.html', '#flows', 'smoke-ic-flows'],
  ['cy.html', '#home', 'smoke-cy-home'],
  ['cy.html', '#cy-0', 'smoke-cy-0'],
  ['cy.html', '#cy-1', 'smoke-cy-1'],
  ['cy.html', '#cy-2', 'smoke-cy-2'],
  ['cy.html', '#cy-book', 'smoke-cy-book'],
  ['cy.html', '#cy-edit', 'smoke-cy-edit'],
  ['cy.html', '#cy-frame', 'smoke-cy-frame'],
  ['jm.html', '', 'smoke-jm'],
]

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true })
const page = await ctx.newPage()
const errors = []
const external = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${page.url().split('/').pop()} ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${page.url().split('/').pop()} ${m.text()}`) })
page.on('request', (r) => { const u = r.url(); if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u) })

for (const [file, hash, name] of pages) {
  const before = errors.length
  await page.goto(url(file, hash))
  await page.waitForTimeout(350)
  const info = await page.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim() || '',
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
    body: document.body.textContent.replace(/\s+/g, ' ').trim().slice(0, 80),
  }))
  console.log(`${name} :: ${info.title} :: h1=${info.h1} :: ${info.sw > info.cw ? 'OVERFLOW ' + info.sw + '>' + info.cw : 'ok'} :: ${info.body}`)
  if (errors.length > before) console.log('   ERRORS:', errors.slice(before).join(' | '))
  await page.screenshot({ path: path.join(out, name + '.png') })
}
console.log('total errors', errors.length, 'external', external.length)
await browser.close()
