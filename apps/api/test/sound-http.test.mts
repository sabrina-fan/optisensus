import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { runSoundModesScenario } from './support/sound-http-modes.mts'
import { runSoundRightsScenario } from './support/sound-http-rights.mts'
import { runSoundBoundariesScenario } from './support/sound-http-boundaries.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'sound',
    label: '动作音效与配乐 API',
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
})

after(async () => {
  await env?.stop()
})

test('自动、轻柔、关闭模式导出与动作位置、配乐时长、完整口播核对', async () => {
  await runSoundModesScenario(env)
})

test('外部音效来源与授权登记、未授权素材拒绝入片且无平台输出', async () => {
  await runSoundRightsScenario(env)
})

test('音效接口权限、跨工程隔离、过期修订、并发与只读边界', async () => {
  await runSoundBoundariesScenario(env)
})
