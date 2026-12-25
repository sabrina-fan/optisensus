import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { INTERNAL_LICENSE_NOTICE, SELF_LICENSE_NOTICE } from '../src/popost/license.ts'
import {
  bodyOf,
  createPopostProject,
  createPopostTarget,
  errorOf,
  popostContext,
  popostRequest,
  sampleSpec,
  speechRequestsOf,
  type PopostRenderView,
} from './support/popost-http-flow.mts'

type EngineView = {
  engine: string
  license: {
    approved: boolean
    state: string
    internalOnly: boolean
    basis: string
    evidenceRef: string
    licenseNotice: string
  }
  runtime: { available: boolean }
}

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'popostlicense',
    label: '场景创作许可 API',
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  ctx = popostContext(env)
})

after(async () => {
  await env?.stop()
})

function minimalSpec() {
  return sampleSpec({
    voiceEnabled: false,
    scenes: [
      {
        heading: '许可最小镜头',
        body: '内部引擎未放行',
        narration: null,
        seconds: 1,
        visualVersionId: null,
        audioVersionId: null,
      },
    ],
  })
}

async function runLicenseScenario(): Promise<void> {
  const target = await createPopostTarget(ctx, 'license')
  const engines = bodyOf<{ status: string; engines: EngineView[] }>(
    await popostRequest(ctx, target, 'GET', '/engines'),
    200,
  )
  assert.equal(engines.status, 'ok')
  const self = engines.engines.find((item) => item.engine === 'self')
  const internal = engines.engines.find((item) => item.engine === 'internal-popost')
  assert.ok(self && internal)
  assert.equal(self.license.approved, true)
  assert.equal(self.license.state, 'approved')
  assert.equal(self.license.internalOnly, false)
  assert.equal(self.license.licenseNotice, SELF_LICENSE_NOTICE)
  assert.equal(self.runtime.available, true)
  assert.equal(internal.license.approved, false)
  assert.equal(internal.license.state, 'blocked')
  assert.equal(internal.license.internalOnly, true)
  assert.equal(internal.license.licenseNotice, INTERNAL_LICENSE_NOTICE)
  assert.equal(internal.license.evidenceRef, 'ENG-RIGHTS#popost')
  assert.ok(internal.license.basis.length > 0)
  assert.equal(internal.runtime.available, false)
  await assertBlockedThenSelfWorks(target)
}

function writeGrantCount(): number {
  return env.platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/write-grants',
  ).length
}

async function assertBlockedThenSelfWorks(
  target: Awaited<ReturnType<typeof createPopostTarget>>,
): Promise<void> {
  const created = await createPopostProject(ctx, target, {
    requestKey: 'license-project',
    name: '许可门控工程',
    spec: minimalSpec(),
  })
  const popostId = created.project.popostId
  const writesBefore = writeGrantCount()
  const preview = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/previews`, {
    requestKey: 'blocked-preview',
    engine: 'internal-popost',
  })
  errorOf(preview, 403, 'POPOST_LICENSE_BLOCKED')
  assert.match(String((preview.body as { message: string }).message), /内部|未获许可放行/u)
  await assertBlockedRender(target, popostId, writesBefore)
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
      requestKey: 'bad-engine',
      engine: 'remotion',
    }),
    400,
    'POPOST_INVALID_INPUT',
  )
  const selfRender = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
    requestKey: 'self-render',
  })
  assert.equal(selfRender.status, 201, selfRender.text)
  const render = (selfRender.body as { render: PopostRenderView }).render
  assert.equal(render.status, 'succeeded')
  assert.equal(render.engine, 'self')
  assert.equal(render.contentType, 'application/zip')
  assert.ok(render.outputVersionId)
}

async function assertBlockedRender(
  target: Awaited<ReturnType<typeof createPopostTarget>>,
  popostId: string,
  writesBefore: number,
): Promise<void> {
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
      requestKey: 'blocked-render',
      engine: 'internal-popost',
    }),
    403,
    'POPOST_LICENSE_BLOCKED',
  )
  const listed = bodyOf<{ renders: unknown[] }>(
    await popostRequest(ctx, target, 'GET', `/projects/${popostId}/renders`),
    200,
  )
  assert.deepEqual(listed.renders, [])
  assert.equal(writeGrantCount(), writesBefore)
  assert.equal(speechRequestsOf(env.modelsSimulator!).length, 0)
}

test(
  '未获内部许可时独立门控阻断 internal-popost，自研引擎仍可用且不发布错误成片',
  { timeout: 120000 },
  runLicenseScenario,
)
