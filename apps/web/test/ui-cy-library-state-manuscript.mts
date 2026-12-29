import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { act } from 'react'
import { useManuscriptDocuments } from '../app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-documents.ts'
import { useManuscriptWorkspace } from '../app/workbench/[workbench]/projects/[projectId]/manuscript/use-manuscript-workspace.ts'
import type { ManuscriptRevisionDetail, ManuscriptState } from '../lib/manuscript-types.ts'
import {
  cleanupBrowserGlobals,
  deferred,
  fetchMock,
  jsonResponse,
  mountHook,
  requestUrl,
  waitFor,
} from './ui-cy-library-state-harness.mts'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  cleanupBrowserGlobals()
})

function snapshotOf(text: string) {
  return {
    formatVersion: 1 as const,
    source: {
      format: 'txt' as const,
      fileName: '合成文案.txt',
      byteSize: Buffer.byteLength(text),
      parsedBy: 'browser' as const,
      digest: 'a'.repeat(64),
      charCount: text.length,
      text,
      paragraphs: [text],
    },
    timeline: { fps: 30, frameCount: 150, durationSeconds: 5 },
    alignment: { mode: 'aligned' as const, similarity: 1, corrections: [] },
    recognizedCues: [{ id: 'cue_1', fromFrame: 0, toFrame: 45, text }],
    cues: [
      {
        id: 'cue_1',
        fromFrame: 0,
        toFrame: 45,
        heardText: text,
        autoText: text,
        text,
        corrected: false,
        edited: false,
      },
    ],
    punctuation: { issues: [], clean: true },
    insertions: [],
  }
}

function detailOf(revision: number): ManuscriptRevisionDetail {
  const text = `修订 ${revision} 的正文。`
  return {
    revision,
    summary: {
      revision,
      kind: revision === 0 ? 'initial' : 'revision',
      description: `修订 ${revision}`,
      createdAt: '2026-12-28T00:00:00.000Z',
      createdByUserId: 'user-test',
      timeline: { fps: 30, frameCount: 150, durationSeconds: 5 },
      source: {
        format: 'txt',
        fileName: '合成文案.txt',
        byteSize: Buffer.byteLength(text),
        parsedBy: 'browser',
        digest: 'a'.repeat(64),
        charCount: text.length,
        paragraphCount: 1,
      },
      mode: 'aligned',
      similarity: 1,
      cueCount: 1,
      correctedCount: 0,
      editedCount: 0,
      punctuationIssueCount: 0,
      insertionCount: 0,
      planSegments: [],
    },
    snapshot: snapshotOf(text),
    plan: { fps: 30, frameCount: 150, durationSeconds: 5, segments: [] },
  }
}

function manuscriptState(revision: number): ManuscriptState {
  const details = Array.from({ length: revision + 1 }, (_, index) => detailOf(index))
  return {
    initialized: true,
    currentRevision: revision,
    revisions: details.map((detail) => detail.summary),
    active: details[revision] ?? detailOf(revision),
  }
}

function editorPayload() {
  return {
    status: 'ok',
    editor: { initialized: false, currentRevision: null, revisions: [], active: null },
  }
}

test('manuscript 迟到的旧修订回执不会覆盖较新的修订', async () => {
  const repairs = new Map<number, (detail: ManuscriptRevisionDetail) => void>()
  const state: ManuscriptState = {
    initialized: true,
    currentRevision: 0,
    revisions: [detailOf(0).summary, detailOf(1).summary, detailOf(2).summary],
    active: detailOf(0),
  }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = requestUrl(input)
    if (path.includes('/revisions/')) {
      const revision = Number(path.slice(path.lastIndexOf('/') + 1))
      return new Promise<Response>((resolve) => {
        repairs.set(revision, (detail) => resolve(jsonResponse({ detail })))
      })
    }
    if (path.endsWith('/manuscripts')) return jsonResponse({ manuscript: state })
    if (path.endsWith('/editor')) return jsonResponse(editorPayload())
    if (path.endsWith('/assets')) return jsonResponse({ assets: [] })
    throw new Error('未预期的请求：' + path)
  }) as typeof fetch
  const handle = await mountHook<null, ReturnType<typeof useManuscriptDocuments>>(
    () => useManuscriptDocuments('/manuscripts', '/editor', '/assets'),
    null,
  )
  try {
    await waitFor(() => handle.latest().manuscript !== null && handle.latest().loading === false)
    await act(async () => {
      handle.latest().selectRevision(1)
      handle.latest().selectRevision(2)
    })
    await waitFor(() => repairs.has(1) && repairs.has(2))
    await act(async () => {
      repairs.get(2)?.(detailOf(2))
    })
    await waitFor(() => handle.latest().viewDetail?.revision === 2 && handle.latest().viewBusy === false)
    await act(async () => {
      repairs.get(1)?.(detailOf(1))
    })
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    assert.equal(handle.latest().viewDetail?.revision, 2)
  } finally {
    await handle.unmount()
  }
})

test('manuscript 手动重载不会被更早的初始化回执覆盖', async () => {
  const states = [deferred<Response>(), deferred<Response>()]
  const editors = [deferred<Response>(), deferred<Response>()]
  const assets = [deferred<Response>(), deferred<Response>()]
  const mock = fetchMock({
    'GET /manuscripts': ({ call }) => states[call - 1]!.promise,
    'GET /editor': ({ call }) => editors[call - 1]!.promise,
    'GET /assets': ({ call }) => assets[call - 1]!.promise,
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook(
    (input: { base: string; editorBase: string; assetsBase: string }) =>
      useManuscriptDocuments(input.base, input.editorBase, input.assetsBase),
    { base: '/manuscripts', editorBase: '/editor', assetsBase: '/assets' },
  )
  try {
    await waitFor(
      () =>
        mock.count('GET', '/manuscripts') === 1 &&
        mock.count('GET', '/editor') === 1 &&
        mock.count('GET', '/assets') === 1,
    )
    let reloading!: Promise<string | null>
    await act(async () => {
      reloading = handle.latest().reloadAll()
    })
    await waitFor(
      () =>
        mock.count('GET', '/manuscripts') === 2 &&
        mock.count('GET', '/editor') === 2 &&
        mock.count('GET', '/assets') === 2,
    )
    await act(async () => {
      states[1]!.resolve(jsonResponse({ manuscript: manuscriptState(1) }))
      editors[1]!.resolve(jsonResponse(editorPayload()))
      assets[1]!.resolve(jsonResponse({ assets: [] }))
      await reloading
    })
    await waitFor(
      () => handle.latest().manuscript?.currentRevision === 1 && handle.latest().loading === false,
    )
    await act(async () => {
      states[0]!.resolve(jsonResponse({ manuscript: manuscriptState(0) }))
      editors[0]!.resolve(jsonResponse(editorPayload()))
      assets[0]!.resolve(jsonResponse({ assets: [] }))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    assert.equal(handle.latest().manuscript?.currentRevision, 1)
    assert.equal(handle.latest().viewDetail?.revision, 1)
  } finally {
    await handle.unmount()
  }
})

test('manuscript 连续保存只提交一次且回执更新当前修订', async () => {
  const save = deferred<Response>()
  const mock = fetchMock({
    'GET /m/manuscripts': () => jsonResponse({ manuscript: manuscriptState(0) }),
    'GET /m/editor': () => jsonResponse(editorPayload()),
    'GET /m/assets': () => jsonResponse({ assets: [] }),
    'POST /m/manuscripts/revisions': () => save.promise,
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook(
    (input: { base: string; editorBase: string; assetsBase: string }) =>
      useManuscriptWorkspace(input.base, input.editorBase, input.assetsBase),
    { base: '/m/manuscripts', editorBase: '/m/editor', assetsBase: '/m/assets' },
  )
  try {
    await waitFor(
      () =>
        handle.latest().documents.manuscript?.currentRevision === 0 &&
        handle.latest().documents.loading === false &&
        handle.latest().draft.source !== null,
    )
    let first!: Promise<void>
    let second!: Promise<void>
    await act(async () => {
      first = handle.latest().save()
      second = handle.latest().save()
    })
    await waitFor(() => mock.count('POST', '/m/manuscripts/revisions') === 1)
    assert.equal(handle.latest().busy, true)
    await act(async () => {
      save.resolve(jsonResponse({ manuscript: manuscriptState(1) }))
      await Promise.all([first, second])
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    assert.equal(mock.count('POST', '/m/manuscripts/revisions'), 1)
    assert.equal(handle.latest().documents.manuscript?.currentRevision, 1)
    assert.match(handle.latest().notice ?? '', /修订 1/u)
    assert.equal(handle.latest().busy, false)
  } finally {
    await handle.unmount()
  }
})
