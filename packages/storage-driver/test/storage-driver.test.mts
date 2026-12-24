import assert from 'node:assert/strict'
import { lstat, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import {
  assertRejectsCode,
  cleanupRoots,
  digest,
  materializeData,
  newRoot,
  scopeOf,
  setup,
  source,
  tempFiles,
} from './support.mts'

afterEach(cleanupRoots)

test('按摘要落盘并只读硬链映射', async () => {
  const { base, cacheRoot, driver } = await setup()
  const scope = scopeOf('p1')
  const cache = await driver.project(scope)
  const data = Buffer.from('synthetic-video-content')
  const sha = digest(data)
  const count = { calls: 0 }
  const dest = join(base, 'job-a1', 'same.mp4')
  const first = await materializeData(cache, data, dest, count)
  assert.equal(first.path, dest)
  assert.equal(first.sha256, sha)
  assert.equal(first.byteSize, data.length)
  assert.equal(first.hit, false)
  assert.equal(first.cached, true)
  assert.equal(first.mapping, 'hardlink')
  assert.equal(count.calls, 1)
  assert.deepEqual(await readFile(dest), data)
  const objectPath = cache.objectPath(sha)
  assert.equal(objectPath, driver.objectPath(scope, sha))
  const [mapped, object] = await Promise.all([lstat(dest), lstat(objectPath)])
  assert.equal(mapped.ino, object.ino)
  assert.equal(mapped.dev, object.dev)
  assert.equal(mapped.mode & 0o222, 0)
  assert.equal(object.mode & 0o222, 0)
  assert.ok(mapped.nlink >= 2)
  assert.deepEqual(await tempFiles(cacheRoot), [])
})

test('重复请求命中缓存对象并硬链映射', async () => {
  const { base, driver } = await setup()
  const cache = await driver.project(scopeOf())
  const data = Buffer.from('repeat-hit-content')
  const count = { calls: 0 }
  const firstDest = join(base, 'job-1', 'input.mp4')
  await materializeData(cache, data, firstDest, count)
  const hitDest = join(base, 'job-2', 'input.mp4')
  const hit = await materializeData(cache, data, hitDest, count)
  assert.equal(hit.hit, true)
  assert.equal(hit.cached, true)
  assert.equal(hit.mapping, 'hardlink')
  assert.equal(count.calls, 1)
  const [first, mapped] = await Promise.all([lstat(firstDest), lstat(hitDest)])
  assert.equal(mapped.ino, first.ino)
  assert.equal(mapped.dev, first.dev)
  const stats = driver.stats()
  assert.equal(stats.entries, 1)
  assert.equal(stats.bytes, data.length)
  assert.equal(stats.hits, 1)
  assert.equal(stats.misses, 1)
})

test('同名异内容不命中，按独立摘要对象保存', async () => {
  const { base, driver } = await setup()
  const cache = await driver.project(scopeOf())
  const dataA = Buffer.from('same-name-content-a')
  const dataB = Buffer.from('same-name-content-b')
  const destA = join(base, 'a', 'same.mp4')
  const destB = join(base, 'b', 'same.mp4')
  const first = await materializeData(cache, dataA, destA)
  const second = await materializeData(cache, dataB, destB)
  assert.equal(first.hit, false)
  assert.equal(first.cached, true)
  assert.equal(second.hit, false)
  assert.equal(second.cached, true)
  const pathA = cache.objectPath(digest(dataA))
  const pathB = cache.objectPath(digest(dataB))
  assert.notEqual(pathA, pathB)
  const [objectA, objectB] = await Promise.all([lstat(pathA), lstat(pathB)])
  assert.notEqual(objectA.ino, objectB.ino)
  assert.deepEqual(await readFile(destA), dataA)
  assert.deepEqual(await readFile(destB), dataB)
  assert.deepEqual(await tempFiles(join(base, 'cache')), [])
})

test('摘要或大小不符拒绝落盘且不破坏已有对象', async () => {
  const { base, cacheRoot, driver } = await setup()
  const cache = await driver.project(scopeOf())
  const dataA = Buffer.from('same-name-content-a')
  const dataB = Buffer.from('same-name-content-b')
  const destA = join(base, 'a', 'same.mp4')
  await materializeData(cache, dataA, destA)
  await materializeData(cache, dataB, join(base, 'b', 'same.mp4'))
  const corruptData = Buffer.from('corrupt-content-xx')
  const corruptDest = join(base, 'corrupt.mp4')
  await assertRejectsCode(
    cache.materialize({
      name: 'corrupt.mp4',
      sha256: digest(corruptData),
      byteSize: corruptData.length,
      destination: corruptDest,
      fetch: source(Buffer.alloc(corruptData.length, 'z')),
    }),
    'CACHE_DIGEST_MISMATCH',
  )
  await assertRejectsCode(
    cache.materialize({
      name: 'corrupt.mp4',
      sha256: digest(corruptData),
      byteSize: corruptData.length,
      destination: corruptDest,
      fetch: source(corruptData.subarray(0, 5)),
    }),
    'CACHE_SIZE_MISMATCH',
  )
  await assertRejectsCode(
    cache.materialize({
      name: 'same.mp4',
      sha256: digest(dataA),
      byteSize: dataA.length + 1,
      destination: join(base, 'wrong-size'),
      fetch: source(dataA),
    }),
    'CACHE_SIZE_MISMATCH',
  )
  await assert.rejects(lstat(corruptDest), { code: 'ENOENT' })
  await assert.rejects(lstat(cache.objectPath(digest(corruptData))), { code: 'ENOENT' })
  assert.deepEqual(await readFile(destA), dataA)
  assert.deepEqual(await readFile(cache.objectPath(digest(dataA))), dataA)
  assert.deepEqual(await readFile(cache.objectPath(digest(dataB))), dataB)
  assert.deepEqual(await tempFiles(cacheRoot), [])
  assert.equal(driver.stats().entries, 2)
  assert.equal(driver.stats().misses, 4)
})

test('LRU 清理跳过使用中对象，释放后按最久未用淘汰', async () => {
  const unit = 16
  const { base, driver } = await setup({ maxBytes: unit * 3 })
  const cache = await driver.project(scopeOf())
  const a = Buffer.from('a'.repeat(unit))
  const b = Buffer.from('b'.repeat(unit))
  const c = Buffer.from('c'.repeat(unit))
  const d = Buffer.from('d'.repeat(unit))
  const e = Buffer.from('e'.repeat(unit))
  const destA = join(base, 'dest-a')
  const destB = join(base, 'dest-b')
  const destC = join(base, 'dest-c')
  await materializeData(cache, a, destA)
  await materializeData(cache, b, destB)
  await materializeData(cache, c, destC)
  await unlink(destB)
  await unlink(destC)
  const fourth = await materializeData(cache, d, join(base, 'dest-d'))
  assert.equal(fourth.cached, true)
  assert.equal(fourth.hit, false)
  assert.ok(driver.stats().evictions >= 1)
  assert.ok(driver.stats().skippedInUse >= 1)
  await assert.rejects(lstat(cache.objectPath(digest(b))), { code: 'ENOENT' })
  assert.deepEqual(await readFile(destA), a)
  assert.deepEqual(await readFile(cache.objectPath(digest(a))), a)
  assert.deepEqual(await readFile(cache.objectPath(digest(c))), c)
  assert.deepEqual(await readFile(cache.objectPath(digest(d))), d)
  assert.ok(driver.stats().bytes <= unit * 3)
  await unlink(destA)
  const fifth = await materializeData(cache, e, join(base, 'dest-e'))
  assert.equal(fifth.cached, true)
  await assert.rejects(lstat(cache.objectPath(digest(a))), { code: 'ENOENT' })
  assert.deepEqual(await readFile(cache.objectPath(digest(c))), c)
  assert.deepEqual(await readFile(cache.objectPath(digest(d))), d)
  assert.deepEqual(await readFile(cache.objectPath(digest(e))), e)
})

test('配额不足且全部使用中时回退交付，保留原有缓存对象', async () => {
  const unit = 16
  const base = await newRoot('storage-driver-quota-')
  const { driver } = await setup({ root: base, maxBytes: unit * 2 })
  const cache = await driver.project(scopeOf())
  const x = Buffer.from('x'.repeat(unit))
  const y = Buffer.from('y'.repeat(unit))
  const z = Buffer.from('z'.repeat(unit))
  const keepX = join(base, 'keep-x')
  const keepY = join(base, 'keep-y')
  await materializeData(cache, x, keepX)
  await materializeData(cache, y, keepY)
  const fallback = await materializeData(cache, z, join(base, 'fallback-z'))
  assert.equal(fallback.cached, false)
  assert.equal(fallback.hit, false)
  assert.deepEqual(await readFile(join(base, 'fallback-z')), z)
  assert.deepEqual(await readFile(keepX), x)
  assert.deepEqual(await readFile(keepY), y)
  assert.deepEqual(await readFile(cache.objectPath(digest(x))), x)
  assert.deepEqual(await readFile(cache.objectPath(digest(y))), y)
  assert.ok(driver.stats().fallbacks >= 1)
  assert.ok(driver.stats().bytes <= unit * 2)
})

test('部分对象可淘汰但总空间仍不足时不删除已有缓存对象', async () => {
  const unit = 16
  const base = await newRoot('storage-driver-mixed-')
  const { driver } = await setup({ root: base, maxBytes: unit * 3 })
  const cache = await driver.project(scopeOf())
  const bigA = Buffer.from('A'.repeat(unit * 2))
  const smallB = Buffer.from('B'.repeat(unit))
  const bigC = Buffer.from('C'.repeat(unit * 2))
  await materializeData(cache, bigA, join(base, 'big-a'))
  await materializeData(cache, smallB, join(base, 'small-b'))
  await unlink(join(base, 'small-b'))
  const fallback = await materializeData(cache, bigC, join(base, 'big-c'))
  assert.equal(fallback.cached, false)
  assert.deepEqual(await readFile(cache.objectPath(digest(smallB))), smallB)
  assert.deepEqual(await readFile(cache.objectPath(digest(bigA))), bigA)
  assert.deepEqual(await readFile(join(base, 'big-c')), bigC)
  assert.equal(driver.stats().evictions, 0)
})
