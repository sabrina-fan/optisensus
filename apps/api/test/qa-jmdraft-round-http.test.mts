import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { adminSqlTransaction } from '@optisensus/database'
import { waitForDraftLock } from '../../../infrastructure/database/support/jm-write-concurrency-probe.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { apiContext } from './support/jm-010-generation-api-checks.mts'
import {
  createParkTask,
  draftViewOf,
  jm015Base,
  readDraft,
  readTask,
  restartTask,
  saveDraft,
} from './support/jm-015-flow.mts'
import { restartPayload, roundResponseOf } from './support/jm-015-round-support.mts'
import { assertJmError } from './support/jm-http-flow.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM-015 草稿轮次竞争',
    media: true,
    models: true,
  })
})
after(async () => {
  await env?.stop()
})

function draft(task: string, checkpoint: string, script: string, edited_at: number) {
  return { task, version: 1, baseline: 'synthetic', checkpoint, edited_at, snapshot: { script } }
}

for (const explicit of [false, true]) {
  test(`JM-015 ${explicit ? '指定' : '省略'}轮次，保存期间重制不能把旧轮备份报作当前手稿`, async () => {
    const base = await jm015Base(apiContext(env), env, explicit ? 'explicit' : 'implicit')
    const task = await createParkTask(base)
    const old = { ...draft(task.id, 'old', '旧轮手写稿', 9000), ...(explicit ? { round_key: 'r1' } : {}) }
    // 允许查询，在写入前暂停。重制 HTTP 完成后才释放锁。
    const { pending, restarted } = await adminSqlTransaction(base.adminUrl, async (execute) => {
      await execute('LOCK TABLE business.jm_editor_drafts IN SHARE MODE')
      const pending = saveDraft(base, task.id, old)
      assert.equal((await readTask(base, task.id)).round_key, 'r1')
      await waitForDraftLock(execute)
      const restarted = roundResponseOf(await restartTask(base, task.id, restartPayload(task, 'next-round')))
      return { pending, restarted }
    })
    const response = await pending
    assert.equal(draftViewOf(await readDraft(base, task.id)), null)
    // 不指定轮次重试同一检查点。如果旧稿没留下，重试就会被当成新轮的首次写入。
    const retry = await saveDraft(base, task.id, draft(task.id, 'old', '旧轮手写稿', 9000))
    assertJmError(retry, base.group, 400, 'JM_DRAFT_INVALID')
    assert.equal(draftViewOf(await readDraft(base, task.id)), null)
    const fresh = draft(task.id, 'fresh', '新轮手写稿', 1000)
    const saved = draftViewOf(await saveDraft(base, task.id, fresh))
    assert.equal(saved?.round_key, 'next-round')
    assert.deepEqual(saved?.snapshot, fresh.snapshot)
    assert.deepEqual(draftViewOf(await readDraft(base, task.id)), saved)
    assert.equal((await readTask(base, task.id)).version, restarted.task.version)
    assertJmError(response, base.group, 400, 'JM_DRAFT_INVALID')
  })
}

test('JM-015 同轮重试幂等，跨轮检查点冲突不能用旧稿确认新稿', async () => {
  const base = await jm015Base(apiContext(env), env, 'collision')
  const task = await createParkTask(base)
  const old = draft(task.id, 'shared', '第一轮手稿', 5000)
  const first = draftViewOf(await saveDraft(base, task.id, old))
  assert.deepEqual(draftViewOf(await saveDraft(base, task.id, old)), first)
  roundResponseOf(await restartTask(base, task.id, restartPayload(task, 'second')))
  const fresh = draft(task.id, 'fresh', '第二轮手稿', 1000)
  const saved = draftViewOf(await saveDraft(base, task.id, fresh))
  for (const key of [{}, { round_key: 'second' }]) {
    const collision = { ...draft(task.id, 'shared', '第二轮修改', 6000), ...key }
    const response = await saveDraft(base, task.id, collision)
    assert.deepEqual(draftViewOf(await readDraft(base, task.id)), saved)
    assertJmError(response, base.group, 400, 'JM_DRAFT_INVALID')
  }
})

// 重制先于查询完成，即使请求只会回放检查点或返回较新的手稿，也要校验轮次。
for (const replay of [false, true]) {
  test(`JM-015 重制后不能用旧轮${replay ? '同一检查点' : '较新手稿'}响应迟到的保存`, async () => {
    const base = await jm015Base(apiContext(env), env, replay ? 'replay' : 'latest')
    const task = await createParkTask(base)
    const original = draft(task.id, 'original', '旧轮最新手稿', 5000)
    const saved = draftViewOf(await saveDraft(base, task.id, original))
    assert.deepEqual(saved?.snapshot, original.snapshot)
    const late = replay ? original : draft(task.id, 'late', '旧轮早期手稿', 1000)
    const { pending } = await adminSqlTransaction(base.adminUrl, async (execute) => {
      await execute('LOCK TABLE business.jm_editor_drafts IN ACCESS EXCLUSIVE MODE')
      const pending = saveDraft(base, task.id, late)
      assert.equal((await readTask(base, task.id)).round_key, 'r1')
      await waitForDraftLock(execute)
      roundResponseOf(await restartTask(base, task.id, restartPayload(task, 'after-read')))
      return { pending }
    })
    assertJmError(await pending, base.group, 400, 'JM_DRAFT_INVALID')
    assert.equal(draftViewOf(await readDraft(base, task.id)), null)
  })
}
