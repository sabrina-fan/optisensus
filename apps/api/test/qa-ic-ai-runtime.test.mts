import { mixedAudioImage, mixedVideo } from './qa-ic-ai-runtime-media.mts'
import {
  autoToolsChanged,
  autoSticky,
  autoProfile,
  autoNativeCall,
  autoEdit,
  autoRestricted,
  autoError,
  runAutoScenario,
  autoBudget,
  autoFailed,
  autoPlain,
  autoHistory,
  autoRevoke,
} from './qa-ic-ai-runtime-auto.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startQaAiRuntime, type QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { runNativeFallbackScenario } from './qa-ic-ai-runtime-fallback.mts'
import { runIntentScenario } from './qa-ic-ai-runtime-intent.mts'
import { runRevokeScenario } from './qa-ic-ai-runtime-revoke.mts'
import { runToolHistoryScenario } from './qa-ic-ai-runtime-tool-history.mts'

let runtime: QaAiRuntime

before(async () => {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  runtime = await startQaAiRuntime()
})

after(async () => {
  if (!runtime) return
  await runtime.dispose()
  assert.equal(runtime.exists(), false, '测试临时工作区应已清理')
})

test('IC-010 工具历史经真实中台转换后到达百炼，业务与中台计量一致', async (t) => {
  await runToolHistoryScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 意图分流经业务与中台送到百炼，并分别计量', async (t) => {
  await runIntentScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 百炼原生回退信号拒绝且同键重试不重复送单或计量', async (t) => {
  await runNativeFallbackScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 撤销画布助手授权后新请求与原单重放均被拒绝且无出站', async (t) => {
  await runRevokeScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 自动模式按专用信号切换协议一次，独立计量并重放原单', async () => {
  await runAutoScenario(runtime)
})
test('自动模式保留同轮原生工具结果及后续历史', () => autoHistory(runtime))
test('自动模式首笔返回前撤权不再出站', () => autoRevoke(runtime))
test('自动模式第二笔失败原键重查不重发', () => autoFailed(runtime))
test('自动模式示例正文与无授权信号不触发切换', () => autoPlain(runtime))
test('自动模式第二笔预算不足不出站', () => autoBudget(runtime))
test('自动模式切换后持续约束工具和节点范围', () => autoRestricted(runtime))
test('自动模式原生错误中含信号不重发', () => autoError(runtime))
test('自动模式原生信号伴随合法调用仍按原生继续，信号不写历史', () => autoNativeCall(runtime))
test('自动模式写入回退和同键重放只生成一个待确认提案', () => autoEdit(runtime))

test('自动模式中台撤销档案后拒绝下一笔及成功重放', () => autoProfile(runtime))
test('IC-010 自动回退成功后连续续轮直接使用结构化协议，重放不增费，撤权即停', () => autoSticky(runtime))
test('IC-010 自动模式切换工具范围或新开对话时重新使用原生工具', () => autoToolsChanged(runtime))

test('IC-010 混合授权音频图片只提案一次，不拆单或重复计量', () => mixedAudioImage(runtime))
test('IC-010 混合授权视频、编辑、音频和其他媒体工具保留字段规则', () => mixedVideo(runtime))

test('SH-AI-MODE 已发布档案原生回退至提示词 JSON，重启后三轮四笔独立计量', async () => {
  const profileKey = await runtime.publishPromptFallback()
  const start = runtime.vendor.calls.length
  await autoSticky({ ...runtime, profileKey })
  const bodies = runtime.vendor.calls.slice(start).map((call) => call.body!)
  assert.equal(bodies.length, 4)
  assert.ok(Array.isArray(bodies[0]!.tools))
  for (const body of bodies.slice(1)) {
    assert.equal(body.tools, undefined)
    assert.equal(body.response_format, undefined)
    assert.match(JSON.stringify(body.messages), /仅输出完整 JSON 对象/u)
  }
})
