import { expect, test } from '@playwright/test'
import { currentCyActor, studioIdeaActor } from '../lib/cy-attempt.ts'
import { directorUser } from '../lib/ic/director/director-access.ts'
import { currentActor } from '../lib/image-creation-upload.ts'
import { uploadBenchmarkFile } from '../lib/jm-transcription-client.ts'

const original = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = original
})

test('CY 选稿和修订拒绝空白账号，切号后重新读取当前用户', async () => {
  let id = '  '
  globalThis.fetch = async () => Response.json({ user: { id } })
  await expect(studioIdeaActor()).rejects.toThrow('请重新登录后核对选稿权限')
  await expect(currentCyActor()).rejects.toThrow('无法确认当前账号')
  id = 'actor-a'
  expect(await studioIdeaActor()).toBe('actor-a')
  id = 'actor-b'
  expect(await currentCyActor()).toBe('actor-b')
})

test('IC 导演台与参考图拒绝空白账号，网关异常仅在工作台明确拒绝时判为未登录', async () => {
  globalThis.fetch = async () => Response.json({ user: { id: '  ' } })
  expect(await directorUser()).toBeNull()
  expect(await currentActor()).toBeUndefined()
  let status = 503
  globalThis.fetch = async (url) =>
    Response.json({}, { status: url === '/api/workbench/workbenches' ? status : 502 })
  await expect(directorUser()).rejects.toThrow('无法确认当前账号')
  status = 401
  expect(await directorUser()).toBeNull()
})

test('JM 对标上传核对账号时禁止跳转，撤权保留业务错误且不创建上传', async () => {
  const requests: Request[] = []
  globalThis.fetch = async (url, init) => {
    requests.push(
      new Request(new URL(url instanceof Request ? url.url : url, 'https://synthetic.test'), init),
    )
    return Response.json({ code: 'ACCESS_DENIED', message: '已撤权' }, { status: 403 })
  }
  const file = new File(['synthetic'], 'test.mp4', { type: 'video/mp4' })
  const options = { signal: new AbortController().signal, onProgress: () => {} }
  await expect(uploadBenchmarkFile('w', 'p', 't', file, options)).rejects.toMatchObject({
    status: 403,
    code: 'ACCESS_DENIED',
    message: '已撤权',
  })
  expect(requests.map((request) => new URL(request.url).pathname)).toEqual(['/api/auth/get-session'])
  expect(requests[0]).toMatchObject({
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  })
})
