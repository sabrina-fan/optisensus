import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { act } from 'react'
import { useLibraryData } from '../app/workbench/[workbench]/projects/[projectId]/library/useLibraryData.ts'
import { useLocalSelection } from '../app/workbench/[workbench]/projects/[projectId]/library/useLocalSelectionState.ts'
import { useSelectionController } from '../app/workbench/[workbench]/projects/[projectId]/library/useSelectionController.ts'
import type { LibraryComparison, LibraryItem, LibraryJob } from '../lib/library-types.ts'
import {
  cleanupBrowserGlobals,
  deferred,
  fetchMock,
  jsonResponse,
  mountHook,
  waitFor,
  type Deferred,
  type HookHandle,
} from './ui-cy-library-state-harness.mts'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  cleanupBrowserGlobals()
})

type LocalSelectionInput = { base: string; onItemsChanged: () => Promise<void> }
type LocalSelectionHandle = HookHandle<LocalSelectionInput, ReturnType<typeof useLocalSelection>>

function comparisonOf(path: string): LibraryComparison {
  return {
    counts: { added: 1, changed: 0, unchanged: 0, removed: 0, ignored: 0 },
    files: [
      {
        relativePath: path,
        change: 'added',
        uploadRequired: true,
        kind: 'video',
        contentType: 'video/mp4',
        local: { size: 5, sha256: 'a'.repeat(64) },
        remote: null,
      },
    ],
    ignored: [],
  }
}

function libraryItemOf(id: string, relativePath = '合成.mp4'): LibraryItem {
  return {
    id,
    relativePath,
    fileName: relativePath,
    kind: 'video',
    category: 'hook',
    categoryLabel: '开场',
    purpose: 'footage',
    purposeLabel: '自动选镜',
    bookId: null,
    size: 5,
    sha256: 'a'.repeat(64),
    durationMs: 1000,
    width: 1280,
    height: 720,
    corrupt: false,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  }
}

function libraryJobOf(id: string): LibraryJob {
  return {
    id,
    bookId: 'aaaaaaaaaaaaaaaa',
    batchId: '',
    status: 'pending',
    shots: [],
    leaseExpiresAt: '2026-12-28T00:10:00.000Z',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
    committedAt: null,
    cancelledAt: null,
  }
}

async function chooseSelectionFiles(handle: LocalSelectionHandle, files: File[]): Promise<void> {
  await act(async () => {
    await handle.latest().chooseFiles(files)
  })
}

async function startUpload(handle: LocalSelectionHandle): Promise<{ pending: Promise<void> }> {
  let pending!: Promise<void>
  await act(async () => {
    pending = handle.latest().uploadSelected()
  })
  return { pending }
}

async function resolvePending<T>(upload: Deferred<T>, value: T, pending: Promise<void>): Promise<void> {
  await act(async () => {
    upload.resolve(value)
    await pending
  })
}

async function settleReact(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  })
}

test('素材目录切换后旧上传不能清空新上传锁或触发新项目刷新', async () => {
  const uploadA = deferred<Response>()
  const uploadB = deferred<Response>()
  const mock = fetchMock({
    'POST /a/selection/compare': () => jsonResponse({ comparison: comparisonOf('a.mp4') }),
    'POST /b/selection/compare': () => jsonResponse({ comparison: comparisonOf('b.mp4') }),
    'POST /a/items': () => uploadA.promise,
    'POST /b/items': () => uploadB.promise,
  })
  globalThis.fetch = mock.fetch
  let itemChanges = 0
  const onItemsChanged = async (): Promise<void> => {
    itemChanges += 1
  }
  const handle = await mountHook(
    (input: LocalSelectionInput) => useLocalSelection(input.base, input.onItemsChanged),
    { base: '/a', onItemsChanged },
  )
  const fileA = new File([new Uint8Array([1, 2, 3, 4, 5])], 'a.mp4', { type: 'video/mp4' })
  const fileB = new File([new Uint8Array([6, 7, 8, 9, 10])], 'b.mp4', { type: 'video/mp4' })
  try {
    await chooseSelectionFiles(handle, [fileA])
    const { pending: pendingA } = await startUpload(handle)
    await waitFor(() => mock.count('POST', '/a/items') === 1)
    await handle.rerender({ base: '/b', onItemsChanged })
    await waitFor(() => handle.latest().comparison === null && handle.latest().uploading === false)
    await chooseSelectionFiles(handle, [fileB])
    const { pending: pendingB } = await startUpload(handle)
    await waitFor(() => mock.count('POST', '/b/items') === 1)

    await resolvePending(
      uploadA,
      jsonResponse({ uploaded: true, item: libraryItemOf('item-a', 'a.mp4') }),
      pendingA,
    )
    assert.equal(handle.latest().uploading, true)
    assert.equal(handle.latest().comparison?.files[0]?.relativePath, 'b.mp4')
    assert.equal(itemChanges, 0)
    assert.equal(mock.count('POST', '/a/selection/compare'), 1)

    await act(async () => {
      await handle.latest().uploadSelected()
    })
    assert.equal(mock.count('POST', '/b/items'), 1)

    await resolvePending(
      uploadB,
      jsonResponse({ uploaded: true, item: libraryItemOf('item-b', 'b.mp4') }),
      pendingB,
    )
    await settleReact()
    assert.equal(mock.count('POST', '/b/items'), 1)
    assert.equal(itemChanges, 1)
    assert.equal(handle.latest().uploading, false)
    assert.match(handle.latest().notice ?? '', /已上传 1 个/u)
  } finally {
    await handle.unmount()
  }
})

test('同一素材连续删除只发送一次删除请求并保持逐项忙碌状态', async () => {
  const deleting = deferred<Response>()
  const mock = fetchMock({
    'GET /lib/items': ({ call }) =>
      jsonResponse({ items: call === 1 ? [libraryItemOf('item-1')] : [], options: {} }),
    'DELETE /lib/items/item-1': () => deleting.promise,
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook(useLibraryData, '/lib')
  try {
    await waitFor(() => handle.latest().loading === false && handle.latest().items.length === 1)
    let first!: Promise<void>
    let second!: Promise<void>
    await act(async () => {
      first = handle.latest().remove('item-1')
      second = handle.latest().remove('item-1')
    })
    await waitFor(() => mock.count('DELETE', '/lib/items/item-1') === 1)
    assert.equal(handle.latest().busyItemIds.has('item-1'), true)
    await resolvePending(
      deleting,
      jsonResponse({ status: 'ok' }),
      Promise.all([first, second]).then(() => undefined),
    )
    await settleReact()
    assert.equal(mock.count('DELETE', '/lib/items/item-1'), 1)
    assert.equal(handle.latest().busyItemIds.size, 0)
    assert.deepEqual(handle.latest().items, [])
  } finally {
    await handle.unmount()
  }
})

test('选镜准备跨项目切换后忽略旧回执并保留新项目结果', async () => {
  const preparingA = deferred<Response>()
  const mock = fetchMock({
    'POST /a/selection/prepare': () => preparingA.promise,
    'POST /b/selection/prepare': () => jsonResponse({ job: libraryJobOf('job-b') }),
  })
  globalThis.fetch = mock.fetch
  const handle = await mountHook(
    (base: string) => useSelectionController(base, 'aaaaaaaaaaaaaaaa'),
    '/a' as string,
  )
  try {
    let first!: Promise<void>
    let second!: Promise<void>
    await act(async () => {
      first = handle.latest().runPrepare()
      second = handle.latest().runPrepare()
    })
    await waitFor(() => mock.count('POST', '/a/selection/prepare') === 1)
    assert.equal(handle.latest().preparing, true)
    await handle.rerender('/b')
    await act(async () => {
      await handle.latest().runPrepare()
    })
    assert.deepEqual(
      handle.latest().jobs.map((job) => job.id),
      ['job-b'],
    )
    await resolvePending(
      preparingA,
      jsonResponse({ job: libraryJobOf('job-a') }),
      Promise.all([first, second]).then(() => undefined),
    )
    await settleReact()
    assert.equal(mock.count('POST', '/a/selection/prepare'), 1)
    assert.deepEqual(
      handle.latest().jobs.map((job) => job.id),
      ['job-b'],
    )
    assert.equal(handle.latest().preparing, false)
  } finally {
    await handle.unmount()
  }
})
