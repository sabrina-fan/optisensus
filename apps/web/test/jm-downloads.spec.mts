import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { downloads, narration } from '../lib/business-api/jm.ts'

const target = { workspaceId: 'w', projectId: 'p', taskId: 't' }
const path = '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/t/segments/1/read-grants'
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
function version(n: number) {
  return {
    status: 'succeeded' as const,
    segmentIndex: 2,
    versionNumber: n,
    versionId: 'jmv_' + n,
    artifact: { platformVersionId: 'av_' + n, byteSize: 5, digest: digest('clip' + n) },
  }
}
const generation = { taskId: 't', attempts: [version(1), version(2)] }
const selected = { ...target, generation }
function receipt(n: number, change: Record<string, unknown> = {}) {
  return Response.json({
    status: 'ok',
    grant: {
      purpose: 'transfer',
      method: 'GET',
      expiresAt: '2099-01-01T00:00:00Z',
      versionId: 'av_' + n,
      url: '/media/' + n,
      ...change,
    },
  })
}
const original = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = original
})

test('同段旧版和新版按各自片段 ID 申请，文件名和实际内容一致', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url, init) => {
    if (url === path && typeof init?.body === 'string') {
      const input = JSON.parse(init.body) as { versionId?: string }
      calls.push(input)
      return receipt(input.versionId === 'jmv_1' ? 1 : 2)
    }
    calls.push(url)
    return new Response(url === '/media/1' ? 'clip1' : 'clip2')
  }
  for (const n of [1, 2]) {
    const result = await downloads.downloadSegmentArchive(selected, 2, n)
    expect(result.fileName).toBe('segment-2-v' + n + '.mp4')
    expect(await result.blob.text()).toBe('clip' + n)
  }
  expect(calls).toEqual([
    { purpose: 'transfer', versionId: 'jmv_1' },
    '/media/1',
    { purpose: 'transfer', versionId: 'jmv_2' },
    '/media/2',
  ])
})

test('错版、错用途、过期或危险地址均不取件，403 不回退到当前版', async () => {
  const calls: unknown[] = []
  for (const change of [
    { versionId: 'av_2' },
    { versionId: 'jmv_1' },
    { purpose: 'preview' },
    { expiresAt: '2000-01-01T00:00:00Z' },
    { method: 'POST' },
    { url: '//outside.invalid/clip' },
    { url: 'https://user@outside.invalid/clip' },
    { url: 'http://outside.invalid/clip' },
    { url: 'data:text/plain,clip1' },
    null,
  ]) {
    calls.length = 0
    globalThis.fetch = async (url) => {
      calls.push(url)
      return change ? receipt(1, change) : new Response(null, { status: 403 })
    }
    await expect(downloads.downloadSegmentArchive(selected, 2, 1)).rejects.toThrow()
    expect(calls).toEqual([path])
  }
})

test('不存在、重复、跨任务或段号非法的选择不申请授权', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    return receipt(1)
  }
  for (const [index, n] of [
    [0, 1],
    [1, 1],
    [2, 3],
    [2, 0],
    [2, 1.5],
  ] as const)
    await expect(downloads.downloadSegmentArchive(selected, index, n)).rejects.toThrow()
  for (const data of [
    { ...generation, taskId: 'other' },
    { ...generation, attempts: [version(1), version(1)] },
  ]) {
    const bad = { ...target, generation: data }
    await expect(downloads.downloadSegmentArchive(bad, 2, 1)).rejects.toThrow()
  }
  expect(calls).toEqual([])
})

test('媒体内容与授权对应的摘要不符时不交付', async () => {
  globalThis.fetch = async (url) => (url === path ? receipt(1) : new Response('clip2'))
  await expect(downloads.downloadSegmentArchive(selected, 2, 1)).rejects.toThrow()
})

test('同源、授权 HTTPS 及回环可取件，媒体 403 不换地址重试', async () => {
  for (const url of [
    '/media',
    'https://media.invalid/clip?sig=demo',
    'http://127.0.0.1:8123/clip',
    'http://[::1]:8123/clip',
  ]) {
    let reads = 0
    globalThis.fetch = async (input, init) => {
      if (input === path) return receipt(1, { url })
      expect(input).toBe(url)
      expect(init).toMatchObject({
        redirect: 'error',
        credentials: 'same-origin',
        referrerPolicy: 'no-referrer',
      })
      reads++
      return reads === 1 ? new Response('clip1') : new Response(null, { status: 403 })
    }
    const result = await downloads.downloadSegmentArchive(selected, 2, 1)
    expect(await result.blob.text()).toBe('clip1')
    await expect(downloads.downloadSegmentArchive(selected, 2, 1)).rejects.toThrow()
    expect(reads).toBe(2)
  }
})

test('成片授权回执须匹配输出版本，历史下载不得混用轮次清单', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    if (url === '/media/1') return new Response('clip1')
    return receipt(1)
  }
  const output = { versionId: 'av_1', byteSize: 5, sha256: digest('clip1') }
  await expect(
    downloads.downloadFinalComposition(target, 'c', { ...output, versionId: 'av_2' }),
  ).rejects.toThrow()
  expect(calls).toHaveLength(1)
  const file = await downloads.downloadFinalComposition(target, 'c', output)
  expect(await file.text()).toBe('clip1')
  const download = { kind: 'full_video' as const, label: '成片', fileName: 'v1.mp4' }
  const round = { roundKey: 'r', roundNumber: 1, downloads: [download], output } as unknown as Parameters<
    typeof downloads.prepareRoundMediaDownload
  >[0]['round']
  const input = { ...target, download, round }
  calls.length = 0
  await expect(
    downloads.prepareRoundMediaDownload({ ...input, download: { ...download, fileName: 'v2.mp4' } }),
  ).rejects.toThrow()
  await expect(
    downloads.prepareRoundMediaDownload({ ...input, download: { ...download, segmentIndex: 2 } }),
  ).rejects.toThrow()
  expect(calls).toEqual([])
  const history = await downloads.prepareRoundMediaDownload(input)
  expect(history.fileName).toBe('v1.mp4')
  expect(await history.blob.text()).toBe('clip1')
})

test('签发后账号发生变化时拒绝取件', async () => {
  const losses: string[] = []
  const session = narration.openNarrationSession('w', 'p', digest('user'), (reason) => losses.push(reason))
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    if (url === '/api/workbench')
      return Response.json({ user: { id: calls.length === 1 ? 'user' : 'changed' } })
    return receipt(1)
  }
  try {
    await expect(downloads.downloadSegmentArchive(selected, 2, 1)).rejects.toThrow()
    expect(losses).toEqual(['changed'])
    expect(calls).toEqual(['/api/workbench', path, '/api/workbench'])
  } finally {
    session.release()
  }
})

test('授权在途时切换任务不取件，取件时切换任务不交付', async () => {
  for (const stopAt of [1, 2]) {
    let calls = 0
    const selection = { ...selected, isCurrent: () => calls < stopAt }
    globalThis.fetch = async (url) => {
      calls++
      return url === path ? receipt(1) : new Response('clip1')
    }
    await expect(downloads.downloadSegmentArchive(selection, 2, 1)).rejects.toThrow()
    expect(calls).toBe(stopAt)
  }
})

test('授权在途时关闭会话，不读取媒体', async () => {
  const session = narration.openNarrationSession('w', 'p', digest('user'), () => {})
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    if (url === '/api/workbench') return Response.json({ user: { id: 'user' } })
    session.release()
    return receipt(1)
  }
  try {
    await expect(downloads.downloadSegmentArchive(selected, 2, 1)).rejects.toThrow()
    expect(calls).toEqual(['/api/workbench', path])
  } finally {
    session.release()
  }
})
