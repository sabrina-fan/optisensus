import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { readFileSync } from 'node:fs'
import { fixturePath, chromiumPathForTests } from './support/hypit-fixtures.mts'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createHash } from 'node:crypto'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  syntheticReplacementPngBytes,
} from './support/remake-plan-http-harness.mts'
import { seedLProfile, seedBookTranscription, seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { canvasDocumentOf, CANVAS_SOURCE_NODE as nodeId } from './support/depth-http-fixture-data.mts'
import { assistantPath, canvasBase } from './support/canvas-assistant-http.mts'
import { runBody } from './support/canvas-assistant-suite.mts'

const h = await startRemakePlanHarness()
after(() => h.close())
const sc = await h.scenario('ica')
const sim = h.modelSimulator
const { group, project } = sc
const projectId = project.id
const profileKey = 'ica-chat'
seedLProfile(sim, group.namespace, { profileKey, modelId: 'ica-chat-v1' })
seedBookTranscription(sim, group.namespace)
seedLProfiles(sim, group.namespace)
const bytes = syntheticMultiShotBytes()
const video = await h.uploadMedia(sc, {
  fileName: 'shot.mp4',
  contentType: 'video/mp4',
  category: 'video',
  bytes,
})
const document = canvasDocumentOf()
const file = document.media[0]!
file.sha256 = createHash('sha256').update(bytes).digest('hex')
file.bytes = bytes.length
Object.assign(document.nodes[0]!.metadata, {
  bytes: bytes.length,
  assetReference: { assetId: video.asset.id, versionId: video.version.versionId },
})
const png = syntheticReplacementPngBytes()
const pic = await h.uploadMedia(sc, {
  fileName: 'card.png',
  contentType: 'image/png',
  category: 'image',
  bytes: png,
})
const picNode = structuredClone(document.nodes[0]!)
const storageKey = 'image:card'
Object.assign(picNode, {
  id: 'card',
  type: 'image',
  title: '卡片',
  ports: picNode.ports.map((port) => ({ ...port, mediaType: 'image' })),
  metadata: {
    storageKey,
    status: 'success',
    mimeType: 'image/png',
    bytes: png.length,
    assetReference: { assetId: pic.asset.id, versionId: pic.version.versionId },
  },
})
document.nodes.push(picNode)
document.media.push({
  storageKey,
  path: 'projects/card/files/card.png',
  mimeType: 'image/png',
  bytes: png.length,
  sha256: createHash('sha256').update(png).digest('hex'),
})
const post = (path: string, body: unknown) =>
  h.context().client.request(path, { cookie: group.account.cookie, method: 'POST', body })
const canvas = await post(canvasBase(group), { name: '助手媒体合成', document })
assert.equal(canvas.status, 201, canvas.text)
let { id } = (canvas.body as { canvas: { id: string } }).canvas
const request = (suffix: string, body: unknown) => post(assistantPath(group, id, suffix), body)
const base = canvasBase(group).replace(/canvases$/u, 'models/invocations')
async function propose(name: string, args: unknown, key: string, allowedNodeIds = [nodeId]) {
  const grant = await request('/grants', { allowedTools: [name], allowedNodeIds })
  assert.equal(grant.status, 201, grant.text)
  const grantId = (grant.body as { grant: { id: string } }).grant.id
  const invocation = invocationOf(await post(base, submitBody('stub-' + key, { profileKey })), 202)
  sim.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-media',
    replayed: false,
    invocation: { ...invocation, output: { text: '', toolCalls: [{ name, id: 'media', arguments: args }] } },
  })
  const body = { ...runBody(grantId, profileKey), idempotencyKey: key }
  const response = await request('/run', body)
  return { response, body, grantId }
}

function confirmation(turnKey: string, options: Record<string, unknown> = {}) {
  return request('/media/confirm', { turnKey, projectId, expectedVersion: 1, ...options })
}
test('IC-010 hypit_transcribe_video 仅确认后按项目授权转写，查回逐词时间，重放与历史复用', async () => {
  sim.setSpeechScenario({ submitStatus: 'transcribing', steps: ['succeeded'] })
  const count = () => sim.requests.filter((r) => r.path === '/v1/speech/transcriptions').length
  const start = count()
  const { response, body } = await propose('hypit_transcribe_video', { nodeId, language: 'zh' }, 'trans')
  assert.equal(response.status, 200, response.text)
  assert.match(response.text, /awaiting_confirmation/u)
  assert.equal(count(), start)
  const calls = sim.requests.length
  for (const mode of ['edit', 'read', 'all']) {
    const mixed = await request('/run', { ...body, idempotencyKey: 'mix-' + mode, turnScope: { mode } })
    assert.equal(mixed.status, 400, mixed.text)
  }
  assert.equal(sim.requests.length, calls)
  const confirm = () => confirmation('trans', { profileKey: 'transcription-default' })
  const pending = await confirm()
  assert.equal(pending.status, 202, pending.text)
  const done = await confirm()
  assert.equal(done.status, 200, done.text)
  assert.match(done.text, /"beginMs":\d+/u)
  assert.doesNotMatch(done.text, /readGrant|https?:|storageKey|ownerNamespace/u)
  assert.deepEqual((await confirm()).body, done.body)
  assert.equal(count(), start + 1)
  const { turnKey } = done.body as { turnKey: string }
  const invocation = invocationOf(await post(base, submitBody('stub-resume', { profileKey })), 202)
  sim.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-resume',
    replayed: false,
    invocation: { ...invocation, output: { text: '已读取' } },
  })
  const resume = await request('/run', { ...body, idempotencyKey: 'resume', previousTurnKey: turnKey })
  assert.equal(resume.status, 200, resume.text)
  const next = await request('/run', {
    ...body,
    selectedNodeIds: [nodeId],
    idempotencyKey: 'resume-next',
    previousTurnKey: 'resume',
  })
  assert.equal(next.status, 422, next.text)
  assert.match(JSON.stringify(sim.requests.at(-1)?.body), /beginMs/u)
  assert.equal(count(), start + 1)
})
test('转写失败写入终态，受理后异常回执查单不重付，禁止替换来源', async () => {
  const options = { profileKey: 'transcription-default' }
  sim.setSpeechScenario({ submitStatus: 'failed', error: { code: 'SPEECH_FAILED', retryable: false } })
  const { response, body } = await propose('hypit_transcribe_video', { nodeId }, 'failure')
  assert.equal(response.status, 200, response.text)
  const failed = await confirmation('failure', options)
  assert.match(failed.text, /"status":"failed"/u)
  assert.deepEqual((await confirmation('failure', options)).body, failed.body)
  assert.ok((await confirmation('failure', { ...options, nodeId: 'x' })).status >= 400)
  const { turnKey } = failed.body as { turnKey: string }
  const resume = await request('/run', {
    ...body,
    idempotencyKey: 'failed-history',
    previousTurnKey: turnKey,
  })
  assert.equal(resume.status, 422, resume.text)
  assert.match(JSON.stringify(sim.requests.at(-1)?.body), /SPEECH_FAILED/u)
  sim.setSpeechScenario({ submitStatus: 'succeeded' })
  await propose('hypit_transcribe_video', { nodeId }, 'lost')
  sim.setSpeechExtra({ transcriptionId: null })
  const start = sim.requests.length
  const lost = await confirmation('lost', options)
  sim.setSpeechExtra(undefined)
  assert.equal(lost.status, 502, lost.text)
  const recovered = await confirmation('lost', options)
  assert.equal(recovered.status, 200, recovered.text)
  assert.match(recovered.text, /beginMs/u)
  assert.deepEqual((await confirmation('lost', options)).body, recovered.body)
  const issued = sim.requests.slice(start)
  assert.equal(issued.filter((r) => r.path === '/v1/speech/transcriptions').length, 1)
  assert.ok(issued.some((r) => r.path.includes('lookup')))
})
test('拒绝外部下载和未接入的视觉问答，视频不接受任意 URL', async () => {
  for (const name of ['hypit_download_video', 'analyze_video']) {
    assert.equal((await request('/grants', { allowedTools: [name], allowedNodeIds: [nodeId] })).status, 400)
  }
  const { response } = await propose(
    'hypit_transcribe_video',
    { nodeId, videoUrl: 'https://example.invalid' },
    'url',
  )
  assert.ok(response.status >= 400, response.text)
})
test('项目越界、同键改模型、跨授权历史、撤销和未授权节点均无新副作用', async () => {
  const options = { profileKey: 'transcription-default' }
  const count = () => sim.requests.filter((r) => r.path === '/v1/speech/transcriptions').length
  const start = count()
  const denied = await propose('hypit_transcribe_video', { nodeId }, 'outside', ['card'])
  assert.equal(denied.response.status, 403, denied.response.text)
  const { body, grantId } = await propose('hypit_transcribe_video', { nodeId }, 'isolate')
  const other = await h.scenario('other')
  assert.ok((await confirmation('isolate', { ...options, projectId: other.project.id })).status >= 400)
  assert.equal(count(), start)
  const [one, two] = await Promise.all([confirmation('isolate', options), confirmation('isolate', options)])
  assert.equal(one.status, 200, one.text)
  assert.deepEqual(one.body, two.body)
  assert.equal(count(), start + 1)
  assert.ok((await confirmation('isolate', { profileKey: 'other' })).status >= 400)
  const { turnKey } = one.body as { turnKey: string }
  const foreign = await propose('hypit_media_inspect', { nodeId, action: 'probe' }, 'probe-other')
  const resume = { ...body, previousTurnKey: turnKey, idempotencyKey: 'forbidden-resume' }
  assert.equal((await request('/run', { ...resume, grantId: foreign.grantId })).status, 403)
  assert.equal((await request('/grants/' + grantId + '/revoke', {})).status, 200)
  assert.ok((await confirmation('isolate', options)).status >= 400)
  assert.ok((await request('/run', resume)).status >= 400)
  assert.equal(count(), start + 1)
})
test('SVML 诊断终态可重放，不返回沙箱路径', async () => {
  const files = { 'bad.svml': '<svml/>' }
  const { response } = await propose(
    'hypit_build_svml',
    { files, entryFile: 'bad.svml', checkOnly: true },
    'invalid-xml',
  )
  assert.equal(response.status, 200, response.text)
  const result = await confirmation('invalid-xml', { images: {} })
  assert.match(result.text, /"status":"failed"/u)
  assert.doesNotMatch(result.text, /tmp|workDir|path|file:/iu)
  assert.deepEqual((await confirmation('invalid-xml', { images: {} })).body, result.body)
})
test('hypit_media_inspect 仅在沙箱探测项目视频和切点', async () => {
  for (const action of ['probe', 'boundaries']) {
    const { response } = await propose(
      'hypit_media_inspect',
      { nodeId, action, ...(action === 'boundaries' ? { rate: 12, threshold: 0.1 } : {}) },
      action,
    )
    assert.equal(response.status, 200, response.text)
    const result = await confirmation(action)
    assert.match(result.text, action === 'probe' ? /"frameRate":/u : /"candidates":\[\{/u)
    assert.doesNotMatch(result.text, /path|https?:|storageKey|ownerNamespace/iu)
  }
})
test('popost_analyze_reference 分析授权参考，回传镜头与复核状态', async () => {
  const { response } = await propose('popost_analyze_reference', { nodeId }, 'analysis')
  assert.equal(response.status, 200, response.text)
  const result = await confirmation('analysis')
  assert.match(result.text, /"shots":\[\{/u)
  assert.match(result.text, /hasAudio/u)
  assert.deepEqual((await confirmation('analysis')).body, result.body)
})
test('popost_remake 绑定同源分析回执，逐镜改稿且不自动审批', async () => {
  const { response } = await propose('popost_analyze_reference', { nodeId }, 'remake-src')
  assert.equal(response.status, 200, response.text)
  const analysis = await confirmation('remake-src')
  const { turnKey, result } = analysis.body as {
    turnKey: string
    result: { shots: unknown[]; planId: string }
  }
  const scenes = result.shots.map((_, i) => ({
    heading: '镜头' + i,
    body: '替换文案',
    mediaNodeId: 'card',
    transition: 'cut',
    frames: 0,
  }))
  const remake = await propose(
    'popost_remake',
    { referenceNodeId: nodeId, title: '合成草案', sound: 'silent', volume: 0, scenes },
    'remake',
    [nodeId, 'card'],
  )
  assert.equal(remake.response.status, 200, remake.response.text)
  assert.ok((await confirmation('remake', { analysisTurnKey: 'trans' })).status >= 400)
  const save = () => confirmation('remake', { analysisTurnKey: turnKey })
  const draft = await save()
  assert.match(draft.text, /"version":2/u)
  assert.deepEqual((await save()).body, draft.body)
  const plan = await h.planReq(sc, '/' + result.planId)
  assert.match(plan.text, /替换文案/u)
  assert.ok(plan.text.includes(pic.version.versionId))
  assert.match(plan.text, /"sound":"silent"/u)
  assert.match(plan.text, /"runs":\[\]/u)
})
test('hypit_build_svml 受控校验使用授权图片，禁止脚本、路径和渲染', async () => {
  const files = Object.fromEntries(
    ['one-clip.svml', 'recipes.svs'].map((f) => [f, readFileSync(fixturePath('project/' + f), 'utf8')]),
  )
  const args = { projectName: '样片', files, entryFile: 'one-clip.svml', checkOnly: true }
  const { response } = await propose('hypit_build_svml', args, 'svml', ['card'])
  assert.equal(response.status, 200, response.text)
  const check = await confirmation('svml', { images: { 'rounded.png': 'card' } })
  assert.match(check.text, /"sourceKind":"author"/u)
  assert.doesNotMatch(check.text, /path|https?:|storageKey/iu)
  for (const [index, extra] of [
    { checkOnly: false },
    { files: { '../main.svml': 'x' } },
    { files: { 'evil.js': 'throw 1' } },
  ].entries()) {
    const bad = await propose('hypit_build_svml', { ...args, ...extra }, 'script' + index)
    assert.ok(bad.response.status >= 400, bad.response.text)
  }
})
test('Popost 素材过短写回失败且不产生画布提案，图文双页保留比例', async () => {
  await h.restart({ HYPIT_CHROMIUM_PATH: chromiumPathForTests() })
  const bad = {
    title: '过短',
    format: 'video',
    voice: 'silent',
    scenes: [{ heading: '短片', body: '缺少时长', seconds: 10, mediaNodeId: nodeId }],
  }
  const short = await propose('popost_render', bad, 'short')
  assert.equal(short.response.status, 200, short.response.text)
  const failed = await confirmation('short')
  assert.match(failed.text, /POPOST_MEDIA_TOO_SHORT/u)
  assert.match(failed.text, /"change":null/u)
  assert.deepEqual((await confirmation('short')).body, failed.body)
  const pages = {
    format: 'carousel',
    voice: 'silent',
    ratio: '1:1',
    title: '图文',
    style: 'signal',
    sourceNodeIds: ['card'],
    scenes: [
      { heading: '首页', body: '第一张' },
      { heading: '尾页', body: '第二张' },
    ],
  }
  const graphic = await propose('popost_render', pages, 'pages', ['card'])
  assert.equal(graphic.response.status, 200, graphic.response.text)
  const rendered = await confirmation('pages')
  assert.match(rendered.text, /"status":"succeeded"/u)
  assert.match(rendered.text, /"pages":2/u)
  assert.match(rendered.text, /"ratio":"1:1"/u)
  assert.doesNotMatch(rendered.text, /https?:|storageKey|playback/iu)
})
test('popost_render 静音渲染，popost_get_project 限绑定的已确认工程节点', async () => {
  await h.restart({ HYPIT_CHROMIUM_PATH: chromiumPathForTests() })
  const args = {
    title: '样片',
    voice: 'silent',
    format: 'video',
    scenes: [{ heading: '合成标题', body: '合成正文', seconds: 1, mediaNodeId: 'card' }],
  }
  const { response } = await propose('popost_render', args, 'render', ['card'])
  assert.equal(response.status, 200, response.text)
  const done = await confirmation('render')
  assert.match(done.text, /"status":"succeeded"/u)
  assert.doesNotMatch(done.text, /https?:|storageKey|playback/iu)
  assert.deepEqual((await confirmation('render')).body, done.body)
  const { change, result } = done.body as { change: { id: string }; result: { nodeId: string } }
  const applied = await request('/changes/' + change.id + '/confirm', { expectedVersion: 1 })
  assert.equal(applied.status, 200, applied.text)
  const read = await propose('popost_get_project', { nodeId: result.nodeId }, 'project', [result.nodeId])
  assert.equal(read.response.status, 200, read.response.text)
  const details = await confirmation('project', { expectedVersion: 2 })
  assert.match(details.text, /合成正文/u)
  assert.doesNotMatch(details.text, /https?:|VersionId|storageKey/iu)
})
test('popost_capture_depth 仅显式选择模型后写回，重放不新增节点', async () => {
  const fresh = await post(canvasBase(group), { name: '深度写回', document })
  assert.equal(fresh.status, 201, fresh.text)
  id = (fresh.body as { canvas: { id: string } }).canvas.id
  const { response } = await propose('popost_capture_depth', { nodeId }, 'depth')
  assert.equal(response.status, 200, response.text)
  assert.ok((await confirmation('depth', { expectedVersion: 1 })).status >= 400)
  const confirm = () =>
    confirmation('depth', {
      expectedVersion: 1,
      profileKey: 'depth-track',
      frameCount: 6,
      frameIntervalMs: 100,
    })
  const result = await confirm()
  assert.match(result.text, /"videoAvailable":true/u)
  assert.doesNotMatch(result.text, /storageKey|path|https?:|readGrant/iu)
  assert.deepEqual((await confirm()).body, result.body)
})

test('明确拒绝形成可续轮回执，刷新和伪造确认不得再次触发任务', async () => {
  const { response, grantId } = await propose('hypit_transcribe_video', { nodeId }, 'reject')
  const expectedVersion = (response.body as { canvasVersion: number }).canvasVersion
  const before = sim.requests.length
  const reject = () => request('/media/reject', { turnKey: 'reject' })
  const rejected = await reject()
  assert.equal(rejected.status, 200, rejected.text)
  assert.match(rejected.text, /rejected/u)
  assert.deepEqual((await reject()).body, rejected.body)
  assert.ok(
    (await confirmation('reject', { expectedVersion, profileKey: 'transcription-default' })).status >= 400,
  )
  const history = await request('/media/history', { turnKey: 'reject', grantId, profileKey })
  assert.equal(history.status, 200, history.text)
  assert.match(history.text, /rejected/u)
  assert.equal(sim.requests.length, before)
})

test('媒体授权不给浏览器返回 MCP 令牌或其哈希', async () => {
  const response = await request('/grants', {
    allowedTools: ['hypit_media_inspect'],
    allowedNodeIds: [nodeId],
  })
  assert.equal(response.status, 201)
  assert.equal(/"token(?:Hash)?":/iu.test(response.text), false)
})
