import assert from 'node:assert/strict'
import { test } from 'node:test'
import { POST as workbenchPost } from '../app/api/workbench/[...path]/route.ts'
import { jsonRequest, withUpstream } from './support/route-upstream.mts'

const ENTRY_PATH = '/api/workbench/workspaces/ws-1/workbenches/ic/personal-assets/entries'

test('工作台 BFF 透传个人素材 415 格式不支持错误，不折叠为 503', async () => {
  const payload = {
    code: 'PERSONAL_ASSET_FORMAT_UNSUPPORTED',
    message: '素材格式不受支持，请更换文件后重试',
  }
  await withUpstream(
    () => ({
      status: 415,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    }),
    async () => {
      const response = await workbenchPost(
        jsonRequest(ENTRY_PATH, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://127.0.0.1',
            'Sec-Fetch-Site': 'same-origin',
          },
          body: JSON.stringify({
            kind: 'video',
            title: '格式测试',
            fileName: 'clip.xyz',
            contentType: 'application/x-synthetic-video',
            contentBase64: 'c3ludGhldGlj',
          }),
        }),
      )
      assert.equal(response.status, 415)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.deepEqual(await response.json(), payload)
    },
  )
})
