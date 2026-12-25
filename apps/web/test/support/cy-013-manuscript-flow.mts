import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import { buildZip, documentXml } from './manuscript-zip-fixture.mts'
import { manuscriptScreenshot, type ManuscriptWebServices } from './cy-013-manuscript-services.mts'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const encoder = new TextEncoder()

const DOCX_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
  '<w:p><w:r><w:t>今天去</w:t></w:r><w:r><w:t>公园,看到一只猫。</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t>第二段，标点正确。</w:t></w:r></w:p>' +
  '</w:body></w:document>'

export type ManuscriptDocxFixtures = {
  corrupt: Buffer
  oversized: Buffer
  txt: Buffer
  md: Buffer
  docx: Buffer
}

export async function manuscriptDocxFixtures(): Promise<ManuscriptDocxFixtures> {
  const oversizedZip = await buildZip([
    {
      name: 'word/document.xml',
      data: encoder.encode(documentXml(['长文'])),
      uncompressedSizeOverride: 16_000_001,
    },
  ])
  const docxZip = await buildZip([
    { name: 'word/document.xml', data: encoder.encode(DOCX_XML), deflate: true },
  ])
  return {
    corrupt: Buffer.from('not a zip file'),
    oversized: Buffer.from(oversizedZip),
    txt: Buffer.from(encoder.encode('草稿TXT第一段\n\n草稿TXT第二段')),
    md: Buffer.from(encoder.encode('草稿MD第一段\n\n草稿MD第二段')),
    docx: Buffer.from(docxZip),
  }
}

async function login(page: Page, services: ManuscriptWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openManuscript(page: Page, services: ManuscriptWebServices): Promise<void> {
  await login(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/manuscript?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/manuscript\?workspaceId=/u)
  await expect(page.getByTestId('manuscript-page')).toBeVisible()
  await expect(page.getByTestId('manuscript-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('manuscript-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('manuscript-import-panel')).toBeVisible()
  await expect(page.getByTestId('manuscript-editor-missing')).toHaveCount(0)
  await expect(page.getByTestId('manuscript-plan-timeline')).toHaveText('30 fps · 150 帧')
  await expect(page.getByTestId('manuscript-align-mode')).toHaveAttribute('data-mode', 'pending')
}

async function uploadFile(page: Page, name: string, mimeType: string, buffer: Buffer): Promise<void> {
  await page.getByTestId('manuscript-file-input').setInputFiles({ name, mimeType, buffer })
}

export async function verifyErrorsAndFallbacks(page: Page, fixtures: ManuscriptDocxFixtures): Promise<void> {
  const importError = page.getByTestId('manuscript-import-error')
  const sourceMeta = page.getByTestId('manuscript-source-meta')
  const sourceName = page.getByTestId('manuscript-source-name')
  const sourceKind = page.getByTestId('manuscript-source-kind')
  const paragraphs = page.getByTestId('manuscript-paragraph')

  await uploadFile(page, '损坏.docx', DOCX_MIME, fixtures.corrupt)
  await expect(importError).toContainText('无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。')
  await manuscriptScreenshot(page, '01-corrupt-docx-error.png')
  await uploadFile(page, '超长.docx', DOCX_MIME, fixtures.oversized)
  await expect(importError).toContainText('文档过大，请只粘贴本条视频的文案。')

  await page.getByTestId('manuscript-paste-input').fill('粘贴回退第一段，文字\n\n粘贴回退第二段。')
  await page.getByTestId('manuscript-use-paste').click()
  await expect(importError).toHaveCount(0)
  await expect(sourceMeta).toHaveAttribute('data-format', 'paste')
  await expect(sourceName).toHaveText('粘贴文案')
  await expect(sourceKind).toHaveText('粘贴文案 · 粘贴回退')
  await expect(paragraphs).toHaveCount(2)
  await expect(paragraphs.nth(0)).toContainText('第 1 段')
  await expect(paragraphs.nth(0)).toContainText('粘贴回退第一段，文字')
  await expect(paragraphs.nth(1)).toContainText('粘贴回退第二段。')
  await manuscriptScreenshot(page, '02-paste-fallback.png')

  await uploadFile(page, '草稿.txt', 'text/plain', fixtures.txt)
  await expect(sourceMeta).toHaveAttribute('data-format', 'txt')
  await expect(sourceName).toHaveText('草稿.txt')
  await expect(sourceKind).toHaveText('TXT · 浏览器解析')
  await expect(paragraphs.nth(0)).toContainText('草稿TXT第一段')

  await uploadFile(page, '草稿.md', 'text/markdown', fixtures.md)
  await expect(sourceMeta).toHaveAttribute('data-format', 'md')
  await expect(sourceName).toHaveText('草稿.md')
  await expect(sourceKind).toHaveText('Markdown · 浏览器解析')
  await expect(paragraphs.nth(0)).toContainText('草稿MD第一段')

  await uploadFile(page, '合成文案.docx', DOCX_MIME, fixtures.docx)
  await expect(sourceMeta).toHaveAttribute('data-format', 'docx')
  await expect(sourceName).toHaveText('合成文案.docx')
  await expect(sourceKind).toHaveText('DOCX · 浏览器解析')
  await expect(paragraphs).toHaveCount(2)
  await expect(paragraphs.nth(0)).toContainText('第 1 段')
  await expect(paragraphs.nth(0)).toContainText('今天去公园,看到一只猫。')
  await expect(paragraphs.nth(1)).toContainText('第 2 段')
  await expect(paragraphs.nth(1)).toContainText('第二段，标点正确。')
}

export async function analyzeAndEditCues(page: Page): Promise<void> {
  await page.getByTestId('manuscript-analyze').click()
  const mode = page.getByTestId('manuscript-align-mode')
  await expect(mode).toHaveAttribute('data-mode', 'aligned', { timeout: 15000 })
  await expect(mode).toHaveText('自动匹配')
  await expect(page.getByTestId('manuscript-align-similarity')).toContainText('相似度')
  await expect(page.getByTestId('manuscript-correction-count')).toContainText('自动校正 2 条')
  const issue = page.getByTestId('manuscript-punctuation-issue')
  await expect(issue).toHaveCount(1)
  await expect(issue.first()).toHaveAttribute('data-kind', 'ascii-punctuation')
  await expect(issue.first()).toContainText('英文标点')
  await expect(issue.first()).toContainText('建议改为')

  const rows = page.getByTestId('manuscript-cue-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toHaveAttribute('data-corrected', 'true')
  await expect(rows.nth(0)).toHaveAttribute('data-edited', 'false')
  await expect(rows.nth(0).getByTestId('manuscript-cue-heard')).toHaveText('听到：今天去公圆')
  await expect(rows.nth(0).getByTestId('manuscript-cue-auto')).toHaveText('匹配：今天去公园,')
  await expect(rows.nth(1).getByTestId('manuscript-cue-auto')).toHaveText('匹配：看到一只猫。')
  await rows.nth(0).getByTestId('manuscript-cue-text').fill('今天去公园，')
  await rows.nth(1).getByTestId('manuscript-cue-text').fill('看到一只小猫。')
  await expect(rows.nth(0)).toHaveAttribute('data-edited', 'true')
  await expect(rows.nth(1)).toHaveAttribute('data-edited', 'true')
  await expect(rows.nth(0)).toContainText('人工修订')
  await manuscriptScreenshot(page, '03-docx-analyzed-punctuation.png')
}

type ExpectedSegment = { kind: 'source' | 'insertion'; from: string; to: string }

async function expectSegments(locator: Locator, expected: readonly ExpectedSegment[]): Promise<void> {
  await expect(locator).toHaveCount(expected.length)
  for (let index = 0; index < expected.length; index += 1) {
    const item = expected[index]
    assert.ok(item)
    const segment = locator.nth(index)
    await expect(segment).toHaveAttribute('data-kind', item.kind)
    await expect(segment).toHaveAttribute('data-from-frame', item.from)
    await expect(segment).toHaveAttribute('data-to-frame', item.to)
  }
}

export async function addFirstInsertion(page: Page, services: ManuscriptWebServices): Promise<void> {
  await page.getByTestId('manuscript-insertion-add').click()
  const rows = page.getByTestId('manuscript-insertion-row')
  await expect(rows).toHaveCount(1)
  await rows.nth(0).getByTestId('manuscript-insertion-asset').selectOption(services.imageAssetId)
  await rows.nth(0).getByTestId('manuscript-insertion-at').fill('1')
  await expect(rows.nth(0).getByTestId('manuscript-insertion-frame')).toHaveAttribute(
    'data-start-frame',
    '30',
  )
  const hits = page.getByTestId('manuscript-insertion-hit')
  await expect(hits).toHaveCount(1)
  await expect(hits.nth(0)).toHaveAttribute('data-start-frame', '30')
  await expect(hits.nth(0)).toHaveAttribute('data-end-frame', '127')
  const segments = page.getByTestId('manuscript-preview-segment')
  await expectSegments(segments, [
    { kind: 'source', from: '0', to: '30' },
    { kind: 'insertion', from: '30', to: '127' },
    { kind: 'source', from: '127', to: '150' },
  ])
  await expect(segments.nth(1)).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(segments.nth(1)).toHaveAttribute('data-label', '用户提供的截图')
  await manuscriptScreenshot(page, '04-insertion-1s-frame30.png')
}

export async function saveRevisionZero(page: Page, services: ManuscriptWebServices): Promise<void> {
  await page.getByTestId('manuscript-save').click()
  await expect(page.getByTestId('manuscript-current-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 15000,
  })
  await expect(page.getByTestId('manuscript-notice')).toContainText('原稿已保存为初版修订 0。')
  await expect(page.getByTestId('manuscript-history-count')).toHaveText('1 个修订')
  const detail = page.getByTestId('manuscript-detail')
  await expect(detail).toHaveAttribute('data-revision', '0')
  await expect(detail.getByTestId('manuscript-detail-title')).toContainText(
    '修订 0 · 初版原稿 · 自动匹配 · 插图 1 张',
  )
  const detailParagraphs = detail.getByTestId('manuscript-detail-paragraph')
  await expect(detailParagraphs).toHaveCount(2)
  await expect(detailParagraphs.nth(0)).toContainText('今天去公园,看到一只猫。')
  await expect(detailParagraphs.nth(1)).toContainText('第二段，标点正确。')
  await expect(detail.getByTestId('manuscript-detail-punctuation-issue')).toHaveCount(1)
  const detailCues = detail.getByTestId('manuscript-detail-cue')
  await expect(detailCues).toHaveCount(2)
  await expect(detailCues.nth(0)).toHaveAttribute('data-edited', 'true')
  await expect(detailCues.nth(0)).toContainText('今天去公园，')
  await expect(detailCues.nth(1)).toContainText('看到一只小猫。')
  const detailInsertions = detail.getByTestId('manuscript-detail-insertion')
  await expect(detailInsertions).toHaveCount(1)
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-start-frame', '30')
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-end-frame', '127')
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-label', '用户提供的截图')
  const detailSegments = detail.getByTestId('manuscript-plan-segment')
  await expectSegments(detailSegments, [
    { kind: 'source', from: '0', to: '30' },
    { kind: 'insertion', from: '30', to: '127' },
    { kind: 'source', from: '127', to: '150' },
  ])
  await expect(detailSegments.nth(1)).toHaveAttribute('data-label', '用户提供的截图')
  await manuscriptScreenshot(page, '05-revision-0-frame30.png')
}

export async function fillRevisionOneDraft(page: Page, services: ManuscriptWebServices): Promise<void> {
  const rows = page.getByTestId('manuscript-insertion-row')
  await expect(rows).toHaveCount(1)
  await rows.nth(0).getByTestId('manuscript-insertion-at').fill('1.25')
  await rows.nth(0).getByTestId('manuscript-insertion-duration').fill('2')
  await rows.nth(0).getByTestId('manuscript-insertion-label').fill('第二张书页')
  await expect(rows.nth(0).getByTestId('manuscript-insertion-frame')).toHaveAttribute(
    'data-start-frame',
    '38',
  )
  await page.getByTestId('manuscript-insertion-add').click()
  await expect(rows).toHaveCount(2)
  await rows.nth(1).getByTestId('manuscript-insertion-asset').selectOption(services.secondImageAssetId)
  await rows.nth(1).getByTestId('manuscript-insertion-at').fill('4.5')
  await rows.nth(1).getByTestId('manuscript-insertion-duration').fill('2')
  await rows.nth(1).getByTestId('manuscript-insertion-label').fill('第二张截图')
  await expect(rows.nth(1).getByTestId('manuscript-insertion-frame')).toHaveAttribute(
    'data-start-frame',
    '135',
  )
  const hits = page.getByTestId('manuscript-insertion-hit')
  await expect(hits).toHaveCount(2)
  await expect(hits.nth(0)).toHaveAttribute('data-start-frame', '38')
  await expect(hits.nth(0)).toHaveAttribute('data-end-frame', '98')
  await expect(hits.nth(1)).toHaveAttribute('data-start-frame', '135')
  await expect(hits.nth(1)).toHaveAttribute('data-end-frame', '150')
  const segments = page.getByTestId('manuscript-preview-segment')
  await expectSegments(segments, [
    { kind: 'source', from: '0', to: '38' },
    { kind: 'insertion', from: '38', to: '98' },
    { kind: 'source', from: '98', to: '135' },
    { kind: 'insertion', from: '135', to: '150' },
  ])
  await expect(segments.nth(1)).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(segments.nth(1)).toHaveAttribute('data-label', '第二张书页')
  await expect(segments.nth(3)).toHaveAttribute('data-asset-id', services.secondImageAssetId)
  await expect(segments.nth(3)).toHaveAttribute('data-label', '第二张截图')
  await manuscriptScreenshot(page, '06-insertion-125s-frame38-multi.png')
}

export async function saveRevisionOne(page: Page, services: ManuscriptWebServices): Promise<void> {
  await page.getByTestId('manuscript-save').click()
  await expect(page.getByTestId('manuscript-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 15000,
  })
  await expect(page.getByTestId('manuscript-notice')).toContainText('已另存为修订 1')
  await expect(page.getByTestId('manuscript-history-count')).toHaveText('2 个修订')
  const detail = page.getByTestId('manuscript-detail')
  await expect(detail).toHaveAttribute('data-revision', '1')
  await expect(detail.getByTestId('manuscript-detail-title')).toContainText(
    '修订 1 · 修订原稿 · 自动匹配 · 插图 2 张',
  )
  const detailInsertions = detail.getByTestId('manuscript-detail-insertion')
  await expect(detailInsertions).toHaveCount(2)
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-start-frame', '38')
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-end-frame', '98')
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-label', '第二张书页')
  await expect(detailInsertions.nth(1)).toHaveAttribute('data-start-frame', '135')
  await expect(detailInsertions.nth(1)).toHaveAttribute('data-end-frame', '150')
  await expect(detailInsertions.nth(1)).toHaveAttribute('data-asset-id', services.secondImageAssetId)
  await expect(detailInsertions.nth(1)).toHaveAttribute('data-label', '第二张截图')
  const detailSegments = detail.getByTestId('manuscript-plan-segment')
  await expectSegments(detailSegments, [
    { kind: 'source', from: '0', to: '38' },
    { kind: 'insertion', from: '38', to: '98' },
    { kind: 'source', from: '98', to: '135' },
    { kind: 'insertion', from: '135', to: '150' },
  ])
  const detailCues = detail.getByTestId('manuscript-detail-cue')
  await expect(detailCues).toHaveCount(2)
  await expect(detailCues.nth(0)).toHaveAttribute('data-edited', 'true')
  await expect(detailCues.nth(0)).toContainText('今天去公园，')
  await expect(detailCues.nth(1)).toContainText('看到一只小猫。')
  await manuscriptScreenshot(page, '07-revision-1-frame38.png')
}
