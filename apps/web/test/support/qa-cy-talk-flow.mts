import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import {
  createQaEditorExport,
  initQaEditorRevisionZero,
  loginQa,
  openQaProjectEditor,
  readQaEditorState,
  reloadQaEditorCheck,
  saveQaEditorRevision,
  verifyQaEditorExport,
} from './qa-cy-editor-flow.mts'
import { qaShot } from './qa-cy-evidence.mts'
import { sha256Hex } from './qa-cy-media-checks.mts'
import { qaApi, qaCreateProject, qaUploadAsset, type QaCyServices } from './qa-cy-web-services.mts'

const execFileAsync = promisify(execFile)
const TALK_SCRIPT = '今天天气很好。今天天气很好。'

type TalkContext = {
  projectId: string
  mp4: Buffer
  replacementBytes: Buffer
  source: { assetId: string; versionId: string }
  replacementAssetId: string
  replacementVersionId: string
}

type TalkTexts = { firstSubtitle: string; secondSubtitle: string; updatedFirst: string }

async function generateTalkMp4(): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'qacy-talk-media-'))
  try {
    const output = join(dir, 'talk-source.mp4')
    await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x568:rate=24:duration=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=2',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        output,
      ],
      { timeout: 60000 },
    )
    return await readFile(output)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function openPairingPage(page: Page, services: QaCyServices, projectId: string): Promise<void> {
  await loginQa(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${projectId}/script-pairing?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('script-pairing-page')).toBeVisible()
  await expect(page.getByTestId('script-pairing-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('pairing-loading')).toHaveCount(0, { timeout: 30000 })
}

async function uploadPairAndCheck(page: Page, mp4: Buffer): Promise<void> {
  await page.getByTestId('pairing-video-input').setInputFiles({
    name: 'talk-source.mp4',
    mimeType: 'video/mp4',
    buffer: mp4,
  })
  const card = page.locator('[data-testid="pairing-video-item"][data-file-name="talk-source.mp4"]')
  await expect(card).toHaveCount(1, { timeout: 30000 })
  await page.getByTestId('pairing-script-input').setInputFiles({
    name: 'talk-source.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(TALK_SCRIPT),
  })
  await expect(card).toHaveAttribute('data-pairing-status', 'auto_matched', { timeout: 30000 })
  await expect(card.getByTestId('pairing-paired-script')).toContainText(TALK_SCRIPT)
  await expect(page.getByTestId('pairing-error')).toHaveCount(0)
  await expect(page.getByTestId('pairing-notice')).toContainText('已添加')
  await qaShot(page, 'talk-01-pairing.png')
}

async function assertPairingPersisted(page: Page): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('pairing-loading')).toHaveCount(0, { timeout: 30000 })
  const card = page.locator('[data-testid="pairing-video-item"][data-file-name="talk-source.mp4"]')
  await expect(card).toHaveAttribute('data-pairing-status', 'auto_matched')
  await expect(card.getByTestId('pairing-paired-script')).toContainText(TALK_SCRIPT)
}

async function readUploadedSource(
  services: QaCyServices,
  projectId: string,
): Promise<{ assetId: string; versionId: string }> {
  const boardPath = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${projectId}/script-pairings`
  const board = await qaApi(services, 'GET', boardPath)
  assert.equal(board.status, 200, board.text)
  const videos = (board.body.board as { videos: { fileName: string; versionId: string }[] }).videos
  const source = videos.find((entry) => entry.fileName === 'talk-source.mp4')
  assert.ok(source, '配稿板应保留上传的口播原片')
  const assets = await qaApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${projectId}/assets`,
  )
  assert.equal(assets.status, 200, assets.text)
  const list = assets.body.assets as {
    id: string
    currentVersion?: { versionId: string } | null
    versions?: { versionId: string }[]
  }[]
  const matched = list.find(
    (asset) =>
      asset.currentVersion?.versionId === source.versionId ||
      (asset.versions ?? []).some((version) => version.versionId === source.versionId),
  )
  assert.ok(matched, '上传原片应登记为工程可用素材')
  return { assetId: matched.id, versionId: source.versionId }
}

async function prepareTalkInputs(page: Page, services: QaCyServices): Promise<TalkContext> {
  const project = await qaCreateProject(services, 'QA-CY 口播全链路项目')
  const mp4 = await generateTalkMp4()
  const replacementBytes = await readFile(
    resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'),
  )
  await openPairingPage(page, services, project.id)
  await uploadPairAndCheck(page, mp4)
  await assertPairingPersisted(page)
  const source = await readUploadedSource(services, project.id)
  const replacement = await qaUploadAsset(services, project.id, {
    bytes: replacementBytes,
    fileName: 'talk-replacement.png',
    contentType: 'image/png',
    name: '口播替换图',
    category: 'image',
    purpose: 'reference',
  })
  return {
    projectId: project.id,
    mp4,
    replacementBytes,
    source,
    replacementAssetId: replacement.assetId,
    replacementVersionId: replacement.versionId,
  }
}

async function startEditor(page: Page, services: QaCyServices, ctx: TalkContext): Promise<void> {
  await openQaProjectEditor(page, services, ctx.projectId)
  await expect(page.getByTestId('editor-source-select')).toHaveValue(ctx.source.assetId)
  await initQaEditorRevisionZero(page, {
    width: 320,
    height: 568,
    fps: 24,
    frames: 48,
    subtitle: { text: '今天天气很好', from: 0, to: 12 },
    waitPreview: true,
  })
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await qaShot(page, 'talk-02-editor-initialized.png')
}

async function editTwoRounds(page: Page, services: QaCyServices, ctx: TalkContext): Promise<TalkTexts> {
  const texts: TalkTexts = {
    firstSubtitle: '口播修订一：首秒替换字幕',
    secondSubtitle: '口播修订一：后段保留原音轨',
    updatedFirst: '口播修订二：首秒替换并改稿',
  }
  await saveQaEditorRevision(page, {
    expectedRevision: 1,
    replacement: { assetId: ctx.replacementAssetId, from: 0, to: 12 },
    subtitles: [{ text: texts.firstSubtitle }, { text: texts.secondSubtitle, from: 12, to: 36 }],
  })
  await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 45000,
  })
  await qaShot(page, 'talk-03-first-revision.png')
  await reloadQaEditorCheck(page, {
    projectId: ctx.projectId,
    expectedRevision: 1,
    expectedSubtitle: texts.firstSubtitle,
    expectedReplacements: 1,
  })
  await saveQaEditorRevision(page, {
    expectedRevision: 2,
    subtitles: [{ text: texts.updatedFirst }, { text: texts.secondSubtitle }],
  })
  return texts
}

async function exportAndReopen(
  page: Page,
  services: QaCyServices,
  ctx: TalkContext,
  texts: TalkTexts,
): Promise<{ exportId: string; hashes: Record<string, string>; subtitle: string }> {
  const exportId = await createQaEditorExport(page, { revision: 2, recordCount: 1 })
  const firstCheck = await verifyQaEditorExport({
    page,
    services,
    projectId: ctx.projectId,
    exportId,
    revision: 2,
    subtitles: [texts.updatedFirst, texts.secondSubtitle],
    sourceBytes: ctx.mp4,
    replacementBytes: ctx.replacementBytes,
    probeVideo: true,
  })
  await qaShot(page, 'talk-04-export-ready.png')
  const reloaded = await reloadQaEditorCheck(page, {
    projectId: ctx.projectId,
    expectedRevision: 2,
    expectedSubtitle: texts.updatedFirst,
    expectedReplacements: 1,
  })
  await expect(page.getByTestId('editor-export-record')).toHaveCount(1)
  const secondCheck = await verifyQaEditorExport({
    page,
    services,
    projectId: ctx.projectId,
    exportId,
    revision: 2,
    subtitles: [texts.updatedFirst, texts.secondSubtitle],
    sourceBytes: ctx.mp4,
    replacementBytes: ctx.replacementBytes,
    probeVideo: false,
  })
  assert.deepEqual(secondCheck, firstCheck)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy?${query}`, { waitUntil: 'domcontentloaded' })
  await expect(
    page.locator(`[data-testid="detail-project-item"][data-project-id="${ctx.projectId}"]`),
  ).toBeVisible()
  await qaShot(page, 'talk-05-project-reopened.png')
  return { exportId, hashes: firstCheck, subtitle: reloaded.subtitle }
}

export async function runQaTalkChain(page: Page, services: QaCyServices): Promise<Record<string, unknown>> {
  const ctx = await prepareTalkInputs(page, services)
  await startEditor(page, services, ctx)
  const texts = await editTwoRounds(page, services, ctx)
  const exported = await exportAndReopen(page, services, ctx, texts)
  const state = await readQaEditorState(services, ctx.projectId)
  assert.equal(Number(state.currentRevision), 2)
  assert.equal((state.revisions as unknown[]).length, 3)
  return {
    projectId: ctx.projectId,
    sourceAssetId: ctx.source.assetId,
    sourceVersionId: ctx.source.versionId,
    sourceSha256: sha256Hex(ctx.mp4),
    replacementAssetId: ctx.replacementAssetId,
    replacementVersionId: ctx.replacementVersionId,
    replacementSha256: sha256Hex(ctx.replacementBytes),
    exportId: exported.exportId,
    exportHashes: exported.hashes,
    historicalExportUnchanged: true,
    reopenedSubtitle: exported.subtitle,
    editorState: {
      currentRevision: state.currentRevision,
      revisions: (state.revisions as unknown[]).length,
    },
    blocked: [],
  }
}
