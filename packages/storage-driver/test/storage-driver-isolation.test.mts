import assert from 'node:assert/strict'
import { lstat, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { afterEach, test } from 'node:test'
import { projectScopeDigest } from '../src/index.mts'
import {
  assertRejectsCode,
  cleanupRoots,
  digest,
  materializeData,
  scopeOf,
  setup,
  source,
  tempFiles,
} from './support.mts'

afterEach(cleanupRoots)

test('未授权项目访问被拒绝', async () => {
  const scopeB = scopeOf('project-b', { ownerNamespace: 'ns-b' })
  const { base, driver } = await setup({
    authorize: (scope) => scope.ownerNamespace === 'ns-a',
  })
  await assertRejectsCode(driver.project(scopeB), 'CACHE_ACCESS_DENIED')
  const cacheA = await driver.project(scopeOf('project-a'))
  const data = Buffer.from('authorized-project-content')
  const result = await materializeData(cacheA, data, join(base, 'auth-check.mp4'))
  assert.equal(result.cached, true)
})

test('不同项目同摘要不命中且使用独立对象', async () => {
  const data = Buffer.from('shared-digest-private-media')
  const sha = digest(data)
  const scopeA = scopeOf('project-a')
  const scopeB = scopeOf('project-b', { ownerNamespace: 'ns-b' })
  const { base, cacheRoot, driver } = await setup({ authorize: () => true })
  const cacheA = await driver.project(scopeA)
  const cacheB = await driver.project(scopeB)
  const objectA = cacheA.objectPath(sha)
  const objectB = cacheB.objectPath(sha)
  assert.notEqual(objectA, objectB)
  assert.equal(resolve(objectA).startsWith(resolve(cacheRoot)), true)
  await materializeData(cacheA, data, join(base, 'a-1'))
  await assertRejectsCode(
    cacheB.materialize({
      name: 'same.mp4',
      sha256: sha,
      byteSize: data.length,
      destination: join(base, 'b-fail'),
      fetch: async () => {
        throw new Error('project B must not read project A cache')
      },
    }),
    'CACHE_SOURCE_FAILED',
  )
  await assert.rejects(lstat(join(base, 'b-fail')), { code: 'ENOENT' })
  const countB = { calls: 0 }
  const b = await materializeData(cacheB, data, join(base, 'b-1'), countB)
  assert.equal(b.hit, false)
  assert.equal(b.cached, true)
  assert.equal(countB.calls, 1)
  const [objectAInfo, objectBInfo] = await Promise.all([lstat(objectA), lstat(objectB)])
  assert.notEqual(objectAInfo.ino, objectBInfo.ino)
  const countHit = { calls: 0 }
  const hitA = await materializeData(cacheA, data, join(base, 'a-2'), countHit)
  assert.equal(hitA.hit, true)
  assert.equal(countHit.calls, 0)
  assert.deepEqual(await readFile(join(base, 'a-2')), data)
})

test('策略指纹不同使用独立对象且不互相命中', async () => {
  const baseScope = scopeOf('project-a')
  const policyScope = scopeOf('project-a', { policyFingerprint: 'model-v2' })
  const data = Buffer.from('policy-scoped-content')
  const sha = digest(data)
  const { base, driver } = await setup({ authorize: () => true })
  const cache = await driver.project(baseScope)
  const policyCache = await driver.project(policyScope)
  assert.notEqual(cache.objectPath(sha), policyCache.objectPath(sha))
  await materializeData(cache, data, join(base, 'base-1'))
  const countPolicy = { calls: 0 }
  const policy = await materializeData(policyCache, data, join(base, 'policy-1'), countPolicy)
  assert.equal(policy.hit, false)
  assert.equal(policy.cached, true)
  assert.equal(countPolicy.calls, 1)
  const [baseObject, policyObject] = await Promise.all([
    lstat(cache.objectPath(sha)),
    lstat(policyCache.objectPath(sha)),
  ])
  assert.notEqual(baseObject.ino, policyObject.ino)
  const countHit = { calls: 0 }
  const hit = await materializeData(cache, data, join(base, 'base-2'), countHit)
  assert.equal(hit.hit, true)
  assert.equal(countHit.calls, 0)
})

test('作用域遍历与非法请求不越界落盘', async () => {
  const { base, cacheRoot, driver } = await setup({ authorize: () => true })
  const cache = await driver.project(scopeOf('project-a'))
  const data = Buffer.from('validation-content')
  const sha = digest(data)
  const traversal = await driver.project(scopeOf('../../outside'))
  const traversalPath = traversal.objectPath(sha)
  assert.equal(traversalPath.startsWith(resolve(cacheRoot)), true)
  assert.equal(relative(resolve(cacheRoot), traversalPath).startsWith('..'), false)
  assert.notEqual(projectScopeDigest(scopeOf('project-a')), projectScopeDigest(scopeOf('../../outside')))
  await assertRejectsCode(driver.project({ ...scopeOf(), projectId: 'bad\nvalue' }), 'CACHE_INVALID')
  await assertRejectsCode(
    cache.materialize({
      name: 'bad',
      sha256: 'not-a-digest',
      byteSize: data.length,
      destination: join(base, 'bad'),
      fetch: source(data),
    }),
    'CACHE_INVALID',
  )
  await assertRejectsCode(materializeData(cache, data, cache.objectPath(sha)), 'CACHE_INVALID')
  await assertRejectsCode(
    cache.materialize({
      name: 'zero',
      sha256: sha,
      byteSize: 0,
      destination: join(base, 'zero'),
      fetch: source(data),
    }),
    'CACHE_INVALID',
  )
  assert.deepEqual(await tempFiles(cacheRoot), [])
})
