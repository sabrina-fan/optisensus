import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { jmGeneratedBytes } from './support/mp-005-simulator-generation.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  runLostReceiptScenario,
  runAsyncRefreshScenario,
  runConcurrentActivationScenario,
} from './support/jm-010-generation-api-async.mts'
import { runUsageReviewScenario } from './support/jm-010-generation-api-usage.mts'
import { runNarrationTwoSegmentFlow } from './support/jm-010-generation-api-flow.mts'
import { runSubmitGuardScenario } from './support/jm-010-generation-api-guards.mts'
import { runIsolationScenario } from './support/jm-010-generation-api-isolation.mts'
import { runReplaceFlowScenario, runStaleGuardScenario } from './support/jm-010-generation-api-replace.mts'
import { runStopAndTimeoutScenario } from './support/jm-010-generation-api-stop.mts'
import { rejectShortTourProfile, runTourRouteScenario } from './support/jm-010-generation-api-tour.mts'
import { runNarrationReferenceScenario } from './support/jm-010-generation-jm008-narration.mts'
import { runTourCropReferenceScenario } from './support/jm-010-generation-jm008-tour-crop.mts'
import { runTourSourceChangeScenario } from './support/jm-010-generation-jm008-tour-source.mts'
import { runProfileBoundaryScenario } from './support/jm-010-generation-profile.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦分段生成编排 API',
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

test('口播两段链路：首段720p、确认与尾帧、后续480p、预算结算、停止后不派下一段', async () => {
  await runNarrationTwoSegmentFlow(env)
})

test('百炼三字段用量缺少费用时生成成功但预算保留待核对与执行标识，重复刷新与重放不误结算', async () => {
  await runUsageReviewScenario(env)
})

test('提交前守卫：素材、模型授权、模型停用与配置变更、预算、版本冲突均不调用供应商', async () => {
  await runSubmitGuardScenario(env)
})

test('丢回执恢复、幂等重放与冲突：同一幂等键不重复提交', async () => {
  await runLostReceiptScenario(env)
})

test('异步待查单：保存供应商任务号，重复提交受限，刷新查单取回成片并保持幂等', async () => {
  await runAsyncRefreshScenario(env)
})

test('停止与超时：支持取消时释放预留，不支持取消时保留待核对，超时不自动换账号或重提', async () => {
  await runStopAndTimeoutScenario(env)
})

test('单段替换保留版本、换装首段使旧尾帧失效并要求重新确认后再生成下一段', async () => {
  await runReplaceFlowScenario(env)
})

test('旧段不得覆盖新版本：在途替换期间版本切换后结果标记 superseded 且不产生新版本', async () => {
  await runStaleGuardScenario(env)
})

test('原带看提示词超过短档案 4000 字上限时不截断、不送单、不预留', async () => {
  await rejectShortTourProfile(env)
})

test('带看路线：按路线逐段 480p，同款只引用首段上衣，换装按原稿且不传前段视频', async () => {
  await runTourRouteScenario(env)
})

test('跨项目、跨工作空间、篡改与未知任务隔离，不泄露也不触发供应商', async () => {
  await runIsolationScenario(env)
})

test('JM-008 参考联调（口播）：加工后版本进入请求与记录，替换/移除/裁切使受影响段失效并须重新确认', async () => {
  await runNarrationReferenceScenario(env)
})

test('JM-008 参考联调（带看）：同服装使用首段上衣提取与换装标注分离，裁切失效重确认并保护冻结段', async () => {
  await runTourCropReferenceScenario(env)
})

test('带看首段换片模拟素材即使同音高也有独立摘要，重取原版仍返回原内容', () => {
  const original = 'av_sim_000000000000000000000002'
  const replacement = 'av_sim_000000000000000000000011'
  const digest = (version: string) => createHash('sha256').update(jmGeneratedBytes(version)).digest('hex')
  const first = digest(original)
  assert.notEqual(digest(replacement), first)
  assert.equal(digest(original), first)
})

test('JM-008 参考联调（带看）：首段替换后旧上衣失效、重提取并重新确认后放行，旧版本保留', async () => {
  await runTourSourceChangeScenario(env)
})

test('样片模式边界：显式 1080p/720p 覆盖统一按 480p 样片估算与预留，提交按实际档案拒绝且无副作用', async () => {
  await runProfileBoundaryScenario(env)
})

test('生成结果写回遇到并发手改，保留新文案与时长且只生成一个版本并结算一次', async () => {
  await runConcurrentActivationScenario(env)
})
