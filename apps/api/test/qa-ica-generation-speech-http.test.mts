import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { text } from 'node:stream/consumers'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { makeWav, speechAudioFixture, seedPlatformVersion } from './support/popost-fixtures.mts'
import { assetsPath, sha256Hex } from './support/assets-http-flow.mts'
import { runBody } from './support/canvas-assistant-suite.mts'
import {
  apiCall,
  assistantPath,
  createAssistantCanvas,
  createGrant,
  runAssistant,
  openAssistantCanvas,
  confirmChange,
  undoChange,
  listChanges,
  revokeGrant,
} from './support/canvas-assistant-http.mts'

const synth = '/v1/speech/syntheses'
const prompt = '  晨光照进小屋。\n窗边有一只鸟。  '
const instructions = '先轻声，再放慢。'
const voice = 'voice-b'
const speechKey = 'assistant-speech'
const expectedModel = { modelId: 'local-tts-v1', configVersion: 1 }
let h: ModelHarness
let sc: ModelScenario
let projectId: string
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function record(value: unknown) {
  assert.ok(isRecord(value))
  return value
}
function json(text: string) {
  const value: unknown = JSON.parse(text)
  return record(value)
}

function setup() {
  const ns = sc.group.namespace
  seedLProfile(h.simulator, ns, { profileKey: 'speech-chat', modelId: 'chat-local' })
  for (const [profileKey, capability] of [
    [speechKey, 'speech.synthesize'],
    ['audio-current', 'audio.synthesize'],
    ['audio-invalid', 'video.generate'],
  ] as const)
    seedLProfile(h.simulator, ns, {
      profileKey,
      capabilities: [capability],
      modelId: expectedModel.modelId,
      purpose: 'speech.synthesize',
      parameters: {
        voice: { type: 'enum', required: true, enum: ['voice-a', voice], default: 'voice-a' },
        instructions: { type: 'string', maxLength: 100 },
        rate: { type: 'number', required: true, min: 0.5, max: 2 },
      },
    })
}
function seed(label: string) {
  const versionId = 'av_voice_' + label
  const bytes = makeWav({ seconds: 0.8, frequency: 330 })
  assert.ok(h.platform)
  seedPlatformVersion(h.platform, sc.group.namespace, {
    versionId,
    bytes,
    contentType: 'audio/wav',
    fileName: 'voice.wav',
  })
  h.simulator.setSynthesisAudio(speechAudioFixture(versionId, bytes))
  return { versionId, bytes }
}
const calls: string[] = []
let fault: 'pending' | 'lost' | 'republish' | undefined
let original: Record<string, unknown>
let lookup: Record<string, unknown>
function replyJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
// 模拟器只支持送单和按号取回。截留同一次受理，供只读 lookup 原样返回。
async function intercept(reply: IncomingMessage, res: ServerResponse) {
  original = json(await text(reply))
  if (fault === 'lost') {
    res.destroy()
    return
  }
  original = {
    ...original,
    synthesis: { ...record(original.synthesis), status: 'synthesizing', audio: null, completedAt: null },
  }
  replyJson(res, 202, original)
}
function forward(req: IncomingMessage, res: ServerResponse) {
  const path = req.url ?? '/'
  if (path.startsWith(synth)) calls.push(req.method + ' ' + path)
  if (path === synth && fault === 'republish') {
    h.simulator.publish(sc.group.namespace, speechKey, { displayName: '同型号新版' })
    fault = undefined
  }
  if (path === synth + '/lookup') {
    void text(req)
      .then((body) => {
        lookup = json(body)
        replyJson(res, 200, original)
      })
      .catch(() => res.destroy())
    return
  }
  const target = path.startsWith('/v1/models') || path.startsWith(synth) ? h.simulator.url : h.platform?.url
  assert.ok(target && new URL(target).hostname === '127.0.0.1')
  const upstream = request(
    target + path,
    { method: req.method, headers: { ...req.headers, host: new URL(target).host } },
    (reply) => {
      if (path === synth && fault && reply.statusCode === 202) {
        void intercept(reply, res).catch(() => res.destroy())
        return
      }
      res.writeHead(reply.statusCode ?? 502, reply.headers)
      reply.pipe(res)
    },
  )
  upstream.on('error', () => res.destroy())
  req.pipe(upstream)
}
const proxy = createServer(forward)
before(async () => {
  h = await startModelHarness({ platform: true })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const address = proxy.address()
  assert.ok(address && typeof address !== 'string')
  h.setEnv({ TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port })
  await h.restart()
  sc = await h.newScenario('ic')
  projectId = (await h.createProject(sc, '合成旁白')).id
  setup()
})
after(async () => {
  proxy.closeAllConnections()
  await proxy[Symbol.asyncDispose]()
  await h?.close()
})

async function propose(key: string, selected = voice) {
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ['generate_audio'],
    allowedNodeIds: ['text-1'],
  })
  const stub = await h.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('stub-' + key, { profileKey: 'speech-chat' }),
  })
  const args = { prompt, voice: selected, instructions, title: '旁白', sourceNodeIds: ['text-1'] }
  const output = { text: '', toolCalls: [{ id: 'audio', name: 'generate_audio', arguments: args }] }
  h.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-audio',
    replayed: false,
    invocation: { ...invocationOf(stub, 202), output },
  })
  const response = await runAssistant(h, sc, id, { ...runBody(grant.id, 'speech-chat'), idempotencyKey: key })
  assert.equal(response.status, 200, response.text)
  assert.match(response.text, /awaiting_confirmation/u)
  const decide = (extra: Record<string, unknown> = {}) =>
    apiCall(h, sc, assistantPath(sc.group, id, '/media/confirm'), {
      method: 'POST',
      body: {
        turnKey: key,
        expectedVersion: 1,
        projectId,
        profileKey: speechKey,
        expectedModel,
        generationMode: 'execute',
        ...extra,
      },
    })
  return { id, grant, decide, open: () => openAssistantCanvas(h, sc, id) }
}
type Plan = Awaited<ReturnType<typeof propose>>
async function complete(plan: Plan) {
  const res = await plan.decide()
  assert.equal(res.status, 200, res.text)
  const { change, result } = record(res.body)
  const { status, taskId, artifacts } = record(result)
  assert.equal(status, 'succeeded')
  assert.equal(typeof taskId, 'string')
  assert.ok(Array.isArray(artifacts) && artifacts.length === 1)
  const changeId = record(change).id
  assert.ok(typeof changeId === 'string')
  assert.deepEqual((await plan.decide()).body, res.body)
  return { changeId, taskId, artifact: record(artifacts[0]) }
}
async function checkArchive(artifact: Record<string, unknown>, media: ReturnType<typeof seed>) {
  const { bytes, versionId } = media
  const { assetId } = artifact
  assert.ok(typeof assetId === 'string')
  assert.deepEqual(artifact, {
    assetId,
    versionId,
    digest: sha256Hex(bytes),
    byteSize: bytes.length,
    mediaType: 'audio/wav',
    durationMs: 800,
  })
  assert.ok(h.platform)
  assert.ok(h.platform.isHeld(versionId, 'asset:' + assetId))
  assert.deepEqual(h.platform.activeHolds(versionId), ['asset:' + assetId])
  const path = assetsPath(sc.group, projectId) + '/' + assetId + '/versions/' + versionId + '/read-grants'
  const res = await apiCall(h, sc, path, { method: 'POST', body: { purpose: 'preview' } })
  assert.equal(res.status, 201, res.text)
  const url = record(record(res.body).grant).url
  assert.ok(typeof url === 'string' && new URL(url).origin === h.platform.url)
  assert.equal(new URL(url).hostname, '127.0.0.1')
  const read = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(read.status, 200)
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes)
}
test('IC-010 音频工具按 MP-005 支持的结构发送，保留朗读、来源和音色约束', async () => {
  const payload: Buffer[] = []
  const capture = (req: IncomingMessage) => {
    if (req.url !== '/v1/models/invocations' || req.method !== 'POST') return
    payload.length = 0
    req.on('data', (chunk: Buffer) => payload.push(chunk))
  }
  proxy.on('request', capture)
  try {
    await propose('voice-schema')
  } finally {
    proxy.off('request', capture)
  }
  const tools = record(json(Buffer.concat(payload).toString()).input).tools
  assert.ok(Array.isArray(tools) && tools.length === 1)
  const tool = record(tools[0])
  assert.equal(tool.name, 'generate_audio')
  assert.deepEqual(tool.parameters, {
    type: 'object',
    additionalProperties: false,
    required: ['prompt', 'sourceNodeIds'],
    properties: {
      prompt: { type: 'string', minLength: 1 },
      title: { type: 'string', minLength: 1 },
      sourceNodeIds: { type: 'array', items: { type: 'string' }, maxItems: 120 },
      voice: { type: 'string', minLength: 1 },
      instructions: { type: 'string', minLength: 1 },
    },
  })
  const description = String(tool.description)
  assert.ok(description.length <= 500)
  assert.match(description, /不得改删用户已确认文本/u)
  assert.match(description, /已授权文本节点/u)
  assert.match(description, /档案枚举/u)
  assert.match(description, /仅当所选档案发布 instructions/u)
})

test('IC-010 本人确认后合成，正文、指令和音色分离，归档可读，应用后撤销', async () => {
  const start = calls.length
  const media = seed('apply')
  const p = await propose('voice-apply')
  const before = await p.open()
  assert.equal(calls.length, start)
  const { artifact, changeId, taskId } = await complete(p)
  assert.deepEqual(calls.slice(start), ['POST ' + synth])
  const sent = record(h.simulator.requests.filter((r) => r.path === synth).at(-1)?.body)
  assert.deepEqual(sent.synthesis, { text: prompt, voice, rate: 1 })
  assert.equal(sent.contractVersion, '0.5.1')
  assert.deepEqual(sent.model, {
    expectedModel,
    purpose: 'speech.synthesize',
    profileKey: speechKey,
    parameters: { instructions },
  })
  await checkArchive(artifact, media)
  assert.deepEqual(await p.open(), before)
  const applied = await confirmChange(h, sc, p.id, changeId)
  assert.equal(applied.status, 200, applied.text)
  const node = (await p.open()).document.nodes.at(-1)
  assert.ok(node && node.type === 'audio')
  assert.equal(node.metadata.profileKey, speechKey)
  assert.equal(node.metadata.model, expectedModel.modelId)
  assert.equal(node.metadata.configVersion, expectedModel.configVersion)
  assert.equal(node.metadata.prompt, prompt)
  assert.equal(node.metadata.audioInstructions, instructions)
  assert.equal(node.metadata.audioVoice, voice)
  assert.equal(node.metadata.generationInvocationId, taskId)
  assert.deepEqual(node.metadata.assetReference, { assetId: artifact.assetId, versionId: media.versionId })
  assert.equal((await undoChange(h, sc, p.id, changeId)).status, 200)
  assert.deepEqual((await p.open()).document, before.document)
  assert.deepEqual(calls.slice(start), ['POST ' + synth])
})
test('IC-010 档案或授权失效及越权音色均不送单', async () => {
  const start = calls.length
  const bad = await propose('voice-invalid', 'not-listed')
  assert.equal((await bad.decide()).status, 400)
  const refused = await propose('voice-refused')
  const rejected = await apiCall(h, sc, assistantPath(sc.group, refused.id, '/media/reject'), {
    method: 'POST',
    body: { turnKey: 'voice-refused' },
  })
  assert.equal(rejected.status, 200, rejected.text)
  assert.ok((await refused.decide()).status >= 400)
  const p = await propose('voice-revoke')
  assert.equal((await p.decide({ expectedModel: { ...expectedModel, configVersion: 2 } })).status, 403)
  h.simulator.setAuthorization(sc.group.namespace, speechKey, 'revoked', null)
  try {
    assert.equal((await p.decide()).status, 403)
  } finally {
    h.simulator.setAuthorization(sc.group.namespace, speechKey, 'active', null)
  }
  assert.equal(
    (await revokeGrant(h, sc, p.id, p.grant.id, { body: { expectedRevision: p.grant.revision } })).status,
    200,
  )
  assert.equal((await p.decide()).status, 403)
  for (const plan of [bad, refused, p]) assert.deepEqual(await listChanges(h, sc, plan.id), [])
  assert.equal(calls.length, start)
})
for (const mode of ['pending', 'lost'] as const) {
  test('IC-010 ' + mode + ' 重启后按原键找回，无重复送单', async (t) => {
    const start = calls.length
    const media = seed(mode)
    const p = await propose('voice-' + mode)
    fault = mode
    t.after(() => {
      fault = undefined
    })
    const first = await p.decide()
    assert.equal(first.status, mode === 'pending' ? 202 : 503, first.text)
    const id = record(original.synthesis).synthesisId
    assert.ok(typeof id === 'string')
    if (mode === 'pending') {
      const result = record(record(first.body).result)
      assert.equal(result.status, 'pending')
      assert.equal(result.taskId, id)
    }
    assert.deepEqual(await listChanges(h, sc, p.id), [])
    assert.deepEqual(calls.slice(start), ['POST ' + synth])
    assert.deepEqual(h.platform?.activeHolds(media.versionId), [])
    await h.restart()
    const { taskId, artifact } = await complete(p)
    assert.equal(taskId, id)
    const sent = record(h.simulator.requests.filter((r) => r.path === synth).at(-1)?.body)
    assert.ok(typeof sent.idempotencyKey === 'string' && sent.idempotencyKey.length > 0)
    assert.equal(lookup.contractVersion, '0.5.1')
    assert.deepEqual(record(lookup.model).expectedModel, expectedModel)
    for (const key of ['idempotencyKey', 'model', 'synthesis']) assert.deepEqual(lookup[key], sent[key])
    await checkArchive(artifact, media)
    assert.deepEqual(calls.slice(start), [
      'POST ' + synth,
      'POST ' + synth + '/lookup',
      ...(mode === 'pending' ? ['GET ' + synth + '/' + id] : []),
    ])
  })
}

test('IC-010 审批后送达合成端前同型号热发布，拒绝换版且不落音频、持有或变更', async (t) => {
  const media = seed('republish')
  const p = await propose('voice-republish')
  const start = calls.length
  fault = 'republish'
  t.after(() => {
    fault = undefined
  })
  const denied = await p.decide()
  assert.equal(denied.status, 200, denied.text)
  const failure = record(record(denied.body).result)
  assert.equal(failure.status, 'failed')
  assert.equal(failure.code, 'MODEL_CONFIG_CHANGED')
  assert.deepEqual(failure.artifacts, [])
  assert.deepEqual((await p.decide()).body, denied.body)
  assert.equal((await p.decide({ expectedModel: { ...expectedModel, configVersion: 2 } })).status, 400)
  assert.deepEqual(calls.slice(start), ['POST ' + synth])
  assert.deepEqual(h.platform?.activeHolds(media.versionId), [])
  assert.deepEqual(await listChanges(h, sc, p.id), [])
})

test('IC-010 音频合成能力仍按语音用途下单，错能力和撤权均零送单', async () => {
  seed('current')
  const plan = await propose('voice-current')
  const start = calls.length
  const profileKey = 'audio-current'
  assert.equal((await plan.decide({ profileKey: 'audio-invalid' })).status, 403)
  h.simulator.setAuthorization(sc.group.namespace, profileKey, 'revoked', null)
  assert.equal((await plan.decide({ profileKey })).status, 403)
  h.simulator.setAuthorization(sc.group.namespace, profileKey, 'active', null)
  assert.equal(calls.length, start)
  const done = await plan.decide({ profileKey })
  assert.equal(done.status, 200, done.text)
  assert.partialDeepStrictEqual(done.body, { result: { status: 'succeeded' } })
  assert.deepEqual((await plan.decide({ profileKey })).body, done.body)
  assert.deepEqual(calls.slice(start), ['POST ' + synth])
  const sent = record(h.simulator.requests.filter((r) => r.path === synth).at(-1)?.body)
  assert.partialDeepStrictEqual(sent.model, { profileKey, purpose: 'speech.synthesize', expectedModel })
})
