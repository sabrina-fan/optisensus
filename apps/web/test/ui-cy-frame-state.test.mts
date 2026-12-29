import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://127.0.0.1:3000/',
})

function defineGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

defineGlobal('window', dom.window)
defineGlobal('document', dom.window.document)
defineGlobal('navigator', dom.window.navigator)
defineGlobal('localStorage', dom.window.localStorage)
defineGlobal('HTMLElement', dom.window.HTMLElement)
defineGlobal('Node', dom.window.Node)
defineGlobal('Event', dom.window.Event)
defineGlobal('CustomEvent', dom.window.CustomEvent)
defineGlobal('MutationObserver', dom.window.MutationObserver)
defineGlobal('getComputedStyle', dom.window.getComputedStyle.bind(dom.window))
defineGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
  setTimeout(() => callback(Date.now()), 0),
)
defineGlobal('cancelAnimationFrame', (handle: number) => clearTimeout(handle))
defineGlobal('IS_REACT_ACT_ENVIRONMENT', true)

const originalFetch = globalThis.fetch
const { act, renderHook, waitFor } = await import('@testing-library/react')
const { useCallback, useState } = await import('react')
const { useStudioJobActions } =
  await import('../app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-job-actions.ts')
const { useStudioStateParts } =
  await import('../app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-workspace-controller.ts')
const { useStudioPreviewActions } =
  await import('../app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-preview-actions.ts')
const { useEditRevisionWorkspace } =
  await import('../app/workbench/[workbench]/projects/[projectId]/revisions/use-edit-revision-workspace.ts')
const { useRevisionUndoInput } =
  await import('../app/workbench/[workbench]/projects/[projectId]/revisions/revision-undo-input.ts')
const { useReferenceActions } =
  await import('../app/workbench/[workbench]/projects/[projectId]/reference-proposals/use-reference-actions.ts')
const { useReferenceRequestControl } =
  await import('../app/workbench/[workbench]/projects/[projectId]/reference-proposals/reference-request-control.ts')
const { useHistoryWorkspace } =
  await import('../app/workbench/[workbench]/projects/[projectId]/history/use-history-workspace.ts')

afterEach(() => {
  globalThis.fetch = originalFetch
})

function deferredResponse(
  status: number,
  body: unknown,
): {
  readonly response: Promise<Response>
  readonly resolve: () => void
} {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  return {
    resolve: release,
    response: gate.then(
      () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

const HASH = 'a'.repeat(64)
const CREATED_AT = '2026-01-01T00:00:00.000Z'

function historyEntry() {
  return {
    historyId: 'phv_1',
    versionNo: 1,
    title: '合成成片',
    styleName: '合成风格',
    category: '排版成片',
    fileName: 'synthetic.mp4',
    outputSha256: HASH,
    outputBytes: 2048,
    width: 160,
    height: 90,
    fps: 2,
    frames: 20,
    durationSeconds: 10,
    sourceEditId: 'edit_1',
    sourceFlowVersion: 1,
    sourceApprovalId: null,
    renderId: 'render_1',
    deleted: false,
    deletedAt: null,
    expiresAt: null,
    expired: false,
    restorable: true,
    purged: false,
    purgedAt: null,
    activeReferenceCount: 0,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function historyList(offset: number, nextOffset: number | null) {
  return {
    status: 'ok',
    history: {
      retentionDays: 60,
      deleted: false,
      query: '',
      version: null,
      total: 21,
      offset,
      nextOffset,
      entries: [historyEntry()],
    },
  }
}

function frameJobSourceFixture() {
  return {
    selectedSource: {
      assetId: 'ast_source',
      versionId: 'astv_source',
      fileName: 'source.mp4',
      sha256: 'a'.repeat(64),
      byteSize: 1024,
      contentType: 'video/mp4',
      kind: 'sample',
    },
    readiness: {
      status: 'ok',
      source: {
        assetId: 'ast_source',
        versionId: 'astv_source',
        fileName: 'source.mp4',
        sha256: 'a'.repeat(64),
        byteSize: 1024,
        objectVersion: 'obj_source',
        contentType: 'video/mp4',
      },
      display: {
        displayWidth: 1280,
        displayHeight: 720,
        rotation: 0,
        screenshotWidth: 1280,
        screenshotHeight: 720,
      },
      readiness: { state: 'locatable' },
    },
    sourceKind: 'sample',
  }
}

function setupFrameJobSubmit() {
  const deferred = deferredResponse(503, { message: '测试拒绝' })
  let createRequests = 0
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'POST') {
      createRequests += 1
      return deferred.response
    }
    throw new Error('测试只允许创建任务请求')
  }) as typeof fetch

  const { result } = renderHook(() => useStudioStateParts())
  const jobs = result.current.jobs
  const actions = renderHook(() =>
    useStudioJobActions({
      base: '/api/frame-studio',
      projectRevision: 3,
      source: frameJobSourceFixture() as never,
      player: {
        mapping: {},
        point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
      } as never,
      attachments: result.current.attachments as never,
      jobs,
      notice: result.current.notice,
      attachmentValidation: undefined,
      submitDisabledReason: '',
    }),
  )
  return { actions, result, deferred, requests: () => createRequests }
}

test('取帧批注快速双提交只产生一次创建任务请求', async () => {
  const { actions, result, deferred, requests } = setupFrameJobSubmit()

  let first!: Promise<void>
  let second!: Promise<void>
  act(() => {
    first = actions.result.current.handleSubmit()
    second = actions.result.current.handleSubmit()
  })

  assert.equal(requests(), 1, '同一 tick 的第二次点击不得再次创建任务')
  deferred.resolve()
  await act(async () => {
    await Promise.all([first, second])
  })
  assert.equal(requests(), 1)
  assert.equal(result.current.jobs.submitBusy, false)
})

test('取帧预览快速双提交只产生一次签发请求', async () => {
  const deferred = deferredResponse(503, { message: '测试拒绝' })
  let issueRequests = 0
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (requestUrl(input).endsWith('/preview-links') && init?.method === 'POST') {
      issueRequests += 1
      return deferred.response
    }
    throw new Error('测试只允许预览签发请求')
  }) as typeof fetch

  const { result } = renderHook(() => {
    const parts = useStudioStateParts()
    const actions = useStudioPreviewActions({
      base: '/api/frame-studio',
      jobs: parts.jobs,
      notice: parts.notice,
    })
    return { parts, actions }
  })
  act(() => {
    result.current.parts.jobs.activeJobIdRef.current = 'job_1'
    result.current.parts.jobs.setActiveJob({ jobId: 'job_1' } as never)
  })

  let first!: Promise<void>
  let second!: Promise<void>
  act(() => {
    first = result.current.actions.handleIssuePreview('issue')
    second = result.current.actions.handleIssuePreview('issue')
  })

  assert.equal(issueRequests, 1, '同一 tick 的第二次点击不得再次签发预览')
  deferred.resolve()
  await act(async () => {
    await Promise.all([first, second])
  })
  assert.equal(issueRequests, 1)
  assert.equal(result.current.parts.jobs.previewBusy, false)
})

test('参考片区间分析快速双提交只产生一次付费请求', async () => {
  const deferred = deferredResponse(503, { message: '测试拒绝' })
  let analyzeRequests = 0
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (requestUrl(input).endsWith('/analyses') && init?.method === 'POST') {
      analyzeRequests += 1
      return deferred.response
    }
    throw new Error('测试只允许区间分析请求')
  }) as typeof fetch

  const initialDocs = {
    assets: [{ assetId: 'asset_1', versionId: 'version_1' }],
    selectedAssetKey: 'asset_1:version_1',
    startSeconds: '0.5',
    endSeconds: '2',
    error: null as string | null,
    notice: null as string | null,
    busy: null as string | null,
  }
  const { result } = renderHook(() => {
    const [docs, setDocs] = useState(initialDocs)
    const patch = useCallback((changes: Partial<typeof initialDocs>) => {
      setDocs((current) => ({ ...current, ...changes }))
    }, [])
    const control = useReferenceRequestControl('reference-test')
    const actions = useReferenceActions('/api/reference', { ...docs, patch } as never, control)
    return { docs, actions }
  })

  let first = Promise.resolve()
  let second = Promise.resolve()
  act(() => {
    first = result.current.actions.analyze()
    second = result.current.actions.analyze()
  })

  assert.equal(analyzeRequests, 1, '同一 tick 的第二次分析不得再次调用付费接口')
  deferred.resolve()
  await act(async () => {
    await Promise.all([first, second])
  })
  assert.equal(analyzeRequests, 1)
  assert.equal(result.current.docs.busy, null)
})

test('修订撤销快速双提交只写一次且成功前不误判', async () => {
  const initial = {
    edit: { editId: 'edit_1', version: 1 },
    currentRevision: { revision: 1 },
  }
  const updated = {
    edit: { editId: 'edit_1', version: 2 },
    currentRevision: { revision: 2 },
  }
  const deferred = deferredResponse(200, { workspace: updated })
  let undoRequests = 0
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = requestUrl(input)
    if (url === '/api/auth/get-session') return jsonResponse(200, { user: { id: 'user_1' } })
    if (url === '/api/revision/revisions' && init?.method === undefined) {
      return jsonResponse(200, { workspace: initial })
    }
    if (url === '/api/revision/revisions/undo' && init?.method === 'POST') {
      undoRequests += 1
      return deferred.response
    }
    throw new Error('测试只允许修订工作区请求')
  }) as typeof fetch

  const { result } = renderHook(() => useEditRevisionWorkspace('/api/revision'))
  await waitFor(() => assert.ok(result.current.data))

  let first = Promise.resolve(false)
  let second = Promise.resolve(false)
  act(() => {
    first = result.current.undo('恢复上一版')
    second = result.current.undo('恢复上一版')
  })

  assert.equal(undoRequests, 1, '同一次双击不得生成两个撤销修订')
  deferred.resolve()
  await act(async () => {
    assert.deepEqual(await Promise.all([first, second]), [true, false])
  })
  assert.equal(undoRequests, 1)
  assert.equal(result.current.busy, null)
  assert.equal((result.current.data as typeof updated | null)?.currentRevision.revision, 2)
})

test('撤销失败保留用户输入的原因', async () => {
  let accept = false
  const { result } = renderHook(() => useRevisionUndoInput(async () => accept))
  act(() => result.current.setReason('需要复核这一版'))
  await act(async () => {
    await result.current.undo()
  })
  assert.equal(result.current.reason, '需要复核这一版')

  accept = true
  await act(async () => {
    await result.current.undo()
  })
  assert.equal(result.current.reason, '')
})

test('历史分页与访问链接快速双击各只发一次请求', async () => {
  const pageDeferred = deferredResponse(200, historyList(20, null))
  const accessDeferred = deferredResponse(503, { message: '测试拒绝' })
  let pageRequests = 0
  let accessRequests = 0
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = requestUrl(input)
    if (url.endsWith('/access') && init?.method === 'POST') {
      accessRequests += 1
      return accessDeferred.response
    }
    if (url.includes('offset=20') && init?.method === undefined) {
      pageRequests += 1
      return pageDeferred.response
    }
    if (url.endsWith('/history?limit=20') && init?.method === undefined) {
      return jsonResponse(200, historyList(0, 20))
    }
    throw new Error('测试只允许成片历史请求')
  }) as typeof fetch

  const { result } = renderHook(() => useHistoryWorkspace('/api/history'))
  await waitFor(() => assert.equal(result.current.list?.offset, 0))

  act(() => {
    result.current.goNextPage()
    result.current.goNextPage()
  })
  assert.equal(pageRequests, 1, '同一页的快速双击不得重复加载')
  pageDeferred.resolve()
  await waitFor(() => assert.equal(result.current.list?.offset, 20))

  let first = Promise.resolve()
  let second = Promise.resolve()
  act(() => {
    first = result.current.createAccess('phv_1', 'preview')
    second = result.current.createAccess('phv_1', 'preview')
  })
  assert.equal(accessRequests, 1, '同一访问链接动作不得重复签发')
  accessDeferred.resolve()
  await act(async () => {
    await Promise.all([first, second])
  })
  assert.equal(accessRequests, 1)
  assert.equal(result.current.busy, null)
})
