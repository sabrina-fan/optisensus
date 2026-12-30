import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { RemakePlanRun } from '../lib/remake-plan-types.ts'
import { downloadRemakeGrant, requestRemakeGrant } from '../lib/remake-plan-client.ts'
import { downloadReplicaGrant } from '../app/ic-015/remake/remake-replica-run-operations.ts'
import type { ReplicaRuntime, ReplicaScope } from '../app/ic-015/remake/remake-replica-runtime.ts'

test('IC-015 授权必须是当前结果的有效下载地址，拒绝时不读取文件', async () => {
  const original = globalThis.fetch
  const grant = {
    method: 'GET',
    purpose: 'transfer',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    versionId: 'v1',
    url: 'https://example.invalid/result',
    bytes: 10,
    fileName: 'result.mp4',
    contentType: 'video/mp4',
    sha256: 'a'.repeat(64),
  }
  const calls: string[] = []
  let response = grant
  globalThis.fetch = async (url, init) => {
    if (typeof url !== 'string') throw new Error('下载授权应使用相对路径')
    calls.push(init?.method + ' ' + url)
    return Response.json({ status: 'ok', grant: response })
  }
  const request = () => requestRemakeGrant('ws', 'project', 'plan', 'run', 'v1')
  try {
    await expect(request()).resolves.toMatchObject({ ok: true, value: grant })
    for (const patch of [
      { versionId: 'v2' },
      { purpose: 'preview' },
      { method: 'POST' },
      { expiresAt: '2020-01-01T00:00:00Z' },
      { url: 'data:text/plain,invalid' },
      { sha256: '' },
    ]) {
      response = { ...grant, ...patch }
      await expect(request()).resolves.toMatchObject({
        ok: false,
        error: { code: 'REMAKE_RESPONSE_INVALID' },
      })
    }
    expect(calls).toEqual(
      Array(7).fill(
        'POST /api/workbench/workspaces/ws/workbenches/ic/projects/project/remake-plans/plan/runs/run/download-grants',
      ),
    )
  } finally {
    globalThis.fetch = original
  }
})

const downloadBytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4])
const downloadGrant = {
  method: 'GET',
  purpose: 'transfer',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  versionId: 'v1',
  url: 'https://example.invalid/result',
  bytes: downloadBytes.byteLength,
  fileName: 'result.zip',
  contentType: 'application/zip',
  sha256: createHash('sha256').update(downloadBytes).digest('hex'),
}

test('IC-015 下载只读取当前版本有效授权，错版与过期不请求', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return Response.json({ status: 'ok', grant: downloadGrant })
  }
  try {
    await expect(downloadRemakeGrant(downloadGrant, 'v2')).resolves.toMatchObject({
      ok: false,
      error: { code: 'REMAKE_GRANT_INVALID' },
    })
    await expect(
      downloadRemakeGrant({ ...downloadGrant, expiresAt: '2020-01-01T00:00:00Z' }, 'v1'),
    ).resolves.toMatchObject({ ok: false, error: { code: 'REMAKE_GRANT_INVALID' } })
    expect(calls).toBe(0)
  } finally {
    globalThis.fetch = original
  }
})

async function deniedDownloadCalls() {
  const originalFetch = globalThis.fetch
  const originalCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  const calls: { url: string; init?: RequestInit | undefined }[] = []
  const downloads: string[] = []
  let response = Response.json({ code: 'GRANT_INVALID' }, { status: 403 })
  globalThis.fetch = async (url, init) => {
    if (typeof url !== 'string') throw new Error('下载授权应使用字符串地址')
    calls.push({ url, init })
    return response
  }
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: () => {
      downloads.push('blob:test')
      return 'blob:test'
    },
  })
  try {
    const altered = downloadBytes.slice()
    altered[0] = 0x00
    const cases: [Response, Record<string, unknown>][] = [
      [response, { status: 403, code: 'REMAKE_GRANT_INVALID' }],
      [
        new Response(downloadBytes, { status: 200, headers: { 'content-type': 'text/plain' } }),
        { code: 'REMAKE_DOWNLOAD_INVALID' },
      ],
      [
        new Response(downloadBytes.subarray(0, 2), {
          status: 200,
          headers: { 'content-type': 'application/zip' },
        }),
        { code: 'REMAKE_DOWNLOAD_INVALID' },
      ],
      [
        new Response(altered, { status: 200, headers: { 'content-type': 'application/zip' } }),
        { code: 'REMAKE_DOWNLOAD_INVALID' },
      ],
    ]
    for (const [next, error] of cases) {
      response = next
      await expect(downloadRemakeGrant(downloadGrant, 'v1')).resolves.toMatchObject({
        ok: false,
        error,
      })
    }
    return { calls, downloads }
  } finally {
    globalThis.fetch = originalFetch
    if (originalCreate) Object.defineProperty(URL, 'createObjectURL', originalCreate)
    else Reflect.deleteProperty(URL, 'createObjectURL')
  }
}

test('IC-015 下载拒绝撤权与内容不符响应且不触发保存', async () => {
  const { calls, downloads } = await deniedDownloadCalls()
  expect(downloads).toEqual([])
  expect(calls).toHaveLength(4)
  for (const call of calls) {
    expect(call.url).toBe(downloadGrant.url)
    expect(call.init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
  }
})

function installSaveProbe() {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const originalCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  const originalRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  let clicks = 0
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      body: { append() {} },
      createElement() {
        return {
          style: {},
          click() {
            clicks += 1
          },
          remove() {},
        }
      },
    },
  })
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: () => 'blob:test',
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: () => undefined,
  })
  return {
    get clicks() {
      return clicks
    },
    restore() {
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
      else Reflect.deleteProperty(globalThis, 'document')
      if (originalCreate) Object.defineProperty(URL, 'createObjectURL', originalCreate)
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) Object.defineProperty(URL, 'revokeObjectURL', originalRevoke)
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    },
  }
}

function responseChangingDuringDigest(alter: () => void, bytes = downloadBytes): Response {
  const response = new Response(bytes, {
    status: 200,
    headers: { 'content-type': 'application/zip' },
  })
  const originalBlob = response.blob.bind(response)
  response.blob = async () => {
    const blob = await originalBlob()
    const originalSlice = blob.slice.bind(blob)
    blob.slice = (...args) => {
      alter()
      return originalSlice(...args)
    }
    return blob
  }
  return response
}

test('IC-015 摘要校验完成后正常只保存一次', async () => {
  const originalFetch = globalThis.fetch
  const probe = installSaveProbe()
  globalThis.fetch = async () =>
    new Response(downloadBytes, {
      status: 200,
      headers: { 'content-type': 'application/zip' },
    })
  try {
    await expect(downloadRemakeGrant(downloadGrant, 'v1')).resolves.toMatchObject({ ok: true })
    expect(probe.clicks).toBe(1)
  } finally {
    globalThis.fetch = originalFetch
    probe.restore()
  }
})

test('IC-015 摘要校验期间过期或取消时不保存', async () => {
  const originalFetch = globalThis.fetch
  const originalNow = Date.now
  const probe = installSaveProbe()
  const origin = 2_000_000
  let moment = origin
  const grant = {
    ...downloadGrant,
    expiresAt: new Date(origin + 60_000).toISOString(),
  }
  try {
    Date.now = () => moment
    globalThis.fetch = async () =>
      responseChangingDuringDigest(() => {
        moment = origin + 120_000
      })
    await expect(downloadRemakeGrant(grant, 'v1')).resolves.toMatchObject({
      ok: false,
      error: { code: 'REMAKE_GRANT_INVALID' },
    })
    expect(probe.clicks).toBe(0)

    const controller = new AbortController()
    moment = origin
    globalThis.fetch = async () => responseChangingDuringDigest(() => controller.abort())
    await expect(downloadRemakeGrant(grant, 'v1', controller.signal)).resolves.toMatchObject({
      ok: false,
      error: { code: 'REMAKE_DOWNLOAD_CANCELLED' },
    })
    expect(probe.clicks).toBe(0)
  } finally {
    globalThis.fetch = originalFetch
    Date.now = originalNow
    probe.restore()
  }
})

function replicaRuntimeForRace(mode: 'scope' | 'run') {
  const scope: ReplicaScope = { workspaceId: 'w1', projectId: 'p1', referenceId: 'ref1' }
  const run = { runId: 'r1', status: 'succeeded', outputVersionId: 'v1' } as RemakePlanRun
  const other = { runId: 'r2', status: 'succeeded', outputVersionId: 'v2' } as RemakePlanRun
  const state = { current: true, selectedRunId: 'r1', runs: [run, other] }
  const runtime = {
    get grant() {
      return downloadGrant
    },
    get selectedRunId() {
      return state.selectedRunId
    },
    grantRef: { current: downloadGrant },
    selectedRunIdRef: {
      get current() {
        return state.selectedRunId
      },
    },
    detailRef: {
      get current() {
        return { runs: state.runs } as ReplicaRuntime['detailRef']['current']
      },
    },
    scopeRef: { current: scope },
    busyRef: { current: null },
    isCurrent: () => state.current,
    canWriteNow: () => state.current,
    beginBusy() {
      return true
    },
    endBusy() {},
    setStatus() {},
    setGrant() {},
    reportFailure() {},
  }
  return {
    runtime: runtime as unknown as ReplicaRuntime,
    alter: () => {
      if (mode === 'scope') state.current = false
      else state.selectedRunId = 'r2'
    },
  }
}

test('IC-015 摘要校验期间运行或项目失效时不保存', async () => {
  const originalFetch = globalThis.fetch
  const probe = installSaveProbe()
  const race = replicaRuntimeForRace('run')
  globalThis.fetch = async () => responseChangingDuringDigest(race.alter)
  try {
    await downloadReplicaGrant(race.runtime)
    expect(probe.clicks).toBe(0)
    const scopeRace = replicaRuntimeForRace('scope')
    globalThis.fetch = async () => responseChangingDuringDigest(scopeRace.alter)
    await downloadReplicaGrant(scopeRace.runtime)
    expect(probe.clicks).toBe(0)
  } finally {
    globalThis.fetch = originalFetch
    probe.restore()
  }
})
