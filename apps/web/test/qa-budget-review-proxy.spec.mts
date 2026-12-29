import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from '@playwright/test'
import { GET } from '../app/api/workbench/[...path]/route.ts'

test('仅管理页标记的无参数用量 GET 固定取 20，保留查询及原代理上限', async () => {
  test.setTimeout(10000)
  const saved = process.env.OPTISENSUS_API_BASE_URL
  const paths: string[] = []
  let oversized = false
  const server = createServer((req, res) => {
    paths.push(req.url ?? '')
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ data: oversized ? 'x'.repeat(262144) : '' }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const origin = 'http://127.0.0.1:' + address.port
    process.env.OPTISENSUS_API_BASE_URL = origin
    const usage = '/workspaces/ws-a/workbenches/ic/usage/'
    const get = (path: string, mark?: string) =>
      GET(
        new Request(origin + '/api/workbench' + usage + path, {
          headers: mark ? { 'X-Admin-Usage-Page': mark } : {},
        }),
      )
    for (const [path, mark, expected] of [
      ['summary', '20', 'summary?pageSize=20'],
      ['summary', '', 'summary'],
      ['summary', '21', 'summary'],
      ['summary?taskId=one', '20', 'summary?taskId=one'],
      ['summary?pageSize=20&cursor=abc%2B', '20', 'summary?pageSize=20&cursor=abc%2B'],
      ['reviews', '20', 'reviews'],
    ] as const) {
      assert.equal((await get(path, mark)).status, 200)
      assert.equal(paths.at(-1), '/v1/workbench' + usage + expected)
    }
    oversized = true
    assert.equal((await get('summary', '20')).status, 502)
    assert.equal(paths.length, 7)
  } finally {
    if (saved === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = saved
    server.close()
    server.closeAllConnections()
  }
})
