import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { popostContext } from './support/popost-http-flow.mts'
import { runPopostAccessScenario } from './support/popost-http-access.mts'
import { runPopostFailuresScenario } from './support/popost-http-failures.mts'
import { runPopostMixScenario } from './support/popost-http-mix.mts'
import { runPopostPreviewScenario } from './support/popost-http-preview.mts'
import { runPopostRerenderScenario } from './support/popost-http-rerender.mts'

const approval = JSON.stringify({
  'internal-popost': {
    approved: true,
    basis: '内部单组织许可验证批准（合成场景自测）',
    evidenceRef: 'ENG-RIGHTS#popost',
    approvedVersion: '4.6.28-compatible',
    singleOrganization: true,
    internalOnly: true,
  },
})

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'popost',
    label: '场景创作 API',
    models: true,
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
      OPTISENSUS_POPOST_APPROVAL: approval,
    },
  })
  ctx = popostContext(env)
})

after(async () => {
  await env?.stop()
})

test(
  '同一工程一镜上传配音一镜自动旁白：保留上传音轨仅合成缺配音镜头并解包核对',
  { timeout: 180000 },
  async () => {
    await runPopostMixScenario(env, ctx, 'mix')
  },
)

test('内部许可范围同一场景预览与整片重渲染：核对中文、镜头、时长与版本', { timeout: 180000 }, async () => {
  await runPopostPreviewScenario(env, ctx, 'preview')
})

test(
  '缺字体、损坏素材、过短视频、音色不可用与平台异常：不发布错误成片并可重试',
  { timeout: 240000 },
  async () => {
    await runPopostFailuresScenario(env, ctx, 'fail')
  },
)

test('换旁白重渲染：新版本生效，旧成片摘要与下载保持不可变', { timeout: 180000 }, async () => {
  await runPopostRerenderScenario(env, ctx, 'rerender')
})

test('访问隔离、角色权限、跨工作台、输入校验与图文模式', { timeout: 180000 }, async () => {
  await runPopostAccessScenario(env, ctx, 'access')
})
