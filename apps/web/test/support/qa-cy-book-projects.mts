import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import {
  currentQaEditorRevision,
  initQaEditorRevisionZero,
  openQaProjectEditor,
  readQaEditorState,
  readQaEditorSubtitles,
  reloadQaEditorCheck,
  saveQaEditorRevision,
  submitQaBookHandoff,
  verifyQaProjectListed,
} from './qa-cy-editor-flow.mts'
import { qaShot } from './qa-cy-evidence.mts'
import {
  qaCreateProject,
  qaUploadAsset,
  qaUploadVideoAsset,
  type QaCyServices,
} from './qa-cy-web-services.mts'

export type QaStepwiseProject = {
  sourceProjectId: string
  targetProjectId: string
  replacementAssetId: string
}

async function replacementPng(): Promise<Buffer> {
  return readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
}

async function uploadStepwiseSource(input: {
  services: QaCyServices
  sourceProjectId: string
  filmBytes: Buffer
}): Promise<{ assetId: string; versionId: string }> {
  const asset = await qaUploadVideoAsset(
    input.services,
    input.sourceProjectId,
    input.filmBytes,
    'book-step-film.mp4',
    { width: 1080, height: 1920, fps: 30, durationMs: 8400 },
  )
  return { assetId: asset.assetId, versionId: asset.versionId }
}

export async function createQaStepwiseProject(input: {
  page: Page
  services: QaCyServices
  bookId: string
  exportId: string
  filmBytes: Buffer
}): Promise<QaStepwiseProject> {
  const { page, services } = input
  const sourceProject = await qaCreateProject(services, 'QA-CY 分步图书来源工程')
  const sourceAsset = await uploadStepwiseSource({
    services,
    sourceProjectId: sourceProject.id,
    filmBytes: input.filmBytes,
  })
  await openQaProjectEditor(page, services, sourceProject.id)
  await expect(page.getByTestId('editor-source-select')).toHaveValue(sourceAsset.assetId)
  await initQaEditorRevisionZero(page, {
    width: 320,
    height: 568,
    fps: 24,
    frames: 48,
    subtitle: { text: '分步图书来源初稿', from: 0, to: 12 },
  })
  const targetProjectId = await submitQaBookHandoff(page, {
    sourceId: input.exportId,
    sourceVersion: 3,
    sourceTitle: '合成图书',
    sourceAssetId: sourceAsset.assetId,
    bookId: input.bookId,
    projectName: 'QA-CY 分步图书工程',
    subtitle: '分步图书交接字幕',
    width: 1080,
    height: 1920,
    fps: 30,
    frames: 252,
  })
  await qaShot(page, 'project-01-stepwise-handoff.png')
  await verifyQaProjectListed(page, services, targetProjectId, 'QA-CY 分步图书工程')
  return { sourceProjectId: sourceProject.id, targetProjectId, replacementAssetId: '' }
}

export async function editQaStepwiseProject(input: {
  page: Page
  services: QaCyServices
  project: QaStepwiseProject
}): Promise<{ state: Record<string, unknown>; subtitle: string }> {
  const { page, services } = input
  const replacement = await qaUploadAsset(services, input.project.targetProjectId, {
    bytes: await replacementPng(),
    fileName: 'step-replacement.png',
    contentType: 'image/png',
    name: '分步工程替换图',
    category: 'image',
    purpose: 'reference',
  })
  await openQaProjectEditor(page, services, input.project.targetProjectId)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 30000,
  })
  const original = await readQaEditorSubtitles(page)
  assert.equal(original.length, 1)
  const subtitle = `${original[0]}（分步初版）`
  await saveQaEditorRevision(page, {
    expectedRevision: 1,
    subtitles: [{ text: subtitle }],
    replacement: { assetId: replacement.assetId, from: 0, to: 12 },
  })
  await qaShot(page, 'project-02-stepwise-revision1.png')
  const reloaded = await reloadQaEditorCheck(page, {
    projectId: input.project.targetProjectId,
    expectedRevision: 1,
    expectedSubtitle: subtitle,
    expectedReplacements: 1,
  })
  const state = await readQaEditorState(services, input.project.targetProjectId)
  assert.equal(Number(state.currentRevision), 1)
  assert.equal((state.revisions as unknown[]).length, 2)
  return { state, subtitle: reloaded.subtitle }
}

export async function verifyQaProjectAfterWindows(input: {
  page: Page
  services: QaCyServices
  projectId: string
  expectedRevision: number
  expectedMarker: string
  expectedReplacements: number
  screenshotName: string
}): Promise<{ state: Record<string, unknown>; subtitle: string }> {
  const state = await readQaEditorState(input.services, input.projectId)
  assert.equal(Number(state.currentRevision), input.expectedRevision)
  assert.equal((state.revisions as unknown[]).length, input.expectedRevision + 1)
  await openQaProjectEditor(input.page, input.services, input.projectId)
  const revision = await currentQaEditorRevision(input.page)
  assert.equal(revision, input.expectedRevision)
  const reloaded = await reloadQaEditorCheck(input.page, {
    projectId: input.projectId,
    expectedRevision: input.expectedRevision,
    expectedSubtitle: input.expectedMarker,
    expectedReplacements: input.expectedReplacements,
  })
  await qaShot(input.page, input.screenshotName)
  return { state, subtitle: reloaded.subtitle }
}
