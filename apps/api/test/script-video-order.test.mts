import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectScriptVideoStore } from '../src/script-video/store.ts'
import { startModelHarness } from './support/mp-005-harness.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  type ScriptDetail,
  type ScriptTaskView,
  type ScriptVideoTarget,
} from './support/script-video-http-flow.mts'

// 只插入隔离库合成记录。同一毫秒、逆序 ID 和逆序写入，避免依赖随机碰撞。
async function seedTiedTasks(url: string, target: ScriptVideoTarget, copyId: string) {
  const store = await connectScriptVideoStore(url)
  const { group, project } = target
  const scope = {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    workbench: 'ic' as const,
    ownerUserId: group.account.userId,
    projectId: project.id,
  }
  const timestamp = new Date().toISOString()
  try {
    for (const itemKey of ['100', '99', '02', '01']) {
      for (const kind of ['video', 'storyboard'] as const) {
        const id = 'svt_' + String(200 - Number(itemKey)) + (kind === 'video' ? '-a' : '-b')
        await store.createTask({
          id,
          scope,
          copyId,
          version: 1,
          kind,
          itemKey,
          status: 'pending',
          attempt: 1,
          profileKey: kind + '-default',
          requestKey: 'order-' + id,
          invocationId: null,
          result: {},
          errorCode: null,
          errorMessage: null,
          createdByUserId: scope.ownerUserId,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
      }
    }
  } finally {
    await store.disconnect()
  }
  return timestamp
}

test('IC-017 同毫秒任务按脚本数字行号返回，同一行先分镜后视频，重开不派单', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'order')
  const input = {
    requestKey: 'order-history',
    name: '百行脚本',
    scriptsText: Array.from({ length: 100 }, (_, i) => '竖屏 8 秒\n旁白：第' + (i + 1) + '段').join(
      '\n---\n',
    ),
  }
  const created = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', input), 201)
  assert.equal(created.version.rows[99]?.itemKey, '100')
  const copyId = created.copy.copyId
  const timestamp = await seedTiedTasks(h.space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!, target, copyId)
  const opened = bodyOf<{ tasks: Array<ScriptTaskView & { createdAt: string }> }>(
    await scriptVideoRequest(ctx, target, 'GET', '/' + copyId),
    200,
  )
  assert.deepEqual(
    opened.tasks.map((task) => task.itemKey + '-' + task.kind),
    [
      '01-storyboard',
      '01-video',
      '02-storyboard',
      '02-video',
      '99-storyboard',
      '99-video',
      '100-storyboard',
      '100-video',
    ],
  )
  for (const task of opened.tasks) assert.equal(task.createdAt, timestamp)
  const replay = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', input), 200)
  assert.deepEqual(replay.tasks, opened.tasks)
  assert.equal(h.simulator.operations.length, 0)
})
