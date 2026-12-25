import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { runScriptVideoCopiesScenario } from './support/script-video-http-copies.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { scriptVideoContext, scriptVideoContextOf } from './support/script-video-http-flow.mts'
import { runScriptVideoModelsScenario } from './support/script-video-http-models.mts'
import { runScriptVideoRendersScenario } from './support/script-video-http-renders.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'scriptvideo',
    label: '脚本视频 API',
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  ctx = scriptVideoContext(env)
})

after(async () => {
  await env?.stop()
})

test('只读示例、预览、个人副本编辑版本、乐观锁与多人隔离', async () => {
  await runScriptVideoCopiesScenario(ctx, 'copies')
})

test('模型配置列表、AI 分镜、自动生成与失败重试、依赖阻断', async () => {
  const harness = await startModelHarness()
  try {
    const modelContext = scriptVideoContextOf({
      base: harness.base,
      space: harness.space,
      output: () => harness.output(),
    })
    await runScriptVideoModelsScenario(harness.simulator, modelContext, 'models')
  } finally {
    await harness.close()
  }
})

test('隔离渲染、播放授权、归档下载与失败重试', async () => {
  await runScriptVideoRendersScenario(env, ctx, 'renders')
})
