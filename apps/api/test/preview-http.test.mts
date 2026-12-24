import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  runFaultRecoveryScenario,
  runIsolationScenario,
  runTranscodeFailureScenario,
} from './support/preview-http-fault-scenarios.mts'
import {
  runDiscoveryScenario,
  runExportIsolationScenario,
  runMainPreviewScenario,
  runPendingScenario,
  runRotatedPreviewScenario,
  runVfrMappingScenario,
} from './support/preview-http-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'preview',
    label: '预览 API',
    media: true,
    previewCacheTtlSeconds: 0,
    previewWaitMs: 150,
  })
})

after(async () => {
  await env?.stop()
})

test('4K 低清代理、变帧率映射、缺帧提示、缓存复用与正式导出隔离', async () => {
  await runMainPreviewScenario(env)
})

test('变帧率映射命中源时基，缺帧区间返回显式提示且越界拒绝', async () => {
  await runVfrMappingScenario(env)
})

test('旋转视频按展示方向生成代理，末帧未确认保留警告', async () => {
  await runRotatedPreviewScenario(env)
})

test('同项目不同用户缓存隔离，清理只释放代理持有且不触碰原件', async () => {
  await runIsolationScenario(env)
})

test('正式导出只读取原版本，代理版本不能作为业务版本导出', async () => {
  await runExportIsolationScenario(env)
})

test('挂起执行恢复与丢回执查单，不重复转码', async () => {
  await runPendingScenario(env)
})

test('fault 注入：丢回执查单恢复，查单未知时下次重提同键而不重复执行', async () => {
  await runDiscoveryScenario(env)
})

test('fault 注入：持有失败与写入完成失败可安全重试，清理释放失败保留索引', async () => {
  await runFaultRecoveryScenario(env)
})

test('转码失败返回 502 并切换新幂等键，无效探测与拒绝输出显式报错', async () => {
  await runTranscodeFailureScenario(env)
})
