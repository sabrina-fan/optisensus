import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { corruptVideo, makeMp4 } from '../../../api/test/support/library-media-fixtures.mts'
import type { Cy002WebServices } from './cy-002-library-web-services.mts'
import {
  compareRow,
  itemCard,
  jobCard,
  jobIdOf,
  uploadStarts,
  waitForCompare,
  waitForDelete,
  waitForPrepare,
  waitForUpload,
} from './cy-002-library-web-flow.mts'

export type Cy002Fixtures = {
  root: string
  folder: string
  singleFile: string
  singleBook: string
  mainBook: string
}

export const SINGLE_PATH = '单页.mp4'
export const FLIP_A_PATH = '素材/翻书/翻页-A.mp4'
export const CORRUPT_PATH = '素材/翻书/损坏.mp4'
export const PAGE_B_PATH = '素材/内页/B.mp4'
export const NEW_FLIP_PATH = '素材/翻书/新增.mp4'

export async function createCy002Fixtures(): Promise<Cy002Fixtures> {
  const root = await mkdtemp(join(tmpdir(), 'cy-002-web-'))
  const folder = join(root, '素材')
  const singleDir = join(root, '单文件')
  await mkdir(join(folder, '翻书'), { recursive: true })
  await mkdir(join(folder, '内页'), { recursive: true })
  await mkdir(singleDir, { recursive: true })
  const singleFile = join(singleDir, SINGLE_PATH)
  await writeFile(singleFile, makeMp4({ tag: 'WebSingle' }))
  await writeFile(join(folder, '翻书', '翻页-A.mp4'), makeMp4({ tag: 'WebFlipA' }))
  await writeFile(join(folder, '翻书', '损坏.mp4'), corruptVideo())
  await writeFile(join(folder, '内页', 'B.mp4'), makeMp4({ tag: 'WebPageB' }))
  await writeFile(join(folder, '说明.txt'), 'synthetic notes')
  await writeFile(join(folder, '空.mp4'), Buffer.alloc(0))
  return { root, folder, singleFile, singleBook: 'fedcba9876543210', mainBook: 'abcdef0123456789' }
}

async function uploadSingleFile(page: Page, services: Cy002WebServices, fixture: Cy002Fixtures) {
  await page.getByTestId('upload-book-id').fill(fixture.singleBook)
  const starts = uploadStarts(services.platform)
  await waitForCompare(page, () => page.getByTestId('library-file-input').setInputFiles(fixture.singleFile))
  expect(uploadStarts(services.platform)).toBe(starts)
  await expect(page.getByTestId('compare-row')).toHaveCount(1)
  const row = compareRow(page, SINGLE_PATH)
  await expect(row).toHaveAttribute('data-change', 'added')
  await row.getByTestId('compare-category').selectOption('flip')
  await waitForUpload(page)
  await expect(page.getByTestId('local-notice')).toContainText('已上传 1 个')
  await expect(page.getByTestId('local-notice')).toContainText('未勾选的文件没有上传')
  await expect(itemCard(page, SINGLE_PATH)).toHaveAttribute('data-category', 'flip')
  await expect(compareRow(page, SINGLE_PATH)).toHaveAttribute('data-change', 'unchanged')
  expect(uploadStarts(services.platform)).toBe(starts + 1)
}

async function verifySingleSelection(page: Page, fixture: Cy002Fixtures) {
  await page.getByTestId('selection-book-id').fill(fixture.singleBook)
  await expect(page.getByTestId('selection-matched-count')).toContainText('1 条')
  const cards = page.locator(`[data-testid="job-card"][data-book-id="${fixture.singleBook}"]`)
  await waitForPrepare(page)
  await expect(cards).toHaveCount(1)
  const firstId = await jobIdOf(cards.first())
  await waitForPrepare(page)
  await expect(cards).toHaveCount(2)
  const secondId = await jobIdOf(cards.first())
  const shots = cards.getByTestId('job-shot')
  await expect(shots).toHaveCount(2)
  const labels = await shots.allTextContents()
  expect(labels[0]).toContain(SINGLE_PATH)
  expect(labels[1]).toContain(SINGLE_PATH)
  const itemIds = await shots.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-item-id')))
  expect(itemIds[0]).toBeTruthy()
  expect(itemIds[1]).toBe(itemIds[0])
  await jobCard(page, secondId).getByTestId('job-cancel').click()
  await expect(jobCard(page, secondId)).toHaveAttribute('data-status', 'cancelled')
  await jobCard(page, firstId).getByTestId('job-cancel').click()
  await expect(jobCard(page, firstId)).toHaveAttribute('data-status', 'cancelled')
  await page.getByTestId('jobs-clear').click()
  await expect(page.getByTestId('selection-jobs-empty')).toBeVisible()
}

export async function verifySingleFileReuse(page: Page, services: Cy002WebServices, fixture: Cy002Fixtures) {
  await uploadSingleFile(page, services, fixture)
  await verifySingleSelection(page, fixture)
  await waitForDelete(page, itemCard(page, SINGLE_PATH).getByTestId('delete-item'))
  await expect(page.getByTestId('library-items-empty')).toBeVisible()
}

async function assertInitialCompare(page: Page, services: Cy002WebServices, fixture: Cy002Fixtures) {
  const starts = uploadStarts(services.platform)
  await waitForCompare(page, () => page.getByTestId('library-folder-input').setInputFiles(fixture.folder))
  expect(uploadStarts(services.platform)).toBe(starts)
  await expect(page.getByTestId('compare-count-added')).toContainText('3')
  await expect(page.getByTestId('compare-count-ignored')).toContainText('2')
  await expect(compareRow(page, FLIP_A_PATH)).toHaveAttribute('data-change', 'added')
  await expect(compareRow(page, CORRUPT_PATH)).toHaveAttribute('data-change', 'added')
  await expect(compareRow(page, PAGE_B_PATH)).toHaveAttribute('data-change', 'added')
  await expect(compareRow(page, FLIP_A_PATH).getByTestId('compare-category')).toHaveValue('flip')
  await expect(compareRow(page, CORRUPT_PATH).getByTestId('compare-category')).toHaveValue('flip')
  await expect(compareRow(page, PAGE_B_PATH).getByTestId('compare-category')).toHaveValue('page')
  await expect(page.getByTestId('compare-ignored-row')).toHaveCount(2)
}

export async function uploadInitialFolder(page: Page, services: Cy002WebServices, fixture: Cy002Fixtures) {
  await page.getByTestId('upload-book-id').fill(fixture.mainBook)
  await assertInitialCompare(page, services, fixture)
  const starts = uploadStarts(services.platform)
  await waitForUpload(page)
  await expect(page.getByTestId('local-notice')).toContainText('已上传 3 个')
  expect(uploadStarts(services.platform)).toBe(starts + 3)
  await expect(page.getByTestId('library-item')).toHaveCount(3)
  await expect(itemCard(page, CORRUPT_PATH)).toHaveAttribute('data-corrupt', 'true')
  await expect(itemCard(page, CORRUPT_PATH)).toContainText('损坏 · 自动选镜已排除')
  await expect(compareRow(page, FLIP_A_PATH)).toHaveAttribute('data-change', 'unchanged')
  await expect(compareRow(page, PAGE_B_PATH)).toHaveAttribute('data-change', 'unchanged')
  await expect(compareRow(page, CORRUPT_PATH)).toHaveAttribute('data-change', 'unchanged')
}

async function rewriteFolderForReselection(fixture: Cy002Fixtures): Promise<void> {
  await writeFile(join(fixture.folder, '内页', 'B.mp4'), makeMp4({ tag: 'WebPageB2', durationMs: 4200 }))
  await writeFile(join(fixture.folder, '翻书', '新增.mp4'), makeMp4({ tag: 'WebFlipB' }))
  await rm(join(fixture.folder, '翻书', '翻页-A.mp4'))
}

export async function verifyReselectionAndPartialUpload(
  page: Page,
  services: Cy002WebServices,
  fixture: Cy002Fixtures,
) {
  await rewriteFolderForReselection(fixture)
  const starts = uploadStarts(services.platform)
  await waitForCompare(page, () => page.getByTestId('library-folder-input').setInputFiles(fixture.folder))
  expect(uploadStarts(services.platform)).toBe(starts)
  await expect(page.getByTestId('compare-count-added')).toContainText('1')
  await expect(page.getByTestId('compare-count-changed')).toContainText('1')
  await expect(page.getByTestId('compare-count-unchanged')).toContainText('1')
  await expect(page.getByTestId('compare-count-removed')).toContainText('1')
  await expect(page.getByTestId('compare-count-ignored')).toContainText('2')
  await expect(compareRow(page, NEW_FLIP_PATH)).toHaveAttribute('data-change', 'added')
  await expect(compareRow(page, PAGE_B_PATH)).toHaveAttribute('data-change', 'changed')
  await expect(compareRow(page, FLIP_A_PATH)).toHaveAttribute('data-change', 'removed')
  await expect(compareRow(page, FLIP_A_PATH).getByTestId('compare-select')).toHaveCount(0)

  await compareRow(page, NEW_FLIP_PATH).getByTestId('compare-select').uncheck()
  await waitForUpload(page)
  await expect(page.getByTestId('local-notice')).toContainText('已上传 1 个')
  expect(uploadStarts(services.platform)).toBe(starts + 1)
  await expect(itemCard(page, NEW_FLIP_PATH)).toHaveCount(0)
  await expect(compareRow(page, NEW_FLIP_PATH)).toHaveAttribute('data-change', 'added')
  await expect(compareRow(page, PAGE_B_PATH)).toHaveAttribute('data-change', 'unchanged')

  await waitForUpload(page)
  await expect(page.getByTestId('local-notice')).toContainText('已上传 1 个')
  expect(uploadStarts(services.platform)).toBe(starts + 2)
  await expect(itemCard(page, NEW_FLIP_PATH)).toHaveAttribute('data-category', 'flip')
  await expect(page.getByTestId('library-item')).toHaveCount(4)
  await expect(page.getByTestId('compare-count-unchanged')).toContainText('3')
  await expect(page.getByTestId('compare-count-removed')).toContainText('1')
}

async function shotLabel(card: ReturnType<typeof jobCard>): Promise<string> {
  const shot = card.getByTestId('job-shot').first()
  return (await shot.textContent()) ?? ''
}

async function prepareMainJobs(page: Page, fixture: Cy002Fixtures, cards: ReturnType<Page['locator']>) {
  await page.getByTestId('selection-book-id').fill(fixture.mainBook)
  await expect(page.getByTestId('selection-matched-count')).toContainText('3 条')
  await waitForPrepare(page)
  await expect(cards).toHaveCount(1)
  const job1Id = await jobIdOf(cards.first())
  const label1 = await shotLabel(jobCard(page, job1Id))
  expect(label1).toContain('翻页-A.mp4')
  await expect(jobCard(page, job1Id).getByTestId('job-shot').first()).toHaveAttribute('data-tag', 'flip')
  await waitForPrepare(page)
  await expect(cards).toHaveCount(2)
  const job2Id = await jobIdOf(cards.first())
  const label2 = await shotLabel(jobCard(page, job2Id))
  expect(label2).not.toBe(label1)
  expect(label2).toContain('新增.mp4')
  await jobCard(page, job2Id).getByTestId('job-cancel').click()
  await expect(jobCard(page, job2Id)).toHaveAttribute('data-status', 'cancelled')
  return { job1Id, label2 }
}

export async function verifyAutoSelection(page: Page, fixture: Cy002Fixtures) {
  const cards = page.locator(`[data-testid="job-card"][data-book-id="${fixture.mainBook}"]`)
  const { job1Id, label2 } = await prepareMainJobs(page, fixture, cards)
  await waitForPrepare(page)
  await expect(cards).toHaveCount(3)
  const job3Id = await jobIdOf(cards.first())
  const label3 = await shotLabel(jobCard(page, job3Id))
  expect(label3).toContain('新增.mp4')
  expect(label3.replace(/起点 [0-9.]+s/u, '起点 Xs')).toBe(label2.replace(/起点 [0-9.]+s/u, '起点 Xs'))
  await jobCard(page, job1Id).getByTestId('job-commit').click()
  await expect(jobCard(page, job1Id)).toHaveAttribute('data-status', 'committed')
  await expect(jobCard(page, job3Id)).toHaveAttribute('data-status', 'pending')
  return job3Id
}
