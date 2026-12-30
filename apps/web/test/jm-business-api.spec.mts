import { expect, test } from '@playwright/test'
import { downloads, library, models } from '../lib/business-api/jm.ts'

const target = { workspaceId: 'w', projectId: 'p', taskId: 't' }
const root = '/api/workbench/workspaces/w/workbenches/jm'
const task = root + '/projects/p/jm/tasks/t'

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
