import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import {
  defaultDraft,
  defaultSpec,
  draftOfDetail,
  createInputOf,
  patchInputOf,
  manifestFacts,
  renderStatusLabel,
  voiceSourceLabel,
  engineSummary,
  shortDigest,
  formatBytes,
  requestKeyOf,
} from '../lib/popost-model.ts'
import {
  parseCreateEnvelope,
  parseDetailEnvelope,
  parseEnginesEnvelope,
  parseGrantEnvelope,
  parseProjectsEnvelope,
  parseRenderEnvelope,
  parseRetryEnvelope,
  parseSpec,
} from '../lib/popost-parsers.ts'
import { upstreamTimeoutMs } from '../lib/identity-proxy.ts'
import {
  createPopostRender,
  parseErrorText,
  PopostApiError,
  retryPopostRender,
} from '../lib/popost-client.ts'

const spec = {
  format: 'video',
  width: 180,
  height: 320,
  fps: 30,
  style: 'dissolve',
  fontFamily: 'Noto Sans CJK SC',
  script: '合成竖屏场景短片',
  voice: {
    enabled: true,
    voice: 'authorized-voice-a',
    profileKey: 'synthesis-default',
    parameters: { style: 'calm' },
  },
  scenes: [
    {
      heading: '开场',
      body: '第一镜上传配音',
      narration: null,
      seconds: 1,
      visualVersionId: 'av_visual',
      audioVersionId: 'av_audio',
    },
    {
      heading: '收束',
      body: '第二镜自动旁白',
      narration: null,
      seconds: 1,
      visualVersionId: null,
      audioVersionId: null,
    },
  ],
}

const project = {
  popostId: 'pp_1',
  name: '混合旁白工程',
  latestVersion: 1,
  createdAt: '2026-12-24T00:00:00.000Z',
  updatedAt: '2026-12-24T00:00:00.000Z',
}

const manifest = {
  format: 'optisensus.popost-export@1',
  kind: 'render',
  engine: 'self',
  name: '混合旁白工程',
  frames: 76,
  durationSeconds: 2.533,
  width: 180,
  height: 320,
  fps: 30,
  template: { id: 'popost-scenes', version: 1 },
  checks: {
    license: true,
    fonts: true,
    scenes: true,
    frames: true,
    duration: true,
    audio: true,
    versions: true,
    sandbox: true,
  },
  scenes: [
    {
      id: 'p1',
      index: 1,
      heading: '开场',
      body: '第一镜上传配音',
      narration: null,
      seconds: 1,
      frames: 30,
      voiceSource: 'uploaded',
      audio: { source: 'uploaded', sourceVersionId: 'av_audio' },
      visual: { kind: 'image' },
      font: {
        requested: 'Noto Sans CJK SC',
        rendered: ['Noto Sans CJK SC'],
        matched: true,
        fallback: false,
        approved: true,
        license: 'OFL-1.1',
      },
    },
    {
      id: 'p2',
      index: 2,
      heading: '收束',
      body: '第二镜自动旁白',
      narration: null,
      seconds: 1.533,
      frames: 46,
      voiceSource: 'synthesized',
      audio: { source: 'synthesized', text: '收束。第二镜自动旁白' },
      visual: null,
      font: {
        requested: 'Noto Sans CJK SC',
        rendered: ['Noto Sans CJK SC'],
        matched: true,
        fallback: false,
        approved: true,
        license: 'OFL-1.1',
      },
    },
  ],
  fonts: [
    {
      requested: 'Noto Sans CJK SC',
      rendered: ['Noto Sans CJK SC'],
      matched: true,
      fallback: false,
      approved: true,
      license: 'OFL-1.1',
    },
    {
      requested: 'Noto Sans CJK SC',
      rendered: ['Noto Sans CJK SC'],
      matched: true,
      fallback: false,
      approved: true,
      license: 'OFL-1.1',
    },
  ],
  versions: {
    sandbox: 'optisensus-render-sandbox@1',
    ffmpeg: 'ffmpeg version 7',
    chromium: 'Chrome/130',
    node: 'v26.14.0',
  },
  tool: { licenseNotice: '自研洁净室场景渲染与打包引擎，可用于对外多租户。', internalUseOnly: false },
  license: { approved: true, licenseNotice: '自研洁净室场景渲染与打包引擎，可用于对外多租户。' },
  output: {
    kind: 'video',
    sha256: 'a'.repeat(64),
    bytes: 12345,
    movie: {
      fileName: 'movie.mp4',
      sha256: 'a'.repeat(64),
      bytes: 12345,
      width: 180,
      height: 320,
      fps: 30,
      frames: 76,
      durationSeconds: 2.533,
      audio: { codec: 'aac', sampleRate: 48000, channels: 2 },
    },
  },
}

const render = {
  renderId: 'ppr_1',
  popostId: 'pp_1',
  version: 1,
  requestKey: 'render-1',
  kind: 'render',
  engine: 'self',
  status: 'succeeded',
  attempt: 1,
  snapshotDigest: 'b'.repeat(64),
  planDigest: 'c'.repeat(64),
  outputVersionId: 'av_out',
  outputSha256: 'a'.repeat(64),
  outputBytes: 12345,
  fileName: 'popost-ppr_1.zip',
  contentType: 'application/zip',
  manifest,
  errorCode: null,
  errorMessage: null,
  createdAt: '2026-12-24T00:00:00.000Z',
  updatedAt: '2026-12-24T00:00:00.000Z',
  playback: {
    url: 'http://127.0.0.1/play',
    method: 'GET',
    expiresAt: '2026-12-24T00:05:00.000Z',
    purpose: 'preview',
    versionId: 'av_out',
  },
}

test('场景草稿默认值、创建与版本补丁输入', () => {
  const draft = defaultDraft()
  assert.equal(draft.spec.voice.enabled, true)
  assert.equal(draft.spec.voice.voice, 'authorized-voice-a')
  assert.equal(draft.spec.voice.profileKey, 'synthesis-default')
  assert.equal(draft.spec.scenes.length, 2)
  assert.deepEqual(draft.spec.scenes[0]?.heading, '开场')
  const create = createInputOf({ ...draft, name: '  合成工程  ' }, 'create-1')
  assert.equal(create.name, '合成工程')
  assert.equal(create.spec.voice.voice, 'authorized-voice-a')
  const patch = patchInputOf({ project: { latestVersion: 2 } }, draft)
  assert.equal(patch.expectedVersion, 2)
  assert.equal(patch.name, draft.name)
  const key = requestKeyOf('render')
  assert.match(key, /^[A-Za-z0-9._:-]{1,128}$/u)
  assert.ok(key.startsWith('render-'))
})

test('解析工程详情、创建与渲染响应并保留播放授权', () => {
  const detail = {
    project,
    version: {
      version: 1,
      name: project.name,
      snapshotDigest: 'b'.repeat(64),
      createdAt: project.createdAt,
      spec,
    },
    versions: [
      { version: 1, name: project.name, snapshotDigest: 'b'.repeat(64), createdAt: project.createdAt },
    ],
    renders: [render],
  }
  const parsedDetail = parseDetailEnvelope({ status: 'ok', ...detail })
  assert.ok(parsedDetail)
  assert.equal(parsedDetail.project.popostId, 'pp_1')
  assert.equal(parsedDetail.version.spec.scenes[0]?.visualVersionId, 'av_visual')
  assert.equal(parsedDetail.renders[0]?.playback?.url, 'http://127.0.0.1/play')
  const created = parseCreateEnvelope({ status: 'ok', reused: true, ...detail })
  assert.equal(created?.reused, true)
  const parsedRender = parseRenderEnvelope({ status: 'ok', reused: false, render })
  assert.equal(parsedRender?.render.outputSha256, 'a'.repeat(64))
  const retried = parseRetryEnvelope({ status: 'ok', render: { ...render, attempt: 2 } })
  assert.equal(retried?.attempt, 2)
  assert.equal(parseSpec(spec)?.fps, 30)
  assert.equal(parseDetailEnvelope({ project: { ...project, latestVersion: 0 } }), undefined)
})

test('解析引擎许可、工程列表、下载授权与错误', () => {
  const engines = parseEnginesEnvelope({
    status: 'ok',
    engines: [
      {
        engine: 'self',
        label: '自研场景引擎',
        license: {
          approved: true,
          state: 'approved',
          internalOnly: false,
          basis: '自研',
          evidenceRef: 'IC-014',
          licenseNotice: '自研说明',
        },
        runtime: { available: true },
      },
      {
        engine: 'internal-popost',
        label: '内部适配',
        license: {
          approved: false,
          state: 'blocked',
          internalOnly: true,
          basis: '需批准',
          evidenceRef: 'ENG-RIGHTS#popost',
          licenseNotice: '内部说明',
        },
        runtime: { available: false },
      },
    ],
  })
  assert.equal(engines?.length, 2)
  assert.equal(engines?.[1]?.license.approved, false)
  assert.match(engineSummary(engines![0]!), /可用于对外多租户/u)
  assert.match(engineSummary(engines![1]!), /未获许可/u)
  assert.equal(parseProjectsEnvelope({ status: 'ok', projects: [project] })?.[0]?.latestVersion, 1)
  const grant = parseGrantEnvelope({
    status: 'ok',
    grant: {
      url: 'http://127.0.0.1/zip',
      method: 'GET',
      expiresAt: '2026-12-24T00:05:00.000Z',
      purpose: 'transfer',
      versionId: 'av_out',
      fileName: 'popost-ppr_1.zip',
      sha256: 'a'.repeat(64),
      bytes: 12345,
      contentType: 'application/zip',
    },
  })
  assert.equal(grant?.purpose, 'transfer')
  assert.equal(parseGrantEnvelope({ status: 'ok', grant: {} }), undefined)
  const error = parseErrorText(new PopostApiError('POPOST_VOICE_UNAVAILABLE', '音色不可用', 403))
  assert.deepEqual(error, { code: 'POPOST_VOICE_UNAVAILABLE', message: '音色不可用' })
})

test('清单事实提取镜头、字体、音轨与摘要', () => {
  const facts = manifestFacts(manifest)
  assert.equal(facts.format, 'optisensus.popost-export@1')
  assert.equal(facts.kind, 'render')
  assert.equal(facts.frames, 76)
  assert.equal(facts.durationSeconds, 2.533)
  assert.equal(facts.checksOk, true)
  assert.equal(facts.scenes.length, 2)
  assert.equal(facts.scenes[0]?.voiceSource, 'uploaded')
  assert.equal(facts.scenes[1]?.audioText, '收束。第二镜自动旁白')
  assert.equal(facts.scenes[0]?.font, 'Noto Sans CJK SC')
  assert.equal(facts.fonts[0], 'Noto Sans CJK SC · OFL-1.1')
  assert.equal(facts.movieFrames, 76)
  assert.equal(facts.audioCodec, 'aac 48000Hz 2ch')
  assert.equal(facts.outputSha256, 'a'.repeat(64))
  assert.equal(facts.internalUseOnly, false)
  assert.equal(facts.versions.sandbox, 'optisensus-render-sandbox@1')
  assert.equal(renderStatusLabel('succeeded'), '渲染成功')
  assert.equal(renderStatusLabel('failed'), '渲染失败')
  assert.equal(voiceSourceLabel('uploaded'), '上传配音（保留原音轨）')
  assert.equal(voiceSourceLabel('synthesized'), '授权旁白合成')
  assert.equal(voiceSourceLabel('none'), '无旁白')
  assert.equal(shortDigest('a'.repeat(64), 12), `${'a'.repeat(12)}…`)
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(parseSpec({ ...spec, fps: 24 }), undefined)
  const cloned = draftOfDetail({ project: { name: '工程' }, version: { spec: defaultSpec() } })
  cloned.spec.scenes[0]!.heading = '已改'
  assert.equal(defaultSpec().scenes[0]?.heading, '开场')
})

test('IC-014 仅同步执行渲染的写请求使用沙箱预算，查询和下载授权仍走普通请求', () => {
  const base = '/api/workbench/workspaces/ws/workbenches/ic/projects/project/popost/projects/pp_1'
  for (const path of ['previews', 'renders', 'renders/r1/retry']) {
    assert.equal(upstreamTimeoutMs('workbench', base + '/' + path, 'POST'), 120_000)
    assert.equal(upstreamTimeoutMs('workbench', base + '/' + path, 'GET'), 5_000)
    assert.equal(upstreamTimeoutMs('auth', base + '/' + path, 'POST'), 5_000)
  }
  assert.equal(upstreamTimeoutMs('workbench', base + '/renders/r1/download-grants', 'POST'), 5_000)
  assert.equal(upstreamTimeoutMs('workbench', base.replace('/ic/', '/cy/') + '/renders', 'POST'), 5_000)
})

test('IC-014 回执丢失只读核对同工程、同请求、同类型与版本的成功记录，不重复提交', async (t) => {
  const version = {
    version: 1,
    name: project.name,
    snapshotDigest: render.snapshotDigest,
    createdAt: project.createdAt,
  }
  let record = render
  const requests: string[] = []
  const server = createServer((req, res) => {
    req.resume()
    requests.push(req.method + ' ' + req.url)
    if (req.method === 'POST') {
      res.writeHead(503).end(JSON.stringify({ code: 'WORKBENCH_UPSTREAM_UNAVAILABLE' }))
      return
    }
    res.end(
      JSON.stringify({ project, version: { ...version, spec }, versions: [version], renders: [record] }),
    )
  })
  server.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const submit = () =>
    createPopostRender('http://127.0.0.1:' + address.port, 'pp_1', 'render', {
      requestKey: 'render-1',
      version: 1,
      engine: 'self',
    })
  const result = await submit()
  assert.equal(result.render.renderId, 'ppr_1')
  assert.equal(result.reused, true)
  for (const mismatch of [
    { requestKey: 'other' },
    { popostId: 'pp_other' },
    { kind: 'preview' },
    { engine: 'internal-popost' },
    { version: 2 },
    { snapshotDigest: 'f'.repeat(64) },
    { outputVersionId: '' },
    { status: 'pending' },
    { status: 'failed' },
  ]) {
    record = { ...render, ...mismatch }
    await assert.rejects(submit(), { code: 'WORKBENCH_UPSTREAM_UNAVAILABLE' })
  }
  assert.deepEqual(
    requests,
    Array.from({ length: 10 }, () => ['POST /projects/pp_1/renders', 'GET /projects/pp_1']).flat(),
  )
  requests.length = 0
  const retry = () => retryPopostRender('http://127.0.0.1:' + address.port, 'pp_1', result.render)
  record = render
  await assert.rejects(retry(), { code: 'WORKBENCH_UPSTREAM_UNAVAILABLE' })
  record = { ...render, attempt: 2 }
  assert.equal((await retry()).attempt, 2)
  assert.deepEqual(
    requests,
    Array.from({ length: 2 }, () => ['POST /projects/pp_1/renders/ppr_1/retry', 'GET /projects/pp_1']).flat(),
  )
})
