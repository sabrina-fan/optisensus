import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices } from './support/editor-web-services.mts'
import {
  manuscriptDocxFixtures,
  addFirstInsertion,
  analyzeAndEditCues,
  fillRevisionOneDraft,
  openManuscript,
  saveRevisionOne,
  saveRevisionZero,
  verifyErrorsAndFallbacks,
} from './support/cy-013-manuscript-flow.mts'
import { verifyHistoryAndReload } from './support/cy-013-manuscript-history-flow.mts'
import {
  readManuscriptRevision,
  readManuscriptState,
  startManuscriptWebServices,
  type ManuscriptWebServices,
} from './support/cy-013-manuscript-services.mts'
import { runEditorFirstSecondFlow } from './support/cy-013-editor-first-second-flow.mts'

async function verifyExternalRevisionZero(services: ManuscriptWebServices): Promise<void> {
  const rev0 = await readManuscriptRevision(services, 0)
  assert.deepEqual(rev0.snapshot.source.paragraphs, ['今天去公园,看到一只猫。', '第二段，标点正确。'])
  assert.equal(rev0.snapshot.alignment.mode, 'aligned')
  assert.equal(rev0.snapshot.punctuation.clean, false)
  assert.equal(rev0.snapshot.punctuation.issues[0]?.kind, 'ascii-punctuation')
  assert.equal(rev0.snapshot.cues[0]?.text, '今天去公园，')
  assert.equal(rev0.snapshot.cues[0]?.edited, true)
  assert.equal(rev0.snapshot.cues[1]?.text, '看到一只小猫。')
  assert.equal(rev0.snapshot.insertions[0]?.startFrame, 30)
  assert.equal(rev0.snapshot.insertions[0]?.endFrame, 127)
  assert.equal(rev0.snapshot.insertions[0]?.label, '用户提供的截图')
  assert.equal(rev0.snapshot.insertions[0]?.asset.assetId, services.imageAssetId)
  assert.deepEqual(
    rev0.plan.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 30],
      ['insertion', 30, 127],
      ['source', 127, 150],
    ],
  )
}

async function verifyExternalRevisionOne(services: ManuscriptWebServices): Promise<void> {
  const rev1 = await readManuscriptRevision(services, 1)
  assert.deepEqual(
    rev1.snapshot.insertions.map((item) => [item.startFrame, item.endFrame, item.label, item.asset.assetId]),
    [
      [38, 98, '第二张书页', services.imageAssetId],
      [135, 150, '第二张截图', services.secondImageAssetId],
    ],
  )
  assert.deepEqual(
    rev1.plan.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 38],
      ['insertion', 38, 98],
      ['source', 98, 135],
      ['insertion', 135, 150],
    ],
  )
  assert.equal(rev1.snapshot.cues[0]?.text, '今天去公园，')
  assert.equal(rev1.snapshot.cues[1]?.text, '看到一只小猫。')
}

async function verifyExternalManuscriptState(services: ManuscriptWebServices): Promise<void> {
  const state = await readManuscriptState(services)
  assert.equal(state.initialized, true)
  assert.equal(state.currentRevision, 1)
  assert.deepEqual(
    state.revisions.map((revision) => revision.revision),
    [1, 0],
  )
  assert.equal(state.revisions[0]?.insertionCount, 2)
  assert.equal(state.revisions[1]?.insertionCount, 1)
  await verifyExternalRevisionZero(services)
  await verifyExternalRevisionOne(services)
}

async function verifyEditorExternalState(
  services: Awaited<ReturnType<typeof startEditorWebServices>>,
): Promise<void> {
  const url = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/editor`
  const response = await fetch(url, {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  assert.equal(response.status, 200)
  const payload = (await response.json()) as {
    editor: {
      currentRevision: number
      active: {
        snapshot: {
          source: { fps: number; frameCount: number }
          audio: { preserved: boolean; versionId: string }
          replacements: { fromFrame: number; toFrame: number; asset: { assetId: string } }[]
        }
        preview: { segments: { kind: string; fromFrame: number; toFrame: number }[] }
      }
    }
  }
  assert.equal(payload.editor.currentRevision, 1)
  const { snapshot, preview } = payload.editor.active
  assert.equal(snapshot.source.fps, 30)
  assert.equal(snapshot.source.frameCount, 150)
  assert.equal(snapshot.audio.preserved, true)
  assert.equal(snapshot.audio.versionId, services.sourceVersionId)
  assert.equal(snapshot.replacements.length, 1)
  assert.equal(snapshot.replacements[0]?.fromFrame, 0)
  assert.equal(snapshot.replacements[0]?.toFrame, 30)
  assert.equal(snapshot.replacements[0]?.asset.assetId, services.imageAssetId)
  assert.deepEqual(
    preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['replacement', 0, 30],
      ['source', 30, 150],
    ],
  )
}

test(
  'CY-013 原稿校对：DOCX 导入、损坏回退、标点核对、定时插图 30/38 帧与历史重开',
  { timeout: 240000 },
  async () => {
    const services = await startManuscriptWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      await blockExternal(page, new URL(services.webBase).origin, blocked, [
        services.platformOrigin,
        services.simulatorOrigin,
      ])
      try {
        const fixtures = await manuscriptDocxFixtures()
        await openManuscript(page, services)
        await verifyErrorsAndFallbacks(page, fixtures)
        await analyzeAndEditCues(page)
        await addFirstInsertion(page, services)
        await saveRevisionZero(page, services)
        await fillRevisionOneDraft(page, services)
        await saveRevisionOne(page, services)
        await verifyHistoryAndReload(page, services)
        await verifyExternalManuscriptState(services)
        assert.deepEqual(blocked, [])
        await expect(page.getByTestId('manuscript-load-error')).toHaveCount(0)
        await expect(page.getByTestId('manuscript-error')).toHaveCount(0)
        await expect(page.getByTestId('manuscript-plan-error')).toHaveCount(0)
        await expect(page.getByTestId('manuscript-import-error')).toHaveCount(0)
        await expect(page.getByTestId('manuscript-view-error')).toHaveCount(0)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

test('CY-013 编辑器替换首秒：30 fps 样片替换第 0–30 帧并保留原音轨', { timeout: 240000 }, async () => {
  const services = await startEditorWebServices()
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, [
      new URL(services.platform.url).origin,
      new URL(services.simulator.url).origin,
    ])
    try {
      await runEditorFirstSecondFlow(page, services)
      await verifyEditorExternalState(services)
      assert.deepEqual(blocked, [])
      await expect(page.getByTestId('editor-error')).toHaveCount(0)
      await expect(page.getByTestId('editor-load-error')).toHaveCount(0)
      await expect(page.getByTestId('editor-preview-error')).toHaveCount(0)
      await expect(page.getByTestId('editor-asset-error')).toHaveCount(0)
    } finally {
      await context.close()
    }
  } finally {
    await browser?.close().catch(() => undefined)
    await services.close()
  }
})
