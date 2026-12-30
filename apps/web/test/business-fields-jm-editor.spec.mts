import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  applyExpiredThenAuthorized,
  createDraft,
  editAndSave,
  loginNarration,
  reloadAndReopen,
} from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { getJm015Task } from './support/jm-015-web-flow.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

function recordEditorWrites(page: Page) {
  const writes: unknown[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'PUT' && /\/jm\/tasks\/[^/]+$/u.test(path)) writes.push(request.postDataJSON())
    if (request.method() === 'POST' && path.endsWith('/save-as-template')) writes.push('template')
  })
  return writes
}

function expectTemplateMedia(
  saved: Awaited<ReturnType<typeof getJm015Task>>,
  before: Awaited<ReturnType<typeof getJm015Task>>,
) {
  const media = before.media as Record<string, { sha256: string }>
  for (const role of ['person', 'voice']) {
    expect(saved.media).toMatchObject({ [role]: { sha256: media[role]!.sha256 } })
  }
}

test('JM-001/002/015 口播修订只写一次，重开另存模板保留新参数及人物、音色', async ({ page }, info) => {
  const s = await startNarrationWebServices({ batch: 'jmfields', screenshotDir: info.outputPath('fields') })
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.assetsBase])
    await loginNarration(page, s)
    await openNarrationPage(page, s, true)
    const writes = recordEditorWrites(page)
    const id = await createDraft(page)
    await applyExpiredThenAuthorized(page, s)
    const before = await getJm015Task(s, id)
    expect(before).toMatchObject({
      version: 2,
      modelParameters: { prompt: '合成口播提示', duration: 12, ratio: '480p', muted: true },
      media: {
        person: { sourceLibraryId: s.authorizedLibraryId, sha256: expect.stringMatching(/^[a-f0-9]{64}$/u) },
        voice: { sourceLibraryId: s.authorizedLibraryId, sha256: expect.stringMatching(/^[a-f0-9]{64}$/u) },
      },
    })
    await editAndSave(page, id)
    await reloadAndReopen(page, s, id)
    const revision = {
      script: '合成口播文案第二版',
      scene: '合成口播场景第二版',
      speed: 2,
      modelProfileKey: 'video-primary',
      modelParameters: { prompt: '修订提示', duration: 20, ratio: '720p', muted: false },
      budget_cny: { currency: 'CNY', amount: '450.000000' },
    }
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ ...revision, expectedVersion: 2 })
    expect(writes[0]).not.toHaveProperty('budget')
    expect(await getJm015Task(s, id)).toMatchObject({ ...revision, version: 3, media: before.media })
    await clickAndAwait(
      page,
      page.getByTestId('narration-save-as-template'),
      'POST',
      '/save-as-template',
      200,
    )
    const saved = await getJm015Task(s, id)
    expect(saved).toMatchObject({ ...revision, version: 4 })
    expect(saved.libraryId).toBeTruthy()
    expect(saved.libraryId).not.toBe(s.authorizedLibraryId)
    expectTemplateMedia(saved, before)
    expect(writes).toHaveLength(2)
    expect(writes[1]).toBe('template')
    expect(s.simulator.operations).toHaveLength(0)
    expect(blocked).toEqual([])
    await s.screenshot(page, 'template.png')
  } finally {
    await s.close()
  }
})
