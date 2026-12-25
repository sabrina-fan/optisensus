import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canPauseDetail,
  canResumeDetail,
  pauseTargetOptions,
  resumeSummaryText,
} from '../lib/edit-approval-model.ts'

const base = {
  editId: 'eda_1',
  stage: 'screenshots' as const,
  version: 1,
  paused: false,
  checkpoint: null,
}

test('审批详情决定是否可暂停与继续，并限制目标阶段', () => {
  assert.equal(canPauseDetail({ ...base, checkpoint: null }), true)
  assert.equal(canResumeDetail({ ...base, checkpoint: null }), false)
  assert.deepEqual(pauseTargetOptions('screenshots'), ['screenshots', 'sample', 'final'])
  assert.deepEqual(pauseTargetOptions('sample'), ['sample', 'final'])
  assert.deepEqual(pauseTargetOptions('final'), ['final'])
})

test('暂停状态禁用写入且显示检查点与目标阶段', () => {
  const paused = {
    ...base,
    paused: true,
    checkpoint: {
      checkpointId: 'edc_1',
      flowVersion: 1,
      stage: 'screenshots' as const,
      targetStage: 'sample' as const,
      selection: { slot: 'B' as const },
      status: 'active' as const,
      createdByUserId: 'usr_1',
      createdAt: '2026-12-25T00:00:00.000Z',
      consumedByUserId: null,
      consumedAt: null,
      consumedFlowVersion: null,
      resumeCount: 0,
    },
  }
  assert.equal(canPauseDetail(paused), false)
  assert.equal(canResumeDetail(paused), true)
  assert.match(resumeSummaryText('sample', ['screenshots'], false), /截图/u)
  assert.match(resumeSummaryText('sample', [], true), /无需重复/u)
})
