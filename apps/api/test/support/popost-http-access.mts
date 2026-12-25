import assert from 'node:assert/strict'
import { loadImage } from '@napi-rs/canvas'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { INTERNAL_LICENSE_NOTICE, SELF_LICENSE_NOTICE } from '../../src/popost/license.ts'
import {
  addPopostMember,
  bodyOf,
  createPopostProject,
  createPopostTarget,
  errorOf,
  fetchPlaybackBytes,
  manifestOf,
  popostPath,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  speechRequestsOf,
  type PopostCreateResult,
  type PopostDetail,
  type PopostProjectView,
  type PopostRenderView,
  type PopostTarget,
} from './popost-http-flow.mts'
import { fileBytes, readZipEntries, sha256Hex } from './popost-fixtures.mts'

type EnginesResult = {
  status: string
  engines: { engine: string; license: Record<string, unknown>; runtime: { available: boolean } }[]
}
type ListResult = { status: string; projects: PopostProjectView[] }
type RenderResult = { status: string; reused: boolean; render: PopostRenderView }

function minimalSpec() {
  return sampleSpec({
    voiceEnabled: false,
    scenes: [
      {
        heading: '最小镜头',
        body: '无素材工程',
        narration: null,
        seconds: 1,
        visualVersionId: null,
        audioVersionId: null,
      },
    ],
  })
}

async function assertEngines(ctx: PermissionContext, target: PopostTarget): Promise<void> {
  const response = await popostRequest(ctx, target, 'GET', '/engines')
  const body = bodyOf<EnginesResult>(response, 200)
  assert.equal(body.status, 'ok')
  assert.equal(body.engines.length, 2)
  const self = body.engines.find((item) => item.engine === 'self')
  const internal = body.engines.find((item) => item.engine === 'internal-popost')
  assert.ok(self && internal)
  assert.equal(self.license.approved, true)
  assert.equal(self.license.internalOnly, false)
  assert.equal(self.license.licenseNotice, SELF_LICENSE_NOTICE)
  assert.equal(self.runtime.available, true)
  assert.equal(internal.license.approved, true)
  assert.equal(internal.license.internalOnly, true)
  assert.equal(internal.license.licenseNotice, INTERNAL_LICENSE_NOTICE)
  assert.equal(internal.runtime.available, true)
}

async function assertMemberAndProjectIsolation(
  ctx: PermissionContext,
  target: PopostTarget,
  ownerPopostId: string,
): Promise<void> {
  const memberCookie = await addPopostMember(ctx, target, 'member', 'member')
  const memberList = bodyOf<ListResult>(
    await popostRequest(ctx, target, 'GET', '/projects', undefined, memberCookie),
    200,
  )
  assert.deepEqual(memberList.projects, [])
  const memberCreated = bodyOf<PopostCreateResult>(
    await popostRequest(
      ctx,
      target,
      'POST',
      '/projects',
      { requestKey: 'member-project', name: '成员自己的场景工程', spec: minimalSpec() },
      memberCookie,
    ),
    201,
  )
  const memberPopostId = memberCreated.project.popostId
  errorOf(
    await popostRequest(ctx, target, 'GET', `/projects/${memberPopostId}`),
    404,
    'POPOST_PROJECT_NOT_FOUND',
  )
  errorOf(
    await popostRequest(ctx, target, 'GET', `/projects/${ownerPopostId}`, undefined, memberCookie),
    404,
    'POPOST_PROJECT_NOT_FOUND',
  )
  const ownerList = bodyOf<ListResult>(await popostRequest(ctx, target, 'GET', '/projects'), 200)
  assert.deepEqual(
    ownerList.projects.map((item) => item.popostId),
    [ownerPopostId],
  )
  const otherProject = await createNamedProject(ctx, target.group, '同一用户另一工程')
  const crossProject = { group: target.group, project: otherProject }
  errorOf(
    await popostRequest(ctx, crossProject, 'GET', `/projects/${ownerPopostId}`),
    404,
    'POPOST_PROJECT_NOT_FOUND',
  )
  const crossList = bodyOf<ListResult>(await popostRequest(ctx, crossProject, 'GET', '/projects'), 200)
  assert.deepEqual(crossList.projects, [])
}

async function assertViewerPolicy(
  ctx: PermissionContext,
  target: PopostTarget,
  ownerPopostId: string,
): Promise<void> {
  const viewerCookie = await addPopostMember(ctx, target, 'viewer', 'viewer')
  assert.equal((await popostRequest(ctx, target, 'GET', '/engines', undefined, viewerCookie)).status, 200)
  const list = bodyOf<ListResult>(
    await popostRequest(ctx, target, 'GET', '/projects', undefined, viewerCookie),
    200,
  )
  assert.deepEqual(list.projects, [])
  errorOf(
    await popostRequest(ctx, target, 'GET', `/projects/${ownerPopostId}`, undefined, viewerCookie),
    404,
    'POPOST_PROJECT_NOT_FOUND',
  )
  errorOf(
    await popostRequest(
      ctx,
      target,
      'POST',
      '/projects',
      { requestKey: 'viewer-project', name: '只读创建', spec: minimalSpec() },
      viewerCookie,
    ),
    403,
    'ROLE_FORBIDDEN',
  )
  errorOf(
    await popostRequest(
      ctx,
      target,
      'POST',
      `/projects/${ownerPopostId}/renders`,
      { requestKey: 'viewer-render' },
      viewerCookie,
    ),
    403,
    'ROLE_FORBIDDEN',
  )
  errorOf(
    await popostRequest(
      ctx,
      target,
      'POST',
      `/projects/${ownerPopostId}/renders/any-render/retry`,
      {},
      viewerCookie,
    ),
    403,
    'ROLE_FORBIDDEN',
  )
}

async function assertAnonymousAndCrossWorkbench(ctx: PermissionContext, target: PopostTarget): Promise<void> {
  const anonymous = await ctx.client.request(popostPath(target.group, target.project.id, '/engines'), {
    method: 'GET',
  })
  assert.equal(anonymous.status, 401)
  const cyGroup = await createSyntheticGroup(ctx, 'pp-cy-cross', 'cy')
  const cyProject = await createNamedProject(ctx, cyGroup, '跨工作台场景')
  const cyTarget = { group: cyGroup, project: cyProject }
  errorOf(
    await popostRequest(ctx, cyTarget, 'GET', '/engines', undefined, cyGroup.account.cookie, 'cy'),
    403,
    'POPOST_WORKBENCH_FORBIDDEN',
  )
}

async function assertValidation(
  ctx: PermissionContext,
  target: PopostTarget,
  ownerPopostId: string,
): Promise<void> {
  const invalidCreates: unknown[] = [
    { name: '缺 spec', requestKey: 'no-spec' },
    { requestKey: 'bad key', name: '非法键', spec: minimalSpec() },
    { requestKey: 'extra-field', name: '越界字段', spec: minimalSpec(), ownerNamespace: 'ns' },
    { requestKey: 'bad-voice', name: '缺旁白设置', spec: { scenes: minimalSpec().scenes } },
    {
      requestKey: 'bad-seconds',
      name: '过短时长',
      spec: {
        ...minimalSpec(),
        scenes: [{ ...minimalSpec().scenes[0]!, seconds: 0.2 }],
      },
    },
    {
      requestKey: 'too-many',
      name: '镜头过多',
      spec: {
        ...minimalSpec(),
        scenes: Array.from({ length: 13 }, (_, index) => ({
          ...minimalSpec().scenes[0]!,
          heading: `镜头 ${index + 1}`,
        })),
      },
    },
  ]
  for (const body of invalidCreates) {
    errorOf(await popostRequest(ctx, target, 'POST', '/projects', body), 400, 'POPOST_INVALID_INPUT')
  }
  errorOf(
    await popostRequest(ctx, target, 'PATCH', `/projects/${ownerPopostId}`, { expectedVersion: 1 }),
    400,
    'POPOST_INVALID_INPUT',
  )
  errorOf(
    await popostRequest(ctx, target, 'GET', '/projects/missing-popost'),
    404,
    'POPOST_PROJECT_NOT_FOUND',
  )
}

function assertGraphicManifest(render: PopostRenderView): void {
  const manifest = manifestOf(render)
  assert.equal(manifest.format, 'optisensus.popost-export@1')
  assert.equal(manifest.kind, 'render')
  assert.equal(manifest.width, 1080)
  assert.equal(manifest.height, 1350)
  assert.equal(manifest.durationSeconds, 0)
  assert.equal(manifest.frames, 0)
  assert.equal(manifest.scenes.length, 2)
  const [first, second] = manifest.scenes
  assert.ok(first && second)
  assert.equal(first.heading, '开场')
  assert.equal(first.body, '第一镜上传配音')
  assert.equal(first.voiceSource, 'none')
  assert.equal(first.audio, null)
  assert.equal(first.frames, 0)
  assert.equal(first.visual?.kind, 'image')
  assert.equal(first.visual?.file, 'assets/visual-0.jpg')
  assert.equal(second.heading, '收束')
  assert.equal(second.voiceSource, 'none')
  assert.equal(second.audio, null)
  assert.equal(second.visual, null)
  assert.ok(manifest.scenes.every((scene) => scene.font.approved && scene.font.license === 'OFL-1.1'))
  assert.equal(manifest.versions.sandbox, 'optisensus-render-sandbox@1')
  assert.equal(manifest.tool.internalUseOnly, false)
  assert.ok(Object.values(manifest.checks ?? {}).every((value) => value === true))
  const output = manifest.output as {
    kind: string
    movie?: unknown
    pages: { id: string; fileName: string; sha256: string; bytes: number; width: number; height: number }[]
  }
  assert.equal(output.kind, 'graphic')
  assert.equal(output.movie, undefined)
  assert.deepEqual(
    output.pages.map((page) => page.id),
    ['p1', 'p2'],
  )
  for (const page of output.pages) {
    assert.equal(page.width, 1080)
    assert.equal(page.height, 1350)
  }
}

async function assertGraphicZip(render: PopostRenderView, entries: Map<string, Buffer>): Promise<void> {
  const manifest = manifestOf(render)
  const output = manifest.output as {
    pages: { id: string; fileName: string; sha256: string; bytes: number }[]
  }
  assert.ok(entries.has('manifest.json'))
  assert.ok(!entries.has('movie.mp4'))
  assert.ok(!entries.has('project/video.json'))
  assert.ok(!entries.has('project/assets/voice-0.wav'))
  const firstPng = fileBytes(entries, 'p1.png')
  const secondPng = fileBytes(entries, 'p2.png')
  assert.notEqual(sha256Hex(firstPng), sha256Hex(secondPng))
  for (const page of output.pages) {
    const bytes = fileBytes(entries, page.fileName)
    assert.equal(page.sha256, sha256Hex(bytes))
    assert.equal(page.bytes, bytes.length)
    const image = await loadImage(bytes)
    assert.equal(image.width, 1080)
    assert.equal(image.height, 1350)
  }
  const social = JSON.parse(fileBytes(entries, 'project/social-studio-project.json').toString('utf8')) as {
    version: number
    brief: string
    width: number
    height: number
    pages: { id: string; name: string; htmlPath: string; width: number; height: number }[]
  }
  assert.equal(social.version, 1)
  assert.equal(social.brief, '合成图文场景说明')
  assert.equal(social.width, 1080)
  assert.equal(social.height, 1350)
  assert.deepEqual(social.pages, [
    { id: 'p1', name: '开场', htmlPath: 'pages/p1.html', width: 1080, height: 1350 },
    { id: 'p2', name: '收束', htmlPath: 'pages/p2.html', width: 1080, height: 1350 },
  ])
  const canvas = JSON.parse(fileBytes(entries, 'project/canvas.json').toString('utf8')) as {
    files: Record<string, unknown>[]
  }
  assert.deepEqual(canvas.files, [{ visual: 'visual-0.jpg' }, {}])
  const p1Html = fileBytes(entries, 'project/pages/p1.html').toString('utf8')
  assert.ok(p1Html.includes('开场') && p1Html.includes('data-overlay="true"'))
  const p2Html = fileBytes(entries, 'project/pages/p2.html').toString('utf8')
  assert.ok(p2Html.includes('收束') && p2Html.includes('data-overlay="false"'))
}

async function assertGraphicMode(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  media: { visualVersionId: string; uploadedAudioVersionId: string },
): Promise<void> {
  const graphicSpec = sampleSpec({
    format: 'graphic',
    voiceEnabled: false,
    visualVersionId: media.visualVersionId,
    uploadedAudioVersionId: media.uploadedAudioVersionId,
  })
  const created = await createPopostProject(ctx, target, {
    requestKey: 'graphic-project',
    name: '合成图文工程',
    spec: graphicSpec,
  })
  assert.equal(created.version.spec.format, 'graphic')
  assert.equal(created.version.spec.width, 1080)
  assert.equal(created.version.spec.height, 1350)
  const popostId = created.project.popostId
  const speechBefore = speechRequestsOf(env.modelsSimulator!).length
  const renderResponse = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
    requestKey: 'graphic-render',
  })
  assert.equal(renderResponse.status, 201, renderResponse.text)
  const render = (renderResponse.body as RenderResult).render
  assert.equal(render.status, 'succeeded')
  assert.equal(render.contentType, 'application/zip')
  assertGraphicManifest(render)
  assert.equal(speechRequestsOf(env.modelsSimulator!).length, speechBefore)
  const zip = await fetchPlaybackBytes(render, 'application/zip')
  const entries = readZipEntries(zip)
  await assertGraphicZip(render, entries)
  const previewResponse = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/previews`, {
    requestKey: 'graphic-preview',
  })
  assert.equal(previewResponse.status, 201, previewResponse.text)
  const preview = (previewResponse.body as RenderResult).render
  assert.equal(preview.status, 'succeeded')
  assert.equal(preview.contentType, 'image/jpeg')
  const previewManifest = manifestOf(preview)
  assert.equal(previewManifest.kind, 'preview')
  assert.deepEqual(previewManifest.scenes, manifestOf(render).scenes)
  assert.deepEqual(previewManifest.versions, manifestOf(render).versions)
  const jpeg = await fetchPlaybackBytes(preview, 'image/jpeg')
  const image = await loadImage(jpeg)
  assert.ok(image.width > 200 && image.height > 200)
}

export async function runPopostAccessScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
): Promise<void> {
  const target = await createPopostTarget(ctx, label)
  await assertEngines(ctx, target)
  const created = await createPopostProject(ctx, target, {
    requestKey: 'owner-project',
    name: '归属隔离工程',
    spec: minimalSpec(),
  })
  const popostId = created.project.popostId
  assert.ok(!JSON.stringify(created).includes(target.group.namespace))
  assert.ok(!JSON.stringify(created).includes('ownerNamespace'))
  const detail = bodyOf<PopostDetail>(await popostRequest(ctx, target, 'GET', `/projects/${popostId}`), 200)
  assert.equal(detail.project.name, '归属隔离工程')
  assert.equal(detail.version.version, 1)
  assert.equal(detail.versions.length, 1)
  assert.deepEqual(detail.renders, [])
  await assertMemberAndProjectIsolation(ctx, target, popostId)
  await assertViewerPolicy(ctx, target, popostId)
  await assertAnonymousAndCrossWorkbench(ctx, target)
  await assertValidation(ctx, target, popostId)
  const graphicTarget = await createPopostTarget(ctx, `${label}-graphic`)
  const media = seedMixMedia(env, env.modelsSimulator!, graphicTarget, `${label}-graphic`)
  await assertGraphicMode(env, ctx, graphicTarget, media)
  void errorOf
}
