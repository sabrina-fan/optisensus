import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-015')

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.getByTestId('creation-pairing').screenshot({ path: resolve(screenshotDir, name) })
}

function bytes(size: number): Buffer {
  return Buffer.alloc(size, 7)
}

function audioSpecs(): { name: string; size: number }[] {
  const specs = [
    { name: '01-晨间.wav', size: 101 },
    { name: '001-晚间.wav', size: 102 },
    { name: '02-夜间.wav', size: 103 },
  ]
  for (let number = 10; number <= 37; number += 1) {
    specs.push({ name: `${number}-第${number}条.wav`, size: 100 + number })
  }
  specs.push({ name: '01-晨间.wav', size: 101 })
  return specs
}

function audioPayloads() {
  return audioSpecs().map((spec) => ({
    name: spec.name,
    mimeType: 'audio/wav',
    buffer: bytes(spec.size),
  }))
}

function scriptPayloads() {
  return [
    { name: '1.txt', size: 11 },
    { name: '001.txt', size: 12 },
    { name: '2.txt', size: 13 },
    { name: '3.txt', size: 14 },
  ].map((spec) => ({ name: spec.name, mimeType: 'text/plain', buffer: bytes(spec.size) }))
}

function insertPayloads() {
  return [
    { name: '0001.png', mimeType: 'image/png', size: 21 },
    { name: '1.webp', mimeType: 'image/webp', size: 22 },
    { name: '2.webp', mimeType: 'image/webp', size: 23 },
    { name: '0003.jpg', mimeType: 'image/jpeg', size: 24 },
  ].map((spec) => ({
    name: spec.name,
    mimeType: spec.mimeType,
    buffer: bytes(spec.size),
  }))
}

function pairingRow(page: Page, index: number) {
  return page.getByTestId('creation-pair-row').nth(index)
}

async function assertRejectionsAndRows(page: Page): Promise<void> {
  await expect(page.getByTestId('creation-pair-accepted')).toHaveText('接收 30/30 条')
  await expect(page.getByTestId('creation-pair-rejected-count')).toHaveText('拒绝 2 个')
  const rejected = page.getByTestId('creation-pair-rejected-item')
  await expect(rejected).toHaveCount(2)
  const reasons = await rejected.evaluateAll((nodes) =>
    nodes.map((node) => ({
      kind: node.getAttribute('data-kind'),
      reason: node.getAttribute('data-reason'),
      text: node.textContent ?? '',
    })),
  )
  assert.deepEqual(
    reasons.map((entry) => [entry.kind, entry.reason]),
    [
      ['audio', 'limit'],
      ['audio', 'duplicate'],
    ],
  )
  assert.match(reasons[0]!.text, /37-第37条\.wav/u)
  assert.match(reasons[1]!.text, /01-晨间\.wav/u)
  await expect(page.getByTestId('creation-pair-row')).toHaveCount(30)
}

async function assertAmbiguousRows(page: Page): Promise<void> {
  for (const index of [0, 1]) {
    const row = pairingRow(page, index)
    await expect(row).toHaveAttribute('data-script-status', 'ambiguous')
    await expect(row).toHaveAttribute('data-insert-status', 'ambiguous')
    await expect(row).toHaveAttribute('data-ambiguous', 'true')
    await expect(row.getByTestId('creation-pair-script-status')).toHaveText(
      '存在歧义（2 个候选：1.txt、001.txt），请明确选择文案',
    )
    await expect(row.getByTestId('creation-pair-insert-status')).toHaveText(
      '存在歧义（2 个候选：0001.png、1.webp），请明确选择截图',
    )
    await expect(row.getByTestId('creation-pair-script')).toHaveAttribute('data-file-id', '')
    await expect(row.getByTestId('creation-pair-insert')).toHaveAttribute('data-file-id', '')
  }
  const autoRow = pairingRow(page, 2)
  await expect(autoRow).toHaveAttribute('data-script-status', 'matched')
  await expect(autoRow).toHaveAttribute('data-insert-status', 'matched')
  await expect(autoRow).toHaveAttribute('data-ambiguous', 'false')
  await expect(autoRow.getByTestId('creation-pair-script-status')).toHaveText('自动配对：2.txt')
  await expect(autoRow.getByTestId('creation-pair-insert-status')).toHaveText('自动配对：2.webp')
  await expect(autoRow.getByTestId('creation-pair-script')).toHaveAttribute('data-source', 'auto')
}

async function assertExplicitChoices(page: Page): Promise<void> {
  const first = pairingRow(page, 0)
  const second = pairingRow(page, 1)
  await expect(first).toHaveAttribute('data-script-status', 'matched')
  await expect(first).toHaveAttribute('data-insert-status', 'matched')
  await expect(first.getByTestId('creation-pair-script')).toHaveAttribute('data-source', 'explicit')
  await expect(first.getByTestId('creation-pair-script-status')).toHaveText('已明确选择：1.txt')
  await expect(first.getByTestId('creation-pair-insert-status')).toHaveText('已明确选择：0001.png')
  await expect(second).toHaveAttribute('data-script-status', 'matched')
  await expect(second).toHaveAttribute('data-insert-status', 'none')
  await expect(second.getByTestId('creation-pair-script-status')).toHaveText('已明确选择：001.txt')
  await expect(second.getByTestId('creation-pair-insert')).toHaveAttribute('data-source', 'explicit')
  await expect(second.getByTestId('creation-pair-insert-status')).toHaveText('未匹配，可保持不使用')
  await expect(page.getByTestId('creation-pair-scripts-paired')).toHaveText('已配文案 3 条')
  await expect(page.getByTestId('creation-pair-inserts-paired')).toHaveText('已配截图 2 条')
  await expect(page.getByTestId('creation-pair-unused')).toContainText('未使用 3 个文件')
  await expect(page.getByTestId('creation-pair-unused')).toContainText('3.txt、1.webp、0003.jpg')
}

async function chooseExplicitPairing(page: Page): Promise<void> {
  const first = pairingRow(page, 0)
  const second = pairingRow(page, 1)
  await first.getByTestId('creation-pair-script-choice').selectOption({ label: '1.txt' })
  await expect(first).toHaveAttribute('data-script-status', 'matched')
  await second.getByTestId('creation-pair-script-choice').selectOption({ label: '001.txt' })
  await expect(second).toHaveAttribute('data-script-status', 'matched')
  await first.getByTestId('creation-pair-insert-choice').selectOption({ label: '0001.png' })
  await expect(first).toHaveAttribute('data-insert-status', 'matched')
  await second.getByTestId('creation-pair-insert-choice').selectOption({ label: '不使用截图' })
  await expect(second).toHaveAttribute('data-insert-status', 'none')
}

export async function runPairingFlow(page: Page): Promise<void> {
  await page.getByTestId('creation-pairing').scrollIntoViewIfNeeded()
  await page.getByTestId('creation-pair-audios').setInputFiles(audioPayloads())
  await expect(page.getByTestId('creation-pair-accepted')).toHaveText('接收 30/30 条', {
    timeout: 30_000,
  })
  await page.getByTestId('creation-pair-scripts').setInputFiles(scriptPayloads())
  await expect(page.getByTestId('creation-pair-scripts-paired')).toHaveText('已配文案 1 条')
  await page.getByTestId('creation-pair-inserts').setInputFiles(insertPayloads())
  await expect(page.getByTestId('creation-pair-inserts-paired')).toHaveText('已配截图 1 条')
  await expect(page.getByTestId('creation-pair-row')).toHaveCount(30)
  await assertRejectionsAndRows(page)
  await assertAmbiguousRows(page)
  await screenshot(page, '01-pairing-ambiguous.png')
  await chooseExplicitPairing(page)
  await assertExplicitChoices(page)
  await screenshot(page, '02-pairing-explicit.png')
  await page.getByTestId('creation-pair-clear').click()
  await expect(page.getByTestId('creation-pair-row')).toHaveCount(0)
  await expect(page.getByTestId('creation-pair-counts')).toHaveCount(0)
  await expect(page.getByTestId('creation-pair-audios')).toBeEnabled()
}
