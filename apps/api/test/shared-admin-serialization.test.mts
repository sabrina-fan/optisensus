import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { openTestPostgresWithOverride } from '../../../infrastructure/database/support/loopback-admin.mts'

let container: TestPostgres | undefined

function delay(ms: number): Promise<string> {
  return new Promise((resolve) => setTimeout(() => resolve('waiting'), ms))
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

before(async () => {
  container = await startTestPostgres()
  process.env.OPTISENSUS_TEST_ADMIN_URL = container.adminUrl
})

after(async () => {
  delete process.env.OPTISENSUS_TEST_ADMIN_URL
  delete process.env.OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS
  await container?.stop()
})

test('共享测试库覆写：第二个会话等待首个会话释放后获得锁', { timeout: 30000 }, async () => {
  const first = await openTestPostgresWithOverride()
  const secondPromise = openTestPostgresWithOverride()
  let second: TestPostgres | undefined
  try {
    const state = await Promise.race([secondPromise.then(() => 'resolved'), delay(150)])
    assert.equal(state, 'waiting', '首个会话持有锁时第二个会话不得同时进入')
    await first.stop()
    second = await secondPromise
    await second.stop()
  } finally {
    await first.stop().catch(() => undefined)
    await secondPromise.then((value) => value.stop()).catch(() => undefined)
  }
})

test('共享测试库覆写：锁等待有界超时且释放后可再次获取', { timeout: 30000 }, async () => {
  const previous = process.env.OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS
  process.env.OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS = '100'
  const first = await openTestPostgresWithOverride()
  try {
    await assert.rejects(
      openTestPostgresWithOverride(),
      /等待 OPTISENSUS_TEST_ADMIN_URL 共享测试库锁超时（100ms），请串行运行使用该测试库的用例/,
    )
    await first.stop()
    restoreEnv('OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS', previous)
    const next = await openTestPostgresWithOverride()
    await next.stop()
  } finally {
    restoreEnv('OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS', previous)
    await first.stop().catch(() => undefined)
  }
})

test('共享测试库覆写：非回环地址与无效锁超时在连接前拒绝', { timeout: 10000 }, async () => {
  const previousUrl = process.env.OPTISENSUS_TEST_ADMIN_URL
  const previousTimeout = process.env.OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS
  try {
    process.env.OPTISENSUS_TEST_ADMIN_URL = 'postgresql://synthetic:synthetic@10.0.0.8:5432/postgres'
    await assert.rejects(openTestPostgresWithOverride(), /仅允许本机回环地址/u)
    process.env.OPTISENSUS_TEST_ADMIN_URL = 'postgresql://synthetic:synthetic@127.0.0.1:5432/postgres'
    process.env.OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS = '99'
    await assert.rejects(openTestPostgresWithOverride(), /须在 100-600000 之间/u)
  } finally {
    restoreEnv('OPTISENSUS_TEST_ADMIN_URL', previousUrl)
    restoreEnv('OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS', previousTimeout)
  }
})

test('共享测试库覆写：连接参数不能再指定服务器或端口', async () => {
  assert.ok(container)
  const envName = 'OPTISENSUS_TEST_ALTERNATE_ADMIN_URL'
  const previous = process.env[envName]
  try {
    for (const query of ['host=127.0.0.1', 'ho%73t=localhost', 'port=' + container.port]) {
      process.env[envName] = container.adminUrl + '?' + query
      await assert.rejects(async () => {
        const opened = await openTestPostgresWithOverride(envName)
        await opened.stop()
      }, /不能通过查询参数指定服务器或端口/u)
    }
  } finally {
    restoreEnv(envName, previous)
  }
})
