import assert from 'node:assert/strict'
import { renameSync } from 'node:fs'
import { link, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { IcSourceBinding } from '../src/original-migration/ic-source-identity.ts'

const { readIcSourceBindings, normalizedIcSourceBindings } = (await import(
  new URL('../dist/original-migration/ic-binding-file.js', import.meta.url).href
)) as typeof import('../src/original-migration/ic-binding-file.ts')
const a = {
  sourceDigest: 'a'.repeat(64),
  ownerDigest: 'b'.repeat(64),
  workspaceId: 'ws:1',
  ownerNamespace: 'ns.ic',
  userId: 'user_A',
}
const b = { ...a, ownerDigest: 'c'.repeat(64), userId: 'user-B' }
const c = { ...a, sourceDigest: 'd'.repeat(64) }
const original = JSON.stringify([c, b, a], null, 2)
async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'synthetic-bindings-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'sensitive-name.json')
  await writeFile(path, original, { mode: 0o600 })
  return { path, root }
}
function sanitized(error: unknown) {
  assert.ok(error instanceof Error)
  assert.match(error.message, /^IC_OWNER_MAP_[A-Z_]+$/u)
  assert.equal(error.cause, undefined)
  assert.doesNotMatch(
    String(error.stack) + JSON.stringify(error),
    /sensitive-name|synthetic-bindings-|fake-secret|user_A|a{64}/u,
  )
  return true
}
test('每个来源分别一一对应，数组与字段换序不改变批次签名输入，原件不动', async (t) => {
  const { path } = await fixture(t)
  const input = Object.freeze([
    c,
    b,
    Object.freeze({
      userId: a.userId,
      ownerNamespace: a.ownerNamespace,
      workspaceId: a.workspaceId,
      ownerDigest: a.ownerDigest,
      sourceDigest: a.sourceDigest,
    }),
  ])
  const expected = JSON.stringify([a, b, c])
  assert.equal(JSON.stringify(normalizedIcSourceBindings(input)), expected)
  assert.deepEqual(input, [c, b, a])
  const first = await readIcSourceBindings(path)
  assert.equal(JSON.stringify(first), expected)
  assert.deepEqual(await readIcSourceBindings(path), first)
  assert.deepEqual(normalizedIcSourceBindings(first), first)
  assert.equal(await readFile(path, 'utf8'), original)
})

test('重复、同主多目标、同目标多主及非法字段在两个公开入口都被拒绝', async (t) => {
  const { path } = await fixture(t)
  const invalid: unknown[] = [
    null,
    {},
    [null],
    [1],
    [[a]],
    [a, a],
    [a, { ...a, userId: 'other' }],
    [a, { ...a, workspaceId: 'other' }],
    [a, { ...a, ownerNamespace: 'other' }],
    [a, { ...b, userId: a.userId }],
    [{ ...a, password: 'fake-secret' }],
    [{ ...a, userId: 3 }],
    [{ ...a, userId: undefined }],
    [{ ...a, sourceDigest: a.sourceDigest.toUpperCase() }],
    [{ ...a, ownerDigest: '0'.repeat(63) }],
    [{ ...a, sourceDigest: 'z'.repeat(64) }],
  ]
  for (const field of ['workspaceId', 'ownerNamespace', 'userId']) {
    for (const value of ['', ' ', '../fake-secret', 'a'.repeat(129), 'a\n'])
      invalid.push([{ ...a, [field]: value }])
  }
  for (const rows of invalid) {
    assert.throws(() => normalizedIcSourceBindings(rows as IcSourceBinding[]), sanitized)
    await writeFile(path, JSON.stringify(rows))
    await assert.rejects(readIcSourceBindings(path), sanitized)
  }
})
test('格式错误、转义重复键、空文件、超长和非法编码不回显原文', async (t) => {
  const { path } = await fixture(t)
  const duplicate = original.replace('"userId":', '"user\\u0049d":"fake-secret","userId":')
  for (const raw of [
    '',
    '[]',
    '{"fake-secret":',
    duplicate,
    Buffer.from([255]),
    original.padEnd(1024 * 1024 + 1),
  ]) {
    await writeFile(path, raw)
    await assert.rejects(readIcSourceBindings(path), sanitized)
  }
})
test('拒绝缺失文件、目录、文件和父目录软链及硬链', async (t) => {
  const { root, path } = await fixture(t)
  const alias = join(root, 'alias')
  const parent = join(root, 'parent')
  await symlink(path, alias)
  await symlink(root, parent, 'dir')
  for (const name of [root, alias, join(parent, 'sensitive-name.json'), join(root, 'missing')]) {
    await assert.rejects(readIcSourceBindings(name), sanitized)
  }
  const copy = join(root, 'hard')
  await link(path, copy)
  await assert.rejects(readIcSourceBindings(copy), sanitized)
  await assert.rejects(readIcSourceBindings(path), sanitized)
  assert.equal(await readFile(path, 'utf8'), original)
})
test('读取期间等长合法文件被替换，拒绝本次，下一次只读新文件', async (t) => {
  const { root, path } = await fixture(t)
  const next = join(root, 'replacement')
  const changed = original.replaceAll('user_A', 'user_Z')
  await writeFile(next, changed)
  const pending = readIcSourceBindings(path)
  renameSync(next, path)
  await assert.rejects(pending, sanitized)
  assert.equal((await readIcSourceBindings(path))[0]?.userId, 'user_Z')
  assert.equal(await readFile(path, 'utf8'), changed)
})
test('标识符允许冒号且不会混淆目标三元组，文件按字节限长', async (t) => {
  const { path } = await fixture(t)
  const rows = [
    { ...a, workspaceId: 'ws', ownerNamespace: ':ic', userId: 'u' },
    { ...b, workspaceId: 'ws:', ownerNamespace: 'ic', userId: 'u' },
  ]
  await writeFile(path, JSON.stringify(rows).padEnd(1024 * 1024))
  assert.deepEqual(await readIcSourceBindings(path), rows)
  assert.deepEqual(normalizedIcSourceBindings([]), [])
})
