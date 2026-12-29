import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { act } from 'react'
import { useBookStudio } from '../app/workbench/[workbench]/projects/[projectId]/books/useBookStudio.ts'
import { useCreationBatchState } from '../app/workbench/[workbench]/projects/[projectId]/books/useStudioCreationBatchState.ts'
import { useScriptPairingWorkspace } from '../app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts'
import type { StudioBookDetail, StudioBookSummary } from '../lib/book-studio-client.ts'
import type { ScriptPairingBoard } from '../lib/script-pairing-types.ts'
import {
  cleanupBrowserGlobals,
  deferred,
  fetchMock,
  jsonResponse,
  mountHook,
  waitFor,
  type Deferred,
} from './ui-cy-library-state-harness.mts'
import './ui-cy-library-state-library.mts'
import './ui-cy-library-state-manuscript.mts'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  cleanupBrowserGlobals()
})

function pairingBoard(marker: string): ScriptPairingBoard {
  return {
    videos: [],
    scripts: [
      {
        scriptId: `script-${marker}`,
        fileName: `${marker}.txt`,
        stem: marker,
        format: 'txt',
        content: marker,
        sha256: 'b'.repeat(64),
        byteSize: marker.length,
        createdAt: '2026-12-28T00:00:00.000Z',
        updatedAt: '2026-12-28T00:00:00.000Z',
      },
    ],
    unmatchedScripts: [],
  }
}

function pairingBoardPayload(marker: string) {
  return { status: 'ok', board: pairingBoard(marker) }
}

function modelProfile(profileKey: string) {
  return {
    profileKey,
    purpose: 'speech.transcribe',
    displayName: profileKey,
    provider: 'synthetic',
    modelId: 'model',
    capabilities: ['speech.transcribe'],
    configVersion: 1,
    parameters: {},
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
  }
}

function bookSummaryOf(id: string): StudioBookSummary {
  return {
    id,
    title: `图书 ${id}`,
    author: '合成作者',
    version: 1,
    pageCount: 1,
    coverPage: 1,
    created: '2026-12-28T00:00:00.000Z',
  }
}

function bookDetailOf(id: string): StudioBookDetail {
  return {
    id,
    title: `图书 ${id}`,
    author: '合成作者',
    version: 1,
    pageCount: 1,
    created: '2026-12-28T00:00:00.000Z',
    updated: '2026-12-28T00:00:00.000Z',
    originalName: `${id}.pdf`,
    keywords: [],
    pages: [],
    ideas: [],
    drafts: [],
    activeDraft: null,
    coverPage: 1,
  }
}

function batchStatus(marker: string) {
  return {
    scheduler: { [marker]: 1 },
    cas: {},
    workRoot: `/tmp/${marker}`,
    workTempFiles: 0,
  }
}

type PairingInput = { workspaceId: string; projectId: string }
const pairingA = '/api/workbench/workspaces/ws-a/workbenches/cy/projects/proj-a/script-pairings'
const pairingB = '/api/workbench/workspaces/ws-b/workbenches/cy/projects/proj-b/script-pairings'
const modelsA = '/api/workbench/workspaces/ws-a/workbenches/cy/models/capabilities?purpose=speech.transcribe'
const modelsB = '/api/workbench/workspaces/ws-b/workbenches/cy/models/capabilities?purpose=speech.transcribe'
const saveA = `${pairingA}/videos/video-1/manuscript`

function pairingMock(save: Deferred<Response>, modelB?: Deferred<Response>) {
  return fetchMock({
    [`GET ${pairingA}`]: () => jsonResponse(pairingBoardPayload('board-a')),
    [`GET ${modelsA}`]: () => jsonResponse({ status: 'ok', profiles: [modelProfile('profile-a')] }),
    [`POST ${saveA}`]: () => save.promise,
    [`GET ${pairingB}`]: () => jsonResponse(pairingBoardPayload('board-b')),
    [`GET ${modelsB}`]: () =>
      modelB?.promise ?? jsonResponse({ status: 'ok', profiles: [modelProfile('profile-b')] }),
  })
}

test('原片配稿重复提交只执行一次', async () => {
  const save = deferred<Response>()
  const mock = pairingMock(save)
  globalThis.fetch = mock.fetch
  const handle = await mountHook(
    (input: PairingInput) => useScriptPairingWorkspace(input.workspaceId, input.projectId, true),
    { workspaceId: 'ws-a', projectId: 'proj-a' },
  )
  try {
    await waitFor(
      () => handle.latest().board?.scripts[0]?.fileName === 'board-a.txt' && handle.latest().busy === false,
    )
    let first!: Promise<void>
    let second!: Promise<void>
    await act(async () => {
      first = handle.latest().saveManuscript('video-1', '第一份')
      second = handle.latest().saveManuscript('video-1', '重复提交')
    })
    await waitFor(() => mock.count('POST', saveA) === 1)
    assert.equal(handle.latest().busy, true)
    await act(async () => {
      save.resolve(jsonResponse(pairingBoardPayload('saved-a')))
      await Promise.all([first, second])
    })
    assert.equal(handle.latest().board?.scripts[0]?.fileName, 'saved-a.txt')
    assert.equal(handle.latest().busy, false)
    assert.match(handle.latest().notice ?? '', /已保存手稿/u)
  } finally {
    await handle.unmount()
  }
})

test('原片配稿切项目后旧回执不改写新面板', async () => {
  const save = deferred<Response>()
  const modelB = deferred<Response>()
  const mock = pairingMock(save, modelB)
  globalThis.fetch = mock.fetch
  const handle = await mountHook(
    (input: PairingInput) => useScriptPairingWorkspace(input.workspaceId, input.projectId, true),
    { workspaceId: 'ws-a', projectId: 'proj-a' },
  )
  try {
    await waitFor(
      () =>
        handle.latest().board?.scripts[0]?.fileName === 'board-a.txt' &&
        handle.latest().model.selectedKey === 'profile-a' &&
        handle.latest().busy === false,
    )
    let staleSave!: Promise<void>
    await act(async () => {
      staleSave = handle.latest().saveManuscript('video-1', '切项目前的请求')
    })
    await waitFor(() => mock.count('POST', saveA) === 1)
    await handle.rerender({ workspaceId: 'ws-b', projectId: 'proj-b' })
    await waitFor(() => handle.latest().board?.scripts[0]?.fileName === 'board-b.txt')
    assert.deepEqual(handle.latest().model.capabilities, [])
    assert.equal(handle.latest().model.loading, true)
    assert.equal(handle.latest().busy, false)
    await act(async () => {
      modelB.resolve(jsonResponse({ status: 'ok', profiles: [modelProfile('profile-b')] }))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    await waitFor(() => handle.latest().model.selectedKey === 'profile-b')
    await act(async () => {
      save.resolve(jsonResponse(pairingBoardPayload('late-a')))
      await staleSave
    })
    assert.equal(mock.count('POST', saveA), 1)
    assert.equal(handle.latest().board?.scripts[0]?.fileName, 'board-b.txt')
    assert.equal(handle.latest().notice, null)
  } finally {
    await handle.unmount()
  }
})

test('创作批次状态在切书与连续刷新后只采用最新回执', async () => {
  const statusA = deferred<Response>()
  const statusB = [deferred<Response>(), deferred<Response>(), deferred<Response>()]
  const mock = fetchMock({
    'GET /api/books/book-a/creation/batch/status': () => statusA.promise,
    'GET /api/books/book-b/creation/batch/status': ({ call }) => statusB[call - 1]!.promise,
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook(
    (input: { base: string; bookId: string; catalog: null }) =>
      useCreationBatchState(input.base, input.bookId, input.catalog),
    { base: '/api/books', bookId: 'book-a', catalog: null },
  )
  const statusAUrl = '/api/books/book-a/creation/batch/status'
  const statusBUrl = '/api/books/book-b/creation/batch/status'
  try {
    await waitFor(() => mock.count('GET', statusAUrl) === 1)
    await handle.rerender({ base: '/api/books', bookId: 'book-b', catalog: null })
    await waitFor(() => mock.count('GET', statusBUrl) === 1)
    await act(async () => {
      statusB[0]!.resolve(jsonResponse({ batchStatus: batchStatus('book-b-current') }))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    await waitFor(() => handle.latest().status?.workRoot === '/tmp/book-b-current')
    await act(async () => {
      statusA.resolve(jsonResponse({ batchStatus: batchStatus('book-a-late') }))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    assert.equal(handle.latest().status?.workRoot, '/tmp/book-b-current')
    let older!: Promise<void>
    let newer!: Promise<void>
    await act(async () => {
      older = handle.latest().refreshStatus()
      newer = handle.latest().refreshStatus()
    })
    await waitFor(() => mock.count('GET', statusBUrl) === 3)
    await act(async () => {
      statusB[2]!.resolve(jsonResponse({ batchStatus: batchStatus('book-b-new') }))
      await newer
    })
    await waitFor(() => handle.latest().status?.workRoot === '/tmp/book-b-new')
    await act(async () => {
      statusB[1]!.resolve(jsonResponse({ batchStatus: batchStatus('book-b-old') }))
      await older
    })
    assert.equal(handle.latest().status?.workRoot, '/tmp/book-b-new')
  } finally {
    await handle.unmount()
  }
})

test('图书操作重复调用只执行一次', async () => {
  const pendingA = deferred<StudioBookDetail>()
  const mock = fetchMock({
    'GET /books-a': () => jsonResponse({ books: [bookSummaryOf('book-a')] }),
    'GET /books-a/book-a': () => jsonResponse({ book: bookDetailOf('book-a') }),
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook((base: string) => useBookStudio(base, true), '/books-a' as string)
  try {
    await waitFor(
      () =>
        handle.latest().shelf.book?.id === 'book-a' &&
        handle.latest().shelf.loading === false &&
        handle.latest().shelf.busy === null,
    )
    let actions = 0
    let running!: Promise<void>
    await act(async () => {
      running = handle.latest().run(
        '导入 A',
        () => {
          actions += 1
          return pendingA.promise
        },
        'A 已完成',
      )
      void handle.latest().run(
        '重复导入 A',
        () => {
          actions += 1
          return Promise.resolve(bookDetailOf('book-a-duplicate'))
        },
        '不应完成',
      )
    })
    assert.equal(actions, 1)
    await act(async () => {
      pendingA.resolve(bookDetailOf('book-a'))
      await running
    })
    assert.equal(handle.latest().shelf.notice, 'A 已完成')
    assert.equal(handle.latest().shelf.busy, null)
  } finally {
    await handle.unmount()
  }
})

test('图书操作完成后释放锁并允许再次执行', async () => {
  const mock = fetchMock({
    'GET /books-b': () => jsonResponse({ books: [bookSummaryOf('book-b')] }),
    'GET /books-b/book-b': () => jsonResponse({ book: bookDetailOf('book-b') }),
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook((base: string) => useBookStudio(base, true), '/books-b' as string)
  try {
    await waitFor(
      () =>
        handle.latest().shelf.book?.id === 'book-b' &&
        handle.latest().shelf.loading === false &&
        handle.latest().shelf.busy === null,
    )
    let completed = false
    await act(async () => {
      await handle.latest().run(
        '再次导入',
        async () => {
          completed = true
          return bookDetailOf('book-b')
        },
        '第二次已完成',
      )
    })
    assert.equal(completed, true)
    assert.equal(handle.latest().shelf.notice, '第二次已完成')
  } finally {
    await handle.unmount()
  }
})
