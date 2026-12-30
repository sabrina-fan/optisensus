import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { generationHistory, voiceClone } from '../lib/business-api/ic.ts'
import { installGlobal, root, test, target } from './business-ic-canvas-offline.mts'
import { historyAccount, signal } from './business-ic-history-voice-fixtures.mts'
import {
  createHistoryGuard,
  createHistoryLoop,
  expectAfterMediaRejected,
  expectBadMediaRejected,
  expectInvalidGrantRejected,
  type HistoryHttp,
} from './business-ic-history-voice-history.mts'
import { createPreviewHarness, previewRejections } from './business-ic-history-voice-preview.mts'
import { createVoiceSharedHarness } from './business-ic-history-voice-shared.mts'
import { buildIcScripts, installStaticIcRoute } from './business-ic-history-voice-static.mts'

async function expectPreviewResult(
  http: HistoryHttp,
  preview: ReturnType<typeof createPreviewHarness>,
  clip: Awaited<ReturnType<typeof voiceClone.previewAudio>>,
) {
  expect(clip.blob.type).toBe(preview.audio.contentType)
  expect(clip.blob.size).toBe(preview.audio.byteSize)
  expect(Buffer.from(await clip.blob.arrayBuffer()).equals(Buffer.from(preview.audioBytes))).toBe(true)
  expect(clip.expires).toBeGreaterThan(Date.now())
  expect(preview.previewPosts).toBe(1)
  expect(preview.mediaReads).toBe(1)
  expect(preview.mediaInit).toMatchObject({
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  expect(http.calls.find(([method, path]) => method === 'POST' && path === preview.previewPath)).toEqual([
    'POST',
    preview.previewPath,
    { ...preview.source, ...preview.order },
  ])
  const previewIndex = http.calls.findIndex(([, path]) => path === preview.previewPath)
  const mediaIndex = http.calls.findIndex(
    ([, path]) => path === 'https://media.invalid/voice.wav?sig=synthetic',
  )
  expect(http.calls.slice(0, previewIndex)).toContainEqual(['GET', preview.assets])
  expect(http.calls.slice(mediaIndex + 1)).toContainEqual(['GET', preview.assets])
  expect(
    http.calls.filter(
      ([method, path]) =>
        method === 'POST' && (path === preview.synthesizePath || path === preview.recoverPath),
    ),
  ).toHaveLength(0)
}

for (const kind of ['image', 'video'] as const) {
  test('IC 共享历史 ' + kind + ' 按游标和行版本写入，取件类型或长度错误不落盘', async ({ http }) => {
    const fixture = createHistoryLoop(http, kind)
    const page = await generationHistory.loadHistory(fixture.scope, 'normal', 'a+/=', [], signal())
    expect(page.items).toEqual([fixture.row])
    await generationHistory.changeHistory(fixture.scope, 'hide', page.items, signal())
    const restore = installGlobal('location', new URL('https://app.invalid'))
    try {
      for (const contentType of [fixture.file.contentType, 'text/html']) {
        fixture.setType(contentType)
        await expect(
          generationHistory.downloadHistory(fixture.scope, fixture.row, fixture.file, signal()),
        ).rejects.toBeInstanceOf(generationHistory.HistoryFailure)
      }
    } finally {
      restore()
    }
    const visibility = ['POST', fixture.base + '/visibility', { kind, ids: ['order'] }]
    const read = [
      ['GET', historyAccount],
      visibility,
      ['POST', fixture.grant, { purpose: 'transfer' }],
      ['GET', 'https://media.invalid/file?sig=synthetic'],
    ]
    expect(http.calls).toEqual([
      ['GET', historyAccount],
      ['GET', fixture.list],
      visibility,
      ['GET', historyAccount],
      ['GET', historyAccount],
      ['POST', fixture.base, { kind, action: 'hide', items: [{ id: 'order', version: 7 }] }],
      ...read,
      ...read,
    ])
    expect(fixture.fetches).toHaveLength(2)
    for (const init of fixture.fetches)
      expect(init).toMatchObject({ redirect: 'error', cache: 'no-store', credentials: 'omit' })
  })
}

test('IC 共享历史下载拒绝错版、过期与不安全授权，取回后失效不落盘', async ({ http }) => {
  const guard = createHistoryGuard(http)
  try {
    for (const candidate of guard.invalidGrants()) {
      guard.prepareGrant(candidate)
      await expect(
        generationHistory.downloadHistory(guard.scope, guard.row, guard.file, signal()),
      ).rejects.toBeInstanceOf(generationHistory.HistoryFailure)
      expectInvalidGrantRejected(guard.calls, guard.mediaReads, guard.grantPath)
    }
    for (const bad of ['bad-size', 'bad-type'] as const) {
      guard.prepareMode(bad)
      await expect(
        generationHistory.downloadHistory(guard.scope, guard.row, guard.file, signal()),
      ).rejects.toBeInstanceOf(generationHistory.HistoryFailure)
      expectBadMediaRejected(guard.calls, guard.mediaReads)
    }
    guard.prepareMode('revoked-after-media')
    await expect(
      generationHistory.downloadHistory(guard.scope, guard.row, guard.file, signal()),
    ).rejects.toMatchObject({ status: 409 })
    expectAfterMediaRejected(guard.calls, guard.mediaReads)
    guard.prepareMode('expired-after-media', true)
    await expect(
      generationHistory.downloadHistory(guard.scope, guard.row, guard.file, signal()),
    ).rejects.toBeInstanceOf(generationHistory.HistoryFailure)
    expectAfterMediaRejected(guard.calls, guard.mediaReads)
  } finally {
    guard.restore()
  }
})

test('IC-003 共享试听绑定复刻原单，拒绝错版过期且不重复合成', async ({ http }) => {
  const preview = createPreviewHarness(http)
  try {
    const expected = await voiceClone.synthesisRequest(
      preview.selection,
      'synthesize',
      preview.order,
      signal(),
      { previousId: undefined, beforeSend: () => undefined },
    )
    expect(
      http.calls.filter(([method, path]) => method === 'POST' && path === preview.synthesizePath),
    ).toHaveLength(1)
    preview.prepareSuccess()
    const clip = await voiceClone.previewAudio(preview.selection, preview.order, expected, signal())
    await expectPreviewResult(http, preview, clip)
    for (const [candidate, errorKind, expectedPreviewPosts, expectedMediaReads] of previewRejections) {
      preview.prepareReject(candidate)
      let failure: unknown
      try {
        await voiceClone.previewAudio(preview.selection, preview.order, expected, signal())
      } catch (error: unknown) {
        failure = error
      }
      if (errorKind === 'access') expect(failure).toBeInstanceOf(voiceClone.AccessChanged)
      else expect(failure).toBeInstanceOf(Error)
      expect(preview.previewPosts).toBe(expectedPreviewPosts)
      expect(preview.mediaReads).toBe(expectedMediaReads)
      expect(
        http.calls.filter(
          ([method, path]) =>
            method === 'POST' && (path === preview.synthesizePath || path === preview.recoverPath),
        ),
      ).toHaveLength(0)
      preview.resetReject()
    }
  } finally {
    preview.restore()
  }
})

test('IC-003 共享音色仅使用获准版本，拒绝旧修订和错单，撤权后不记单不提交', async ({ http }) => {
  const shared = createVoiceSharedHarness(http)
  const choices = await voiceClone.loadChoices(shared.scope, signal())
  expect(choices.samples).toEqual([{ assetId: 'a', versionId: 'v1', label: '合成 · v1 · 项目引用' }])
  expect(choices.synthesis.map((profile) => profile.profileKey)).toEqual(['clone'])
  await expect(
    voiceClone.voiceRequest(shared.selection, { op: 'refresh', expectedRevision: 2 }, signal()),
  ).rejects.toThrow('状态回执过期')
  let writes = 0
  const options = {
    previousId: 'original',
    beforeSend: () => {
      writes++
    },
  }
  await expect(
    voiceClone.synthesisRequest(shared.selection, 'recover', shared.order, signal(), options),
  ).rejects.toThrow('合成回执不匹配')
  shared.revoke()
  await expect(
    voiceClone.synthesisRequest(shared.selection, 'synthesize', shared.order, signal(), options),
  ).rejects.toBeInstanceOf(voiceClone.AccessChanged)
  expect(writes).toBe(1)
  const reads = [
    root + '/projects',
    shared.assets,
    shared.assets + '/a',
    root + '/models/capabilities',
    historyAccount,
  ].map((path) => ['GET', path])
  expect(http.calls).toEqual([
    ...reads,
    ...reads,
    ['POST', shared.base + 'refresh', { ...shared.source, expectedRevision: 2 }],
    ['GET', historyAccount],
    ...reads,
    ['POST', shared.base + 'recover', { ...shared.source, ...shared.order }],
    ['GET', historyAccount],
    ...reads,
  ])
})

test('IC 静态页面按版本下载历史产物，音色只查状态不发创建', async ({ page }) => {
  const scripts = await buildIcScripts()
  const fixture = await installStaticIcRoute(page, scripts)
  let downloads = 0
  page.on('download', () => downloads++)
  await page.goto(fixture.site)
  const [download, voice] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(
      async ({ path, target, accountKey, source, row, file }) => {
        const api = (await import(path)) as typeof import('../lib/business-api/ic.ts')
        const signal = new AbortController().signal
        await api.generationHistory.downloadHistory(
          { ...target, accountId: 'alice', kind: 'video' },
          row,
          file,
          signal,
        )
        return api.voiceClone.voiceRequest(
          { scope: { ...target, accountKey }, source },
          { op: 'lookup' },
          signal,
        )
      },
      {
        path: '/ic.js',
        target,
        accountKey: fixture.accountKey,
        source: fixture.source,
        row: fixture.row,
        file: fixture.file,
      },
    ),
  ])
  expect(download.suggestedFilename()).toBe(fixture.file.fileName)
  expect(await readFile(await download.path(), 'utf8')).toBe('v002')
  expect(downloads).toBe(1)
  expect(voice).toEqual({ revision: 5, state: 'ready' })
  const check = ['GET', historyAccount, null]
  const visible = ['POST', fixture.visibility, { kind: 'video', ids: ['order'] }]
  expect(fixture.calls).toEqual([
    check,
    visible,
    ['POST', fixture.grant, { purpose: 'transfer' }],
    ['GET', '/bytes?version=new', null],
    check,
    visible,
    check,
    ['POST', root + '/projects/p%2B1/speech/voice-clones/lookup', fixture.source],
    check,
  ])
})
