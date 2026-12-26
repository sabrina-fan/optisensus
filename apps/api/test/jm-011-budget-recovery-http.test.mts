import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  assertCancelledConcurrentRecovery,
  assertFailedReleaseRestartRecovery,
  assertSettlementRestartRecovery,
  assertSettlementRetryRecovery,
} from './support/jm-011-budget-recovery-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦账务意图恢复 API',
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

test('JM-011 结算意图恢复：首次回执失败保留待核对，查单幂等闭合且缺回执不伪造零', async () => {
  await assertSettlementRetryRecovery(env)
})

test('JM-011 结算意图重启恢复：成功终态重启后按原身份查回执结算一次，不重投不重复扣费', async () => {
  await assertSettlementRestartRecovery(env)
})

test('JM-011 失败终态释放意图重启恢复：首次释放失败后重启按平台终态释放一次', async () => {
  await assertFailedReleaseRestartRecovery(env)
})

test('JM-011 取消终态并发恢复：停止后首次释放失败，并发查单只释放一次且账本闭合', async () => {
  await assertCancelledConcurrentRecovery(env)
})
