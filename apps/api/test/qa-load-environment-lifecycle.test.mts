import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import { mkdir, rm, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import test, { type TestContext } from 'node:test'
import { foreign, postgres, redis, state } from './support/qa-load-environment-synthetic.mts'

const synthetic = new URL('./support/qa-load-environment-synthetic.mts', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? ''
    const compose = parent.endsWith('/integration/compose.mts') && specifier === 'node:child_process'
    const setup = /\/qa-load-environment-(setup|support)\.mts$/.test(parent)
    const real =
      ['node:fs', 'node:fs/promises', 'node:path', './startup-cleanup.mts'].includes(specifier) ||
      specifier.endsWith('/safety.mts')
    if (compose || (setup && !real)) return { url: synthetic, shortCircuit: true }
    return next(specifier, context)
  },
})
const { startQaLoadEnvironment } = await import('./support/qa-load-environment.mts')
test.after(() => hooks.deregister())

function batch(t: TestContext) {
  state.fault = ''
  state.closeFault = ''
  state.open.clear()
  state.containers.clear()
  state.removed = []
  state.ca = ['original']
  const runId = 'qaload-' + randomUUID().slice(0, 18)
  const workspace = new URL('../../../.cache/qa-load/' + runId + '/', import.meta.url)
  t.after(() => rm(workspace, { recursive: true, force: true }))
  return { runId, workspace, start: () => startQaLoadEnvironment({ runId }) }
}

for (const fault of ['storage_config_invalid', 'prepare', 'load', 'provider', 'configure', 'partial']) {
  test('QA-SHARED 启动失败回收本批 ' + fault, async (t) => {
    const { start, workspace } = batch(t)
    state.fault = fault
    await assert.rejects(start(), new RegExp(fault))
    assert.deepEqual([...state.containers.keys()], [])
    assert.deepEqual([...state.open], [])
    assert.equal(existsSync(workspace), false)
    assert.deepEqual(state.ca, ['original'])
  })
}
test('正常退出并发重复释放仅清理一次，不删除同名替换资源', async (t) => {
  const { start } = batch(t)
  const env = await start()
  assert.equal(state.containers.size, 2)
  const sameLabels = state.containers.get(postgres)!
  state.containers.delete(postgres)
  state.containers.set(foreign, sameLabels)
  await Promise.all([env.dispose(), env.dispose()])
  assert.deepEqual(state.removed, [redis])
  assert.deepEqual([...state.containers.keys()], [foreign])
  assert.deepEqual([...state.open], [])
  assert.deepEqual(state.ca, ['original'])
})
test('预存项目不可接管或删除', async (t) => {
  const { start } = batch(t)
  state.containers.set(foreign, 'existing')
  await assert.rejects(start(), { code: 'DOCKER_PROJECT_EXISTS' })
  assert.deepEqual([...state.containers.keys()], [foreign])
})
test('预存工作区不可接管', async (t) => {
  const { start, workspace } = batch(t)
  await mkdir(workspace, { recursive: true })
  await assert.rejects(start(), { code: 'EEXIST' })
  assert.ok(existsSync(workspace))
  assert.equal(state.containers.size, 0)
})

test('stopAll 保留核验所需批次，dispose 只回收自身并保留其他证书', async (t) => {
  const { start, workspace } = batch(t)
  const env = await start()
  state.ca.push('peer')
  await env.stopAll()
  assert.ok(existsSync(workspace))
  assert.equal(state.containers.size, 2)
  assert.equal(state.open.has('db'), true)
  await env.dispose()
  assert.deepEqual(state.ca, ['original', 'peer'])
  assert.equal(existsSync(workspace), false)
  assert.equal(state.containers.size, 0)
  assert.deepEqual([...state.open], [])
  state.containers.set(foreign, 'peer')
  await env.dispose()
  assert.deepEqual([...state.containers.keys()], [foreign])
})

test('启动和清理都失败时保留原错和现场，继续释放其余资源', async (t) => {
  const { start, workspace } = batch(t)
  state.fault = 'storage_config_invalid'
  state.closeFault = 'gateway'
  await assert.rejects(start(), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.match(String(error.cause), /storage_config_invalid/)
    assert.match(error.message, /gateway/)
    return true
  })
  assert.ok(existsSync(workspace))
  assert.deepEqual([...state.open], ['gateway'])
  assert.equal(state.containers.size, 0)
})

test('替换工作区后不按原路径删除，也不影响本批容器回收', async (t) => {
  const { start, workspace } = batch(t)
  const env = await start()
  const moved = new URL('../moved-' + env.runId + '/', workspace)
  await rename(workspace, moved)
  t.after(() => rm(moved, { recursive: true, force: true }))
  await mkdir(workspace)
  await assert.rejects(env.dispose(), /已替换/)
  assert.ok(existsSync(workspace))
  assert.ok(existsSync(moved))
  assert.equal(state.containers.size, 0)
})

test('Docker 声称成功但仍有本批容器时报告残留并保留工作区', async (t) => {
  const { start, workspace } = batch(t)
  const env = await start()
  state.fault = 'residual'
  await assert.rejects(env.dispose(), { code: 'DOCKER_CLEANUP_INCOMPLETE' })
  assert.equal(state.containers.size, 2)
  assert.ok(existsSync(workspace))
})
