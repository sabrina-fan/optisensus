import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { corruptPdf } from '../../../api/test/support/book-pdf-fixture.mts'
import { uploadPdf, verifyFilmPlaying } from './cy-011-book-studio-flow.mts'
import { prepareDraft } from './cy-015-book-studio-batch-flow.mts'

async function checkShelf(page: Page) {
  const select = page.getByTestId('book-studio-book-select')
  const covers = page.getByRole('button', { name: /打开图书 合成图书/u })
  await uploadPdf(page)
  const first = await select.inputValue()
  assert.ok(first)
  await uploadPdf(page)
  await expect(covers).toHaveCount(2)
  const second = await select.inputValue()
  assert.ok(second && second !== first)
  const labels = await covers.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
  assert.notEqual(labels[0], labels[1])
  await page
    .getByTestId('book-studio-pdf-input')
    .setInputFiles({ name: '损坏图书.pdf', mimeType: 'application/pdf', buffer: corruptPdf() })
  await expect(page.getByTestId('book-studio-error')).toContainText('损坏')
  await expect(select).toBeEnabled()
  await expect(select).toHaveValue(second)
  await expect(page.getByTestId('book-studio-page')).toHaveCount(6)
  await page.screenshot({ path: '.cache/cy-modes/shelf.png' })
  await page.reload()
  await expect(covers).toHaveCount(2)
  await expect(select.locator('option')).toHaveCount(3)
  for (const id of [first, second]) {
    await select.selectOption(id)
    await expect(select).toBeEnabled()
    await expect(select).toHaveValue(id)
    await expect(page.getByTestId('book-studio-page')).toHaveCount(6)
  }
  return { first, second }
}

async function createSingle(page: Page, mode: 'smart' | 'random' | 'follow', source?: string) {
  const by = (id: string) => page.getByTestId(id)
  await by('creation-mode-' + mode).click()
  if (source) await by('creation-follow-source').selectOption(source)
  await by('creation-plan').click()
  const plan = by('creation-plan-result')
  await expect(plan).toHaveAttribute('data-mode', mode)
  const style = await plan.getAttribute('data-style-id')
  const layout = await plan.getAttribute('data-layout')
  const seed = await plan.getAttribute('data-seed')
  assert.ok(style && layout && seed)
  await by('creation-submit').click()
  const meta = page.locator('[data-testid="book-studio-export-creation"][data-mode="' + mode + '"]')
  await expect(meta).toHaveAttribute('data-style-id', style, { timeout: 90000 })
  await expect(meta).toHaveAttribute('data-layout', layout)
  await expect(meta).toHaveAttribute('data-seed', seed)
  const card = by('book-studio-export').filter({ has: meta })
  await verifyFilmPlaying(card, '2', layout)
  if (source) await expect(card.getByTestId('book-studio-export-source')).toContainText(source)
  const id = await card.getAttribute('data-export-id')
  const sha = await card.getAttribute('data-sha256')
  assert.ok(id && sha)
  await card.screenshot({ path: '.cache/cy-modes/' + mode + '.png' })
  return { style, layout, id, sha }
}

export async function checkSingles(page: Page) {
  const { first, second } = await checkShelf(page)
  await prepareDraft(page)
  const smart = await createSingle(page, 'smart')
  const random = await createSingle(page, 'random')
  const follow = await createSingle(page, 'follow', smart.id)
  expect(follow.style).toBe(smart.style)
  expect(follow.layout).toBe(smart.layout)
  const exports = [smart, random, follow]
  expect(new Set(exports.map((entry) => entry.id)).size).toBe(3)
  await page.reload()
  const select = page.getByTestId('book-studio-book-select')
  await select.selectOption(first)
  await expect(select).toBeEnabled()
  await expect(page.getByTestId('creation-no-runs')).toBeVisible()
  await expect(page.getByTestId('book-studio-export')).toHaveCount(0)
  await select.selectOption(second)
  await expect(page.getByTestId('creation-run')).toHaveCount(3)
  await expect(page.getByTestId('book-studio-export')).toHaveCount(3)
  for (const { id, sha } of exports) {
    await expect(
      page.locator('[data-testid="book-studio-export"][data-export-id="' + id + '"]'),
    ).toHaveAttribute('data-sha256', sha)
  }
}
