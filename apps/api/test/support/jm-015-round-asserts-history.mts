import assert from 'node:assert/strict'
import { sha256Hex } from './assets-http-flow.mts'
import { assertJmError, fetchGrant } from './jm-http-flow.mts'
import { LINE } from './jm-013-segment-review-fixtures.mts'
import {
  exportEditScript,
  readTask,
  restartTask,
  roundReadGrant,
  roundRecord,
  type RoundHistoryView,
} from './jm-015-flow.mts'
import {
  restartPayload,
  roundResponseOf,
  type HistorySetup,
  type RoundResponse,
} from './jm-015-round-support.mts'

async function assertRoundRecord(setup: HistorySetup, round: RoundHistoryView): Promise<void> {
  const recordResponse = await roundRecord(setup.base, setup.task.id, round.round_key)
  assert.equal(recordResponse.status, 200, `历史记录响应异常: ${recordResponse.text}`)
  const recordBody = recordResponse.body as {
    schema_version: string
    file_name: string
    record: Record<string, unknown> & {
      segments: Record<string, unknown>[]
      prompt_history: unknown[]
      media: { person?: { sha256: string } }
      budget: number
      spent: number
      authorized: boolean
      output: Record<string, unknown>
    }
  }
  assert.equal(recordBody.schema_version, 'jm.generation-record.v1')
  assert.ok(recordBody.file_name.includes('第1轮'))
  const record = recordBody.record
  assert.equal(record.task_id, setup.task.id)
  assert.equal(record.round_number, 1)
  assert.equal(record.round_key, 'r1')
  assert.equal(record.name, '历史轮次合成任务')
  assert.equal(record.budget, 600)
  assert.equal(record.spent, 120)
  assert.equal(record.authorized, true)
  assert.equal(record.segments.length, 2)
  assert.equal(record.prompt_history.length, 1)
  assert.equal(record.media.person?.sha256, setup.task.media.person?.sha256)
  assert.equal(record.output.file_name, setup.compositionFileName)
  for (const forbidden of [
    'platform_version_id',
    'platformVersionId',
    'holder_id',
    'holderId',
    'ownerNamespace',
    'workspaceId',
    'userId',
  ]) {
    assert.ok(!recordResponse.text.includes(forbidden), `历史记录不得包含 ${forbidden}`)
  }
}

async function assertRoundReadGrants(setup: HistorySetup, round: RoundHistoryView): Promise<void> {
  const fullGrant = await roundReadGrant(setup.base, setup.task.id, round.round_key, {
    kind: 'full_video',
    purpose: 'preview',
  })
  assert.equal(fullGrant.status, 200, fullGrant.text)
  const full = (fullGrant.body as { grant: { versionId: string } }).grant
  assert.equal(full.versionId, setup.compositionVersionId)
  async function transferredSha(segmentIndex: number): Promise<string> {
    const response = await roundReadGrant(setup.base, setup.task.id, round.round_key, {
      kind: 'segment',
      segment_index: segmentIndex,
      purpose: 'transfer',
    })
    assert.equal(response.status, 200, response.text)
    const grant = (
      response.body as {
        grant: {
          url: string
          method: 'GET'
          expiresAt: string
          purpose: 'preview' | 'transfer'
          versionId: string
        }
      }
    ).grant
    const fetched = await fetchGrant(grant)
    return sha256Hex(fetched.bytes)
  }
  assert.equal(await transferredSha(1), setup.segmentSha[0])
  assert.equal(await transferredSha(2), setup.segmentSha[1])
  assertJmError(
    await roundReadGrant(setup.base, setup.task.id, 'rk-missing', { kind: 'full_video' }),
    setup.base.group,
    404,
    'JM_ROUND_NOT_FOUND',
  )
}

export async function assertRoundDownloads(setup: HistorySetup, rounds: RoundHistoryView[]): Promise<void> {
  const round = rounds[0]!
  await assertRoundRecord(setup, round)
  await assertRoundReadGrants(setup, round)
}

async function assertSecondRoundCreated(setup: HistorySetup): Promise<RoundResponse> {
  const current = await readTask(setup.base, setup.task.id)
  const second = roundResponseOf(
    await restartTask(
      setup.base,
      current.id,
      restartPayload(current, 'rk-round-2', {
        name: '第三轮历史任务',
        segments: [
          { text: LINE, duration: 8 },
          { text: LINE, duration: 5 },
        ],
      }),
    ),
  )
  assert.equal(second.unchanged, false)
  assert.equal(second.task.round_number, 3)
  assert.equal(second.task.round_key, 'rk-round-2')
  assert.equal(second.task.spent, 0)
  assert.equal(second.rounds.length, 2)
  assert.deepEqual(
    second.rounds.map((round) => round.round_number),
    [1, 2],
  )
  const roundTwo = second.rounds[1]!
  assert.equal(roundTwo.output, null)
  assert.equal(roundTwo.spent, 0)
  assert.equal(roundTwo.authorized, false)
  assert.deepEqual(
    roundTwo.downloads.map((item) => item.kind),
    ['record', 'segment', 'segment'],
  )
  const replayFirst = roundResponseOf(
    await restartTask(
      setup.base,
      second.task.id,
      restartPayload(second.task, 'rk-round-1', {
        expectedVersion: undefined,
      }),
    ),
  )
  assert.equal(replayFirst.unchanged, true)
  assert.equal(replayFirst.task.round_number, 3)
  assert.equal(replayFirst.rounds.length, 2)
  return second
}

async function assertExportAfterSecondRound(setup: HistorySetup, second: RoundResponse): Promise<void> {
  const exported = await exportEditScript(setup.base, setup.task.id)
  assert.equal(exported.status, 200, exported.text)
  const body = exported.body as {
    status: string
    schema_version: string
    export: {
      task_id: string
      task_version: number
      round: { number: number; key: string }
      planned_segments: Record<string, unknown>[]
      history: Record<string, unknown>[]
      task_name: string
    }
  }
  assert.equal(body.status, 'ok')
  assert.equal(body.schema_version, 'jm.edit-script.export.v1')
  assert.equal(body.export.task_id, setup.task.id)
  assert.equal(body.export.task_version, second.task.version)
  assert.equal(body.export.round.number, 3)
  assert.equal(body.export.round.key, 'rk-round-2')
  assert.equal(body.export.planned_segments.length, 2)
  assert.equal(body.export.planned_segments[0]?.duration, 8)
  assert.equal(body.export.history.length, 2)
  assert.equal(
    (body.export.history[0] as { output: { file_name: string } }).output.file_name,
    setup.compositionFileName,
  )
  assert.equal((body.export.history[1] as { output: unknown }).output, null)
  for (const forbidden of [
    'platform_version_id',
    'platformVersionId',
    'holder_id',
    'holderId',
    'ownerNamespace',
    'workspaceId',
    'credentialAlias',
  ]) {
    assert.ok(!exported.text.includes(forbidden), `剪辑稿导出不得包含 ${forbidden}`)
  }
}

export async function assertSecondRoundAndExport(setup: HistorySetup): Promise<void> {
  const second = await assertSecondRoundCreated(setup)
  await assertExportAfterSecondRound(setup, second)
}
