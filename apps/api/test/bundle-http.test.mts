import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { withRejectedBundleEntry } from '../../../infrastructure/database/support/bundle-failure.mts'
import { after, test } from 'node:test'
import { join } from 'node:path'
import { unlinkSync, writeFileSync } from 'node:fs'
import { bundleFixture, bundleItem, pixel } from './support/bundle-fixtures.mts'
import { startRemakePlanHarness } from './support/remake-plan-http-harness.mts'
import { flowAdminRequest } from './support/platform-admin-http.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

const root = bundleFixture()
after(root.close)
const h = await startRemakePlanHarness()
after(() => h.close())
await h.restart({ OPTISENSUS_BUNDLE_ROOT: root.root })
const ctx = h.context()
const owner = await createSyntheticGroup(ctx, 'data-owner', 'ic')
const peer = await createSyntheticGroup(ctx, 'data-peer', 'ic')
const other = await createSyntheticGroup(ctx, 'data-other', 'cy')
const url = '/v1/admin/bundles'
const base = (g: SyntheticGroup) => '/v1/workbench/workspaces/' + g.workspaceId + '/workbenches/ic/bundles'
const request = (g: SyntheticGroup, path = '', body?: unknown) =>
  ctx.client.request(base(g) + path, { cookie: g.account.cookie, ...(body ? { method: 'POST', body } : {}) })
const admin = (path: string, body?: unknown) =>
  flowAdminRequest(ctx, url + path, body ? { method: 'POST', body } : {})
const preview = (release: string) => admin('/preflight', { release })
type Summary = {
  id: string
  key: string
  visibility: string
  title: string
  revision: number
  payload: unknown
}
async function list(g: SyntheticGroup) {
  const result = await request(g)
  assert.equal(result.status, 200, result.text)
  return (result.body as { items: Summary[] }).items
}
function detail(result: ApiResponse) {
  assert.ok([200, 201].includes(result.status), result.text)
  return (result.body as { item: Summary }).item
}
function publishArgs(result: ApiResponse) {
  assert.equal(result.status, 200, result.text)
  const { release, digest, targetUserId } = result.body as {
    release: string
    digest: string
    targetUserId: string | null
  }
  return { release, digest, targetUserId }
}
const media = root.asset(pixel)
const entry = bundleItem('shared', [media])
const personal = bundleItem('portrait', [{ ...media, visibility: 'personal' }], 'personal')
const release = root.release(
  [
    entry,
    personal,
    bundleItem('mixed', personal.media),
    { ...bundleItem('hold', [], 'hold'), reason: 'rights' },
    { ...bundleItem('dependency', [], 'excluded'), reason: 'runtime' },
  ],
  1,
  owner.account.userId,
)

test('DATA-001 受控清单预检不写数据，混合与存疑项隔离，禁止错绑和替换清单', async () => {
  const result = await preview(release)
  const body = publishArgs(result)
  assert.deepEqual((result.body as { counts: unknown }).counts, {
    discovered: 5,
    shared: 1,
    personal: 1,
    held: 2,
    failed: 0,
    excluded: 1,
  })
  assert.ok(!result.text.includes('保留原有镜头'))
  assert.equal(body.targetUserId, owner.account.userId)
  assert.equal(
    (await ctx.client.request(url + '/publish', { method: 'POST', cookie: owner.account.cookie, body }))
      .status,
    403,
  )
  assert.equal((await admin('/publish', { ...body, targetUserId: peer.account.userId })).status, 409)
  assert.equal((await admin('/publish', { ...body, digest: '0'.repeat(64) })).status, 409)
  assert.equal((await preview('../invalid')).status, 400)
  assert.deepEqual(await list(owner), [])
})

test('DATA-001 并发重跑只有一个批次，开通工作台即共享，私有详情和相同字节的直链仅本人可读', async () => {
  const body = publishArgs(await preview(release))
  const results = await Promise.all([admin('/publish', body), admin('/publish', body)])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 201],
  )
  const ours = await list(owner)
  const theirs = await list(peer)
  assert.equal(ours.length, 2)
  assert.equal(theirs.length, 1)
  assert.equal(theirs[0]!.key, 'shared')
  const shared = '/' + theirs[0]!.id
  const mine = '/' + ours.find((e) => e.visibility === 'personal')!.id
  assert.deepEqual(detail(await request(peer, shared)).payload, entry.payload)
  assert.equal((await request(peer, shared, { title: '篡改' })).status, 404)
  assert.equal(
    (await request(peer, shared + '/save', { expectedRevision: 1, payload: {}, title: '篡改' })).status,
    404,
  )
  for (const part of ['', '/media/cover', '/copy']) {
    const req = part === '/copy' ? { requestId: 'wrong' } : undefined
    assert.equal((await request(peer, mine + part, req)).status, 404)
    assert.equal((await request(other, shared + part, req)).status, 403)
  }
  const image = await request(owner, mine + '/media/cover')
  assert.deepEqual(image.bytes, pixel)
  assert.match(image.headers.get('Cache-Control') ?? '', /no-store/u)
  assert.equal((await request(owner, mine + '/media/unknown')).status, 404)
  assert.equal((await admin('/publish', body)).status, 200)
  assert.equal((await list(peer)).length, 1)
  assert.equal((await admin('/' + release)).status, 200)
})

test('DATA-001 各自复制和编辑，不覆盖共享原件；版本替换、下架与重启保留已引用媒体', async () => {
  const path = '/' + (await list(peer))[0]!.id
  const copy = async (g: SyntheticGroup) =>
    detail(await request(g, path + '/copy', { requestId: 'same-key' }))
  const a = await copy(owner)
  const b = await copy(peer)
  assert.notEqual(a.id, b.id)
  assert.equal((await copy(owner)).id, a.id)
  const mine = '/' + a.id
  const save = { expectedRevision: 1, title: '修改自己的副本', payload: { shots: [4] } }
  const saved = detail(await request(owner, mine + '/save', save))
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.payload, save.payload)
  assert.equal((await request(owner, mine + '/save', save)).status, 409)
  assert.equal((await request(peer, mine)).status, 404)
  assert.equal((await request(peer, mine + '/media/cover')).status, 404)
  assert.deepEqual(detail(await request(peer, '/' + b.id)).payload, entry.payload)
  assert.deepEqual(detail(await request(owner, path)).payload, entry.payload)
  const next = root.release([{ ...entry, title: '第二版' }], 2)
  assert.equal((await admin('/publish', publishArgs(await preview(next)))).status, 201)
  assert.equal((await request(owner, path)).status, 404)
  assert.equal((await request(peer, path + '/copy', { requestId: 'retired' })).status, 404)
  const active = '/' + (await list(peer)).find((i) => i.visibility === 'shared')!.id
  assert.equal(detail(await request(peer, active)).title, '第二版')
  assert.equal((await admin('/' + next + '/withdraw', {})).status, 200)
  assert.equal((await admin('/' + next + '/withdraw', {})).status, 200)
  assert.equal((await admin('/publish', publishArgs(await preview(next)))).status, 409)
  assert.equal((await request(owner, active + '/media/cover')).status, 404)
  await h.restart({ OPTISENSUS_BUNDLE_ROOT: root.root })
  Object.assign(ctx, h.context())
  assert.deepEqual(
    (await list(owner)).map((e) => e.id),
    [a.id],
  )
  assert.deepEqual(detail(await request(owner, mine)).payload, save.payload)
  assert.deepEqual((await request(owner, mine + '/media/cover')).bytes, pixel)
  assert.equal((await request(peer, mine)).status, 404)
})

test('DATA-001 缺件或复核时被替换的文件不能部分发布，重新提交不需重建旧副本', async () => {
  const next = root.release([entry, bundleItem('second')], 3)
  const body = publishArgs(await preview(next))
  const file = join(root.root, 'objects', media.sha256)
  unlinkSync(file)
  assert.equal((await admin('/publish', body)).status, 409)
  assert.equal((await list(peer)).length, 1)
  writeFileSync(file, Buffer.alloc(pixel.length))
  assert.equal((await admin('/publish', body)).status, 409)
  assert.equal((await list(peer)).length, 1)
  writeFileSync(file, pixel)
  assert.equal((await admin('/publish', body)).status, 201)
  assert.equal((await list(peer)).length, 3)
  assert.equal((await admin('/publish', publishArgs(await preview(root.release([entry], 3))))).status, 409)
})

test('DATA-001 未绑定只隔离个人条目，正文、账号键、路径或主动内容不得泄漏到预检或用户目录', async () => {
  const payloads = [
    { message: 'Bearer ' + 'x'.repeat(24) },
    { detail: { accountId: 'local-test-user' } },
    { source: '/Users/qa-test/example.mp4' },
    { nested: ['<script>alert(0)</script>'] },
  ]
  const unsafe = payloads.map((payload, n) => ({ ...bundleItem('unsafe-' + n), payload }))
  const next = root.release([entry, personal, ...unsafe], 4)
  const result = await preview(next)
  const body = publishArgs(result)
  assert.equal(body.targetUserId, null)
  assert.deepEqual((result.body as { counts: unknown }).counts, {
    discovered: 6,
    shared: 1,
    personal: 0,
    held: 5,
    failed: 0,
    excluded: 0,
  })
  assert.doesNotMatch(result.text, /Bearer|local-test-user|qa-test|<script>/u)
  assert.equal((await admin('/publish', body)).status, 201)
  const active = (await list(owner)).filter((x) => x.visibility !== 'copy')
  assert.deepEqual(
    active.map((x) => x.key),
    ['shared'],
  )
  const image = base(owner) + '/' + active[0]!.id + '/media/cover'
  const part = await ctx.client.request(image, {
    cookie: owner.account.cookie,
    headers: { Range: 'bytes=1-7' },
  })
  assert.equal(part.status, 206)
  assert.deepEqual(part.bytes, pixel.subarray(1, 8))
  assert.equal((await ctx.client.request(image, { cookie: peer.account.cookie })).status, 403)
  assert.equal(
    (await ctx.client.request(image, { cookie: owner.account.cookie, headers: { Range: 'bytes=100000-' } }))
      .status,
    416,
  )
})

test('DATA-001 静态预设保留渐变、阴影和纯色变量，脚本、外链和内联事件无法发布', async () => {
  const svg = (text: string) =>
    root.asset(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + text + '</svg>'),
      'image',
      'shared',
      'image/svg+xml',
    )
  const legitimate = svg(
    '<defs><pattern id="fabric"/><filter id="soft"><feDropShadow dx="1"/></filter></defs><path style="--base:#abcabc;--light:#abcdef;--dark:#111111" fill="url(#fabric)"/>',
  )
  const cases = [
    '<script/>',
    '<image href="https://example.invalid/"/>',
    '<path onload="x"/>',
    '<path style="fill:url(https://example.invalid/)"/>',
    '<path fill="url(//example.invalid/)"/>',
    '<foreignObject/>',
  ]
  const assets = [legitimate, ...cases.map(svg)]
  const check = await preview(
    root.release(
      assets.map((file, n) => bundleItem('svg-' + n, [file])),
      5,
    ),
  )
  const body = publishArgs(check)
  assert.deepEqual((check.body as { counts: unknown }).counts, {
    discovered: 7,
    shared: 1,
    personal: 0,
    held: 0,
    failed: 6,
    excluded: 0,
  })
  assert.equal((await admin('/publish', body)).status, 409)
  assert.equal((await list(peer)).length, 2)
})

test('DATA-001 Python 清点合成包后，写入中途失败保留原版并可原样重跑', async () => {
  const directory = new URL('../../../', import.meta.url)
  const next = execFileSync(
    process.platform === 'win32' ? 'python' : 'python3',
    ['-B', '-m', 'tools.bundle_release.test_prepare', root.root],
    {
      cwd: directory,
      input: pixel,
      encoding: 'utf8',
      timeout: 30000,
    },
  ).trim()
  assert.match(next, /^[a-f0-9]{64}$/u)
  const result = await preview(next)
  const body = publishArgs(result)
  assert.deepEqual((result.body as { counts: unknown }).counts, {
    discovered: 4,
    shared: 2,
    personal: 0,
    held: 1,
    failed: 0,
    excluded: 1,
  })
  const existing = await list(peer)
  await withRejectedBundleEntry(h.space, async () => {
    const failure = await admin('/publish', body)
    assert.equal(failure.status, 500)
    assert.doesNotMatch(failure.text, /synthetic_write_failure/u)
    assert.equal((await admin('/' + next)).status, 404)
    assert.deepEqual(await list(peer), existing)
  })
  assert.equal((await admin('/publish', body)).status, 201)
  assert.equal((await admin('/publish', body)).status, 200)
  const current = (await list(peer)).filter((row) => row.visibility !== 'copy')
  assert.deepEqual(
    current.map((row) => row.key),
    ['first-case', 'second-case'],
  )
  const asset = await request(peer, '/' + current[0]!.id + '/media/cover')
  assert.deepEqual(asset.bytes, pixel)
})

test('DATA-001 未配置审核目录与资料已下架能明确区分', async () => {
  await h.restart({ OPTISENSUS_BUNDLE_ROOT: '' })
  Object.assign(ctx, h.context())
  const res = await preview(release)
  assert.equal(res.status, 503)
  assert.equal((res.body as { code: string }).code, 'BUNDLE_DISABLED')
})
