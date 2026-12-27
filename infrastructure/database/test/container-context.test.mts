import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveTestDockerContext, waitForPublishedPostgres } from '../support/container.mts'

test('macOS 始终固定本机 Colima 测试上下文', () => {
  assert.equal(resolveTestDockerContext('darwin', 'default'), 'colima-optisensus')
})

test('Windows 使用 Docker CLI 当前本机上下文而不是硬编码 default', () => {
  assert.equal(resolveTestDockerContext('win32', 'desktop-linux\r\n'), 'desktop-linux')
  assert.equal(resolveTestDockerContext('win32', 'default'), 'default')
  assert.equal(resolveTestDockerContext('win32', undefined), 'default')
})

test('Docker 上下文名称拒绝参数注入和越界值', () => {
  for (const context of ['-remote', 'host;rm', 'x'.repeat(65)]) {
    assert.throws(() => resolveTestDockerContext('win32', context))
  }
})

test('发布端口刚拒绝连接时，待宿主机完成数据库握手后再继续', async () => {
  let attempts = 0
  await waitForPublishedPostgres(async () => {
    attempts += 1
    if (attempts < 3)
      throw Object.assign(new Error('尚未转发'), { code: attempts === 1 ? 'ECONNREFUSED' : '57P03' })
  })
  assert.equal(attempts, 3)
})

test('宿主端口接受套接字后立即关闭时只重试启动握手', async () => {
  let attempts = 0
  await waitForPublishedPostgres(
    async () => {
      attempts += 1
      if (attempts === 1) throw new Error('Connection terminated unexpectedly')
      if (attempts === 2) throw Object.assign(new Error('连接重置'), { code: 'ECONNRESET' })
    },
    async () => {},
  )
  assert.equal(attempts, 3)
})

test('认证失败不重试，发布端口持续不可用也必须有界失败', async () => {
  for (const [code, expected] of [
    ['28P01', 1],
    ['42P01', 1],
    ['ECONNREFUSED', 8],
  ] as const) {
    const failure = Object.assign(new Error('模拟握手失败'), { code })
    let attempts = 0
    let waited = 0
    await assert.rejects(
      waitForPublishedPostgres(
        async () => {
          attempts += 1
          throw failure
        },
        async (ms) => {
          waited += ms
        },
      ),
      (error) => error === failure,
    )
    assert.equal(attempts, expected)
    if (expected === 1) assert.equal(waited, 0)
    else assert.ok(waited >= 5000 && waited < 6000)
  }
})
