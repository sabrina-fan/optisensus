import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertRestartPendingRecovery } from './support/jm-011-recovery-restart-scenario.mts'
import {
  assertStoppedSubmittingRecovery,
  assertSubmittingResumeRecovery,
} from './support/jm-011-recovery-submitting-scenario.mts'
import { assertStopDownloadPersistence } from './support/jm-011-recovery-stop-download-scenario.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦恢复与单段重做 API',
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

test('JM-011 重启恢复：在途任务按原授权与原模型配置查单，不换身份重投或重复扣费', async () => {
  await assertRestartPendingRecovery(env)
})

test('JM-011 提交中断续投：submitting 同幂等键原配置续投，停止的中断提交确认未受理后释放预留', async () => {
  await assertSubmittingResumeRecovery(env)
  await assertStoppedSubmittingRecovery(env)
})

test('JM-011 停止持久化与完成段下载：重启后仍停止且不派下一段，完成段可下载并校验摘要', async () => {
  await assertStopDownloadPersistence(env)
})
