import { expect, test } from '@playwright/test'
import type { JmTaskBudgetMutationResult } from '../lib/narration-budget-types.ts'
import {
  downloads,
  library,
  models,
  narration,
  review,
  rounds,
  submissions,
  tasks,
  transcription,
} from '../lib/business-api/jm.ts'

const target = { workspaceId: 'w', projectId: 'p', taskId: 't' }
const root = '/api/workbench/workspaces/w/workbenches/jm'
const task = root + '/projects/p/jm/tasks/t'

test('JM-002、013 取消默认素材和按来源获取预览授权', async () => {
  const original = globalThis.fetch
  const calls: unknown[] = []
  globalThis.fetch = async (url, init) => {
    calls.push([url, init?.method, typeof init?.body === 'string' ? JSON.parse(init.body) : undefined])
    return Response.json({
      status: 'ok',
      defaultLibraryId: null,
      grant: {
        url: '/clip',
        versionId: 'asset',
        purpose: 'preview',
        method: 'GET',
        expiresAt: '2099-01-01T00:00:00Z',
      },
    })
  }
  try {
    const api = library.libraryApi('w')
    expect(await api.setDefault(null)).toBe(true)
    expect(await api.preview('lib', 'person')).toBe('/clip')
    const clip = await review.issueSegmentPreviewGrant('w', 'p', 't', 0, 's')
    expect(clip.url).toBe('/clip')
    expect(calls).toEqual([
      [root + '/jm/library/default', 'POST', { libraryId: null }],
      [root + '/jm/library/lib/media/person/read-grants', 'POST', { purpose: 'preview' }],
      [task + '/segments/0/read-grants', 'POST', { purpose: 'preview', versionId: 's' }],
    ])
  } finally {
    globalThis.fetch = original
  }
})

function syntheticPart(contentType: string) {
  const now = Math.floor(Date.now() / 1000)
  const window = [now, now + 50].join(';')
  const query = new URLSearchParams({
    'q-sign-algorithm': 'sha1',
    'q-ak': 'synthetic',
    'q-sign-time': window,
    'q-key-time': window,
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
    'q-signature': 'a'.repeat(40),
    'x-cos-security-token': 'synthetic',
  })
  return {
    url: 'https://synthetic-1234567890.cos.ap-beijing.myqcloud.com/part?' + query.toString(),
    headers: { 'content-type': contentType, 'x-cos-forbid-overwrite': 'true' },
    method: 'PUT',
    expiresAt: new Date((now + 50) * 1000).toISOString(),
  }
}

for (const source of ['素材库', '换片']) {
  test('JM-002、013 ' + source + '直传摘要错误时不登记、不回退', async () => {
    const file = new File(['abc'], 'sample.mp4', { type: 'video/mp4' })
    const base = source === '素材库' ? root + '/jm/library/lib/uploads' : task + '/segments/0/uploads'
    const url = 'https://synthetic.invalid/v1/cos/grants/g?sig=test&transport=cos-direct-v1'
    const direct = syntheticPart(file.type)
    const calls: unknown[] = []
    const original = globalThis.fetch
    let bytes = ''
    globalThis.fetch = async (path, init) => {
      calls.push([path, init?.method])
      if (path === base)
        return Response.json({
          status: 'ok',
          upload: {
            uploadId: 'u',
            libraryId: 'lib',
            role: 'person',
            fileName: file.name,
            contentType: file.type,
            byteSize: 3,
            partSizeBytes: 3,
            partCount: 1,
            uploadGrant: { url, method: 'PUT', expiresAt: '2099-01-01T00:00:00Z' },
          },
        })
      if (path === direct.url) {
        if (init?.body instanceof Blob) bytes = await init.body.text()
        return new Response(null, { status: 200 })
      }
      if (path === url + '&partNumber=1&action=prepare') return Response.json({ direct })
      return Response.json({ partNumber: 1, byteSize: 3, sha256: '0'.repeat(64) })
    }
    try {
      const upload =
        source === '素材库'
          ? library.libraryApi('w').upload('lib', 'person', file)
          : review.uploadSegmentClip({ ...target, index: 0, file })
      await expect(upload).rejects.toMatchObject({ code: 'UPLOAD_PART_MISMATCH' })
      expect(bytes).toBe('abc')
      expect(calls).toEqual([
        [base, 'POST'],
        [url + '&partNumber=1&action=prepare', 'POST'],
        [direct.url, 'PUT'],
        [url + '&partNumber=1&action=confirm', 'POST'],
      ])
    } finally {
      globalThis.fetch = original
    }
  })

  test('JM-002、013 ' + source + '旧授权续签返回其他会话时不重传也不登记', async () => {
    const original = globalThis.fetch
    const base = source === '素材库' ? root + '/jm/library/lib/uploads' : task + '/segments/0/uploads'
    const file = new File(['abc'], 'sample.mp4', { type: 'video/mp4' })
    const calls: unknown[] = []
    globalThis.fetch = async (url, init) => {
      calls.push([url, init?.method])
      if (init?.method === 'PUT') return new Response(null, { status: 403 })
      return Response.json({
        status: 'ok',
        upload: {
          uploadId: url === base ? 'first' : 'other',
          libraryId: 'lib',
          role: 'person',
          fileName: file.name,
          contentType: file.type,
          byteSize: 3,
          partSizeBytes: 3,
          partCount: 1,
          uploadGrant: {
            url: 'https://synthetic.invalid/part',
            method: 'PUT',
            expiresAt: '2099-01-01T00:00:00Z',
          },
        },
      })
    }
    try {
      const upload =
        source === '素材库'
          ? library.libraryApi('w').upload('lib', 'person', file)
          : review.uploadSegmentClip({ ...target, index: 0, file })
      await expect(upload).rejects.toMatchObject({ code: 'UPLOAD_GRANT_INVALID' })
      expect(calls).toEqual([
        [base, 'POST'],
        ['https://synthetic.invalid/part?partNumber=1', 'PUT'],
        [base + '/first/grant', 'POST'],
      ])
    } finally {
      globalThis.fetch = original
    }
  })
}

test('JM-009、010 缺价按分段准入，待对账不派单，丢回执按原键重试', async () => {
  const amount = { amount: '2.000000', currency: 'CNY' }
  const quote = {
    task: { id: 't', version: 2 },
    budget: {
      task_budget_cny: amount,
      available_amount_cny: amount,
      account: { available_amount: 2_000_000 },
      rows: [
        {
          index: 1,
          price_source: 'unknown',
          price_version: 'quote-2',
          can_reserve: true,
          estimated_amount: null,
          pricing_status: 'unverified',
          state: 'draft',
        },
      ],
    },
  } as JmTaskBudgetMutationResult
  const row = quote.budget.rows[0]!
  const api = narration.createNarrationApi('w', 'p')
  const storage = new Map<string, string>()
  const keys = {
    length: 0,
    key: () => null,
    clear: () => storage.clear(),
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  }
  const submit = () => submissions.submitQuotedNarrationGeneration(target, quote.task, 1, quote, keys)
  const original = globalThis.fetch
  const attempts: { idempotencyKey: string; expectedPriceVersion: string }[] = []
  globalThis.fetch = async (_, init) => {
    if (typeof init?.body === 'string') attempts.push(JSON.parse(init.body))
    throw new TypeError('模拟丢回执')
  }
  try {
    expect(api.segmentIssue(quote.budget, row)).toBeNull()
    row.cost_state = 'pending'
    await expect(submit()).rejects.toThrow()
    row.cost_state = null
    row.can_reserve = false
    await expect(submit()).rejects.toThrow()
    expect(attempts).toEqual([])
    row.can_reserve = true
    await expect(submit()).rejects.toMatchObject({ status: 0 })
    await expect(submit()).rejects.toMatchObject({ status: 0 })
    expect(attempts).toHaveLength(2)
    expect(attempts[0]?.expectedPriceVersion).toBe('quote-2')
    expect(attempts[0]?.idempotencyKey).toBeTruthy()
    expect(attempts[1]?.idempotencyKey).toBe(attempts[0]?.idempotencyKey)
  } finally {
    globalThis.fetch = original
  }
})

test('JM-013～015 用途、方法或时效不符的授权不得触发媒体下载', async () => {
  const original = globalThis.fetch
  const grant = {
    purpose: 'transfer',
    method: 'GET',
    expiresAt: '2099-01-01T00:00:00Z',
    versionId: 'v',
    url: '/media',
  }
  let reads = 0
  globalThis.fetch = async (url) => {
    if (url === grant.url) {
      reads++
      return new Response('video')
    }
    return Response.json({ status: 'ok', grant })
  }
  try {
    const file = await downloads.downloadFinalComposition(target, 'c')
    expect(await file.text()).toBe('video')
    grant.purpose = 'preview'
    await expect(downloads.downloadFinalComposition(target, 'c')).rejects.toThrow()
    await expect(
      rounds.fetchNarrationRoundReadGrant('w', 'p', 't', 'r', {
        kind: 'full_video',
        purpose: 'transfer',
      }),
    ).rejects.toThrow()
    grant.purpose = 'transfer'
    await expect(review.issueSegmentPreviewGrant('w', 'p', 't', 0, 's')).rejects.toThrow()
    await expect(tasks.fetchTailFrameReadGrant('w', 'p', 't')).rejects.toThrow()
    await expect(transcription.issuePreviewReadGrant('w', 'p', 't')).rejects.toThrow()
    grant.method = 'POST'
    await expect(downloads.downloadSegmentArchive(target, 1, 1)).rejects.toThrow()
    grant.method = 'GET'
    grant.expiresAt = '2000-01-01T00:00:00Z'
    await expect(downloads.downloadFinalComposition(target, 'c')).rejects.toThrow()
    expect(reads).toBe(1)
  } finally {
    globalThis.fetch = original
  }
})

test('JM-002、004 从即梦素材库和语音模型入口读取工作空间数据', async () => {
  const original = globalThis.fetch
  const paths: string[] = []
  globalThis.fetch = async (url) => {
    if (typeof url !== 'string') throw new Error('预期相对路径')
    paths.push(url)
    return Response.json(
      paths.length === 1
        ? { status: 'ok', libraries: [{ id: 'x', name: '样例' }] }
        : { status: 'ok', profiles: [] },
    )
  }
  try {
    expect(await library.libraryApi('w').trash()).toEqual([{ id: 'x', name: '样例' }])
    expect(await models.fetchSpeechModels('w', 'speech.analyze')).toEqual([])
    expect(paths).toEqual([root + '/jm/library/trash', root + '/models/capabilities?purpose=speech.analyze'])
  } finally {
    globalThis.fetch = original
  }
})

test('JM-013、014 第二段下载使用下标 1，成片授权被拒后不请求媒体', async () => {
  const original = globalThis.fetch
  const calls: unknown[] = []
  globalThis.fetch = async (url, init) => {
    if (typeof url !== 'string') throw new Error('预期相对路径')
    calls.push([url, init?.method, typeof init?.body === 'string' ? JSON.parse(init.body) : undefined])
    if (url === '/media') return new Response('segment')
    if (url.includes('/final-compositions/')) return new Response(null, { status: 403 })
    return Response.json({
      status: 'ok',
      grant: {
        purpose: 'transfer',
        method: 'GET',
        expiresAt: '2099-01-01T00:00:00Z',
        versionId: 'v',
        url: '/media',
      },
    })
  }
  try {
    const result = await downloads.downloadSegmentArchive(target, 2, 3)
    expect(result.fileName).toBe('segment-2-v3.mp4')
    expect(await result.blob.text()).toBe('segment')
    await expect(downloads.downloadFinalComposition(target, 'c')).rejects.toMatchObject({ status: 403 })
    expect(calls).toEqual([
      [task + '/segments/1/read-grants', 'POST', { purpose: 'transfer' }],
      ['/media', 'GET', undefined],
      [task + '/final-compositions/c/read-grants', 'POST', { purpose: 'transfer' }],
    ])
  } finally {
    globalThis.fetch = original
  }
})
