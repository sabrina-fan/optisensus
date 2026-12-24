import assert from 'node:assert/strict'
import { chmod, lstat, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import {
  assertRejectsCode,
  cleanupRoots,
  digest,
  materializeData,
  scopeOf,
  setup,
  source,
  spaceError,
  tempFiles,
} from './support.mts'

afterEach(cleanupRoots)

test('盘满时缓存写故障直接回退交付，保留缓存原件', async () => {
  const unit = 16
  const dataA = Buffer.from('a'.repeat(unit))
  const dataB = Buffer.from('b'.repeat(unit))
  const dataC = Buffer.from('c'.repeat(unit))
  const { base, cacheRoot, driver } = await setup({
    maxBytes: unit * 4,
    faults: { write: (input) => (input.sha256 === digest(dataC) ? spaceError() : undefined) },
  })
  const cache = await driver.project(scopeOf())
  const keepA = join(base, 'keep-a')
  const keepB = join(base, 'keep-b')
  await materializeData(cache, dataA, keepA)
  await materializeData(cache, dataB, keepB)
  const countC = { calls: 0 }
  const fallback = await materializeData(cache, dataC, join(base, 'fallback-c'), countC)
  assert.equal(fallback.cached, false)
  assert.equal(fallback.hit, false)
  assert.equal(countC.calls, 1)
  assert.deepEqual(await readFile(join(base, 'fallback-c')), dataC)
  assert.deepEqual(await readFile(keepA), dataA)
  assert.deepEqual(await readFile(keepB), dataB)
  assert.deepEqual(await readFile(cache.objectPath(digest(dataA))), dataA)
  assert.deepEqual(await readFile(cache.objectPath(digest(dataB))), dataB)
  await assert.rejects(lstat(cache.objectPath(digest(dataC))), { code: 'ENOENT' })
  assert.ok(driver.stats().fallbacks >= 1)
  assert.deepEqual(await tempFiles(cacheRoot), [])
})

test('盘满时缓存提交故障回退临时文件，保留缓存原件', async () => {
  const unit = 16
  const dataA = Buffer.from('a'.repeat(unit))
  const dataB = Buffer.from('b'.repeat(unit))
  const dataD = Buffer.from('d'.repeat(unit))
  const { base, cacheRoot, driver } = await setup({
    maxBytes: unit * 4,
    faults: { commit: (input) => (input.sha256 === digest(dataD) ? spaceError() : undefined) },
  })
  const cache = await driver.project(scopeOf())
  const keepA = join(base, 'keep-a')
  const keepB = join(base, 'keep-b')
  await materializeData(cache, dataA, keepA)
  await materializeData(cache, dataB, keepB)
  const countD = { calls: 0 }
  const fallback = await materializeData(cache, dataD, join(base, 'fallback-d'), countD)
  assert.equal(fallback.cached, false)
  assert.equal(fallback.mapping, 'copy')
  assert.equal(countD.calls, 1)
  assert.deepEqual(await readFile(join(base, 'fallback-d')), dataD)
  assert.deepEqual(await readFile(keepA), dataA)
  assert.deepEqual(await readFile(keepB), dataB)
  assert.deepEqual(await readFile(cache.objectPath(digest(dataA))), dataA)
  await assert.rejects(lstat(cache.objectPath(digest(dataD))), { code: 'ENOENT' })
  assert.deepEqual(await tempFiles(cacheRoot), [])
})

test('缓存临时下载持续空间不足报告临时空间不足并保留原件', async () => {
  const unit = 16
  const dataA = Buffer.from('a'.repeat(unit))
  const dataE = Buffer.from('e'.repeat(unit))
  const { base, cacheRoot, driver } = await setup({ maxBytes: unit * 4 })
  const cache = await driver.project(scopeOf())
  const keepA = join(base, 'keep-a')
  await materializeData(cache, dataA, keepA)
  let callsE = 0
  await assertRejectsCode(
    cache.materialize({
      name: 'e',
      sha256: digest(dataE),
      byteSize: dataE.length,
      destination: join(base, 'e'),
      fetch: async () => {
        callsE += 1
        throw spaceError()
      },
    }),
    'CACHE_SPACE_INSUFFICIENT',
  )
  assert.equal(callsE, 2)
  assert.deepEqual(await readFile(keepA), dataA)
  assert.deepEqual(await readFile(cache.objectPath(digest(dataA))), dataA)
  await assert.rejects(lstat(join(base, 'e')), { code: 'ENOENT' })
  assert.deepEqual(await tempFiles(cacheRoot), [])
})

test('缓存临时下载首次空间不足时回退直接拉取', async () => {
  const unit = 16
  const dataA = Buffer.from('a'.repeat(unit))
  const dataF = Buffer.from('f'.repeat(unit))
  const { base, cacheRoot, driver } = await setup({ maxBytes: unit * 4 })
  const cache = await driver.project(scopeOf())
  const keepA = join(base, 'keep-a')
  await materializeData(cache, dataA, keepA)
  const destination = join(base, 'direct-f')
  let callsF = 0
  const direct = await cache.materialize({
    name: 'f',
    sha256: digest(dataF),
    byteSize: dataF.length,
    destination,
    fetch: async (targetPath) => {
      callsF += 1
      if (callsF === 1) throw spaceError()
      await writeFile(targetPath, dataF, { flag: 'wx', mode: 0o600 })
    },
  })
  assert.equal(direct.cached, false)
  assert.equal(direct.hit, false)
  assert.equal(direct.mapping, 'copy')
  assert.equal(callsF, 2)
  assert.deepEqual(await readFile(destination), dataF)
  assert.equal((await lstat(destination)).mode & 0o222, 0)
  assert.deepEqual(await readFile(keepA), dataA)
  assert.deepEqual(await tempFiles(cacheRoot), [])
})

test('缓存临时下载部分写入后空间不足时清理并保留原件', async () => {
  const unit = 16
  const dataA = Buffer.from('a'.repeat(unit))
  const partial = Buffer.from('g'.repeat(unit))
  const { base, cacheRoot, driver } = await setup({ maxBytes: unit * 4 })
  const cache = await driver.project(scopeOf())
  const keepA = join(base, 'keep-a')
  await materializeData(cache, dataA, keepA)
  const destination = join(base, 'partial')
  await assertRejectsCode(
    cache.materialize({
      name: 'g',
      sha256: digest(partial),
      byteSize: partial.length,
      destination,
      fetch: async (targetPath) => {
        await writeFile(targetPath, partial.subarray(0, 5), { flag: 'wx', mode: 0o600 })
        throw spaceError()
      },
    }),
    'CACHE_SPACE_INSUFFICIENT',
  )
  assert.deepEqual(await tempFiles(cacheRoot), [])
  assert.deepEqual(await readFile(keepA), dataA)
  await assert.rejects(lstat(destination), { code: 'ENOENT' })
})

test('取消请求拒绝落盘并清理临时与目标文件', async () => {
  const { base, cacheRoot, driver } = await setup()
  const cache = await driver.project(scopeOf())
  const data = Buffer.from('cancelled-content')
  const sha = digest(data)
  const controller = new AbortController()
  controller.abort()
  await assertRejectsCode(
    cache.materialize({
      name: 'cancelled',
      sha256: sha,
      byteSize: data.length,
      destination: join(base, 'cancelled'),
      fetch: source(data),
      signal: controller.signal,
    }),
    'CACHE_CANCELLED',
  )
  await assert.rejects(lstat(cache.objectPath(sha)), { code: 'ENOENT' })
  const running = new AbortController()
  await assertRejectsCode(
    cache.materialize({
      name: 'aborted',
      sha256: sha,
      byteSize: data.length,
      destination: join(base, 'aborted'),
      signal: running.signal,
      fetch: async (targetPath) => {
        await writeFile(targetPath, data, { flag: 'wx', mode: 0o600 })
        running.abort()
      },
    }),
    'CACHE_CANCELLED',
  )
  await assert.rejects(lstat(join(base, 'aborted')), { code: 'ENOENT' })
  await assert.rejects(lstat(cache.objectPath(sha)), { code: 'ENOENT' })
  assert.deepEqual(await tempFiles(cacheRoot), [])
})

test('只读缓存对象被改写权限时按损坏重下并恢复只读', async () => {
  const { base, cacheRoot, driver } = await setup()
  const cache = await driver.project(scopeOf())
  const data = Buffer.from('read-only-content')
  const sha = digest(data)
  await materializeData(cache, data, join(base, 'first'))
  await unlink(join(base, 'first'))
  const objectPath = cache.objectPath(sha)
  await chmod(objectPath, 0o644)
  const count = { calls: 0 }
  const repaired = await materializeData(cache, data, join(base, 'repaired'), count)
  assert.equal(repaired.hit, false)
  assert.equal(repaired.cached, true)
  assert.equal(count.calls, 1)
  assert.equal((await lstat(objectPath)).mode & 0o222, 0)
  assert.deepEqual(await readFile(join(base, 'repaired')), data)
  assert.deepEqual(await tempFiles(cacheRoot), [])
})
