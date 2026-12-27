import { readApplied } from './support/ic-010-query-applied.mts'
import assert from 'node:assert/strict'
import { connectGeneratedClient } from '@optisensus/database'
import type { CanvasDocument } from '../src/canvas/index.ts'
import {
  invalidateTurnAudit,
  overwriteChangeDocuments,
  replaceGrantTools,
} from '../../../infrastructure/database/support/canvas-assistant-probe.mts'
import { previousRender } from './support/ic-010-old-render.mts'
import { assetsPath } from './support/assets-http-flow.mts'
import { test, after } from 'node:test'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { startGenerationFixture } from './support/mp-005-generation-flow.mts'
import { seedVisualProfile } from './support/ic-010-generation-profiles.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { runBody } from './support/canvas-assistant-suite.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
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

const fx = await startGenerationFixture()
after(() => fx.close())
const { harness: h, sc, ns } = fx
const sim = h.simulator
const projectId = fx.projectA.id
const profileKey = 'assistant-chat'
const prompt = '  第一镜，风吹过树梢。\n第二镜，窗边一只鸟。  '
seedLProfile(sim, ns, { profileKey, modelId: 'assistant-chat-v1' })
const image = seedVisualProfile(sim, ns, 'image'),
  video = seedVisualProfile(sim, ns, 'video')
const generated = () => modelRequests(sim).filter((r) => modelSubmitBody(r)?.purpose === 'media.generate')
const imageArgs = { prompt, sourceNodeIds: [] as string[], title: '清晨', count: 2 }
async function proposal(
  name: string,
  args: unknown,
  key: string,
  target?: { id: string; version: number; allowed: string[] },
  context = { sc, projectId },
) {
  const { sc: scenario } = context
  const { id, version } = target ?? (await createAssistantCanvas(h, scenario))
  const { grant, response } = await createGrant(h, scenario, id, {
    allowedTools: [name],
    allowedNodeIds: target?.allowed ?? ['text-1'],
  })
  assert.doesNotMatch(response.text, /"token":/u)
  const stub = await h.api(scenario, '/invocations', {
    method: 'POST',
    body: submitBody('stub-' + key, { profileKey }),
  })
  sim.overrideNext(202, {
    contractVersion: '0.7.0',
    traceId: 'trace-gen',
    replayed: false,
    invocation: {
      ...invocationOf(stub, 202),
      output: { text: '', toolCalls: [{ name, id: 'gen-call', arguments: args }] },
    },
  })
  const result = await runAssistant(h, scenario, id, {
    ...runBody(grant.id, profileKey),
    idempotencyKey: key,
  })
  const post = (verb: string, body: unknown) =>
    apiCall(h, scenario, assistantPath(scenario.group, id, '/media/' + verb), { method: 'POST', body })
  return {
    id,
    grant,
    result,
    open: () => openAssistantCanvas(h, scenario, id),
    decide: (options: Record<string, unknown>) =>
      post('confirm', { turnKey: key, projectId: context.projectId, expectedVersion: version, ...options }),
    reject: () => post('reject', { turnKey: key }),
    apply: (changeId: string) => confirmChange(h, scenario, id, changeId),
    undo: (changeId: string) => undoChange(h, scenario, id, changeId),
  }
}
type Plan = Awaited<ReturnType<typeof proposal>>
type Decision = {
  turnKey: string
  change: { id: string }
  result: {
    status: string
    taskId?: string
    usageId?: string
    artifacts?: { assetId: string; versionId: string }[]
  }
}
async function complete(p: Plan, options: Record<string, unknown>) {
  const res = await p.decide(options)
  assert.equal(res.status, 200, res.text)
  const decision = res.body as Decision
  assert.ok(decision.change.id)
  return decision
}
test('IC-010 提案只是建议，草稿不送单，来源顺序、全文和撤销可核对', async () => {
  const count = generated().length
  const p = await proposal('generate_image', { ...imageArgs, sourceNodeIds: ['text-1'] }, 'draft-img')
  assert.equal(p.result.status, 200, p.result.text)
  assert.match(p.result.text, /awaiting_confirmation/u)
  const before = await p.open()
  assert.deepEqual(await listChanges(h, sc, p.id), [])
  const options = { ...image, generationMode: 'draft' }
  const draft = await complete(p, options)
  assert.equal(draft.result.status, 'draft')
  assert.equal(draft.result.taskId, undefined)
  assert.deepEqual(await complete(p, options), draft)
  assert.ok((await p.decide({ ...image, generationMode: 'execute' })).status >= 400)
  assert.deepEqual(await p.open(), before)
  const approved = await p.apply(draft.change.id)
  assert.equal(approved.status, 200, approved.text)
  const opened = await p.open()
  const node = opened.document.nodes.at(-1)!
  assert.equal(opened.version, 2)
  assert.equal(node.type, 'image')
  assert.equal(node.metadata.status, 'idle')
  assert.equal(node.metadata.prompt, prompt)
  assert.equal(node.metadata.excludeUpstreamText, true)
  assert.equal(node.metadata.count, 2)
  assert.equal(opened.document.edges.at(-1)?.fromNodeId, 'text-1')
  assert.equal(opened.document.edges.at(-1)?.toNodeId, node.id)
  assert.equal((await p.undo(draft.change.id)).status, 200)
  assert.deepEqual((await p.open()).document, before.document)
  assert.equal(generated().length, count)
})
test('IC-010 档案错版、参数夹带、撤权、拒绝和未授权节点都不能创建订单', async () => {
  const before = generated().length
  const options = { ...image, generationMode: 'execute' }
  const p = await proposal('generate_image', imageArgs, 'denied-img')
  assert.equal(p.result.status, 200, p.result.text)
  for (const bad of [
    image,
    { ...options, expectedModel: { ...image.expectedModel, configVersion: 2 } },
    { ...options, visionModel: options.expectedModel },
    { ...options, images: {} },
    { ...video, generationMode: 'execute' },
    { ...options, generationMode: true },
  ])
    assert.ok((await p.decide(bad)).status >= 400)
  assert.equal((await p.reject()).status, 200)
  assert.ok((await p.decide(options)).status >= 400)
  const r = await proposal('generate_image', imageArgs, 'revoked-img')
  assert.equal(
    (await revokeGrant(h, sc, r.id, r.grant.id, { body: { expectedRevision: r.grant.revision } })).status,
    200,
  )
  assert.equal((await r.decide(options)).status, 403)
  for (const [index, raw] of [
    { ...imageArgs, generationMode: 'execute' },
    { ...imageArgs, sourceNodeIds: ['unknown'] },
    { prompt },
  ].entries()) {
    const blocked = await proposal('generate_image', raw, 'bad-img-' + index)
    assert.ok(blocked.result.status >= 400, blocked.result.text)
  }
  const empty = await proposal('edit_image', imageArgs, 'empty-edit')
  assert.ok(empty.result.status >= 400)
  assert.equal(generated().length, before)
})
test('IC-010 并发确认只生成一次，图片归档后明确回填，编辑按第二张、第一张取真实版本', async () => {
  const start = generated().length
  const p = await proposal('generate_image', imageArgs, 'images')
  assert.equal(p.result.status, 200, p.result.text)
  const before = await p.open()
  const options = { ...image, generationMode: 'execute' }
  const [receipt, other] = await Promise.all([complete(p, options), complete(p, options)])
  assert.deepEqual(receipt, other)
  assert.equal(generated().length, start + 1)
  assert.equal(receipt.result.status, 'succeeded')
  assert.equal(receipt.result.artifacts?.length, 2)
  assert.deepEqual(await p.open(), before)
  const saved = await p.apply(receipt.change.id)
  assert.equal(saved.status, 200, saved.text)
  const opened = await p.open()
  const nodes = opened.document.nodes.slice(-2)
  assert.equal(opened.document.media.length, before.document.media.length + 2)
  for (const [i, n] of nodes.entries()) {
    assert.equal(n.metadata.status, 'success')
    assert.equal(n.metadata.generationInvocationId, receipt.result.taskId)
    assert.equal(n.metadata.generationOutputIndex, i)
    assert.equal(n.metadata.mediaTurnKey, receipt.turnKey)
    assert.equal(n.metadata.prompt, prompt)
    assert.equal(
      (n.metadata.assetReference as { versionId: string }).versionId,
      receipt.result.artifacts?.[i]?.versionId,
    )
  }
  assert.deepEqual(await complete(p, options), receipt)
  const allowed = nodes.map((n) => n.id).reverse()
  const edit = await proposal('edit_image', { prompt, sourceNodeIds: allowed }, 'edit-images', {
    id: p.id,
    version: opened.version,
    allowed,
  })
  assert.equal(edit.result.status, 200, edit.result.text)
  const edited = await complete(edit, options)
  assert.equal(edited.result.status, 'succeeded')
  assert.equal(generated().length, start + 2)
  const request = modelSubmitBody(generated().at(-1)!)
  const refs = (request.input as { generation: { references: { sample: { assetVersionId: string } }[] } })
    .generation.references
  assert.deepEqual(
    refs.map((r) => r.sample.assetVersionId),
    receipt.result.artifacts!.map((a) => a.versionId).reverse(),
  )
  assert.equal((await edit.apply(edited.change.id)).status, 200)
  const applied = await p.open()
  assert.deepEqual(
    applied.document.edges.slice(-2).map((e) => e.fromNodeId),
    allowed,
  )
  assert.equal((await edit.undo(edited.change.id)).status, 200)
  assert.deepEqual((await p.open()).document, opened.document)
})
test('IC-010 整段双镜视频只送一笔，静音、时长和完整原文保持不变', async () => {
  const start = generated().length
  const p = await proposal(
    'generate_video',
    { prompt, sourceNodeIds: [], generateAudio: false, seconds: 6, size: '16:9' },
    'scene-video',
  )
  assert.equal(p.result.status, 200, p.result.text)
  const done = await complete(p, { ...video, generationMode: 'execute' })
  assert.equal(generated().length, start + 1)
  const request = modelSubmitBody(generated().at(-1)!)
  assert.deepEqual(request.parameters, { prompt, aspectRatio: '16:9', durationSec: 6, generateAudio: false })
  assert.equal((await p.apply(done.change.id)).status, 200)
  const node = (await p.open()).document.nodes.at(-1)!
  assert.equal(node.type, 'video')
  assert.equal(node.metadata.seconds, 6)
  assert.equal(node.metadata.generateAudio, false)
  assert.equal(node.metadata.prompt, prompt)
})
test('IC-010 已批准草稿必须与原授权和内容一致，不能替换生成结果或借另一项授权回填', async () => {
  const p = await proposal('generate_image', imageArgs, 'change-proof')
  const before = await p.open()
  const { change } = await complete(p, { ...image, generationMode: 'draft' })
  const detail = await apiCall(h, sc, assistantPath(sc.group, p.id, '/changes/' + change.id))
  assert.equal(detail.status, 200)
  const { afterDocument } = (detail.body as { change: { afterDocument: CanvasDocument } }).change
  const forged = structuredClone(afterDocument)
  forged.nodes.at(-1)!.metadata.prompt = '被替换后的文字'
  assert.equal(await overwriteChangeDocuments(h.adminUrl, change.id, forged), 1)
  assert.equal((await p.apply(change.id)).status, 403)
  assert.equal(await overwriteChangeDocuments(h.adminUrl, change.id, afterDocument), 1)
  const db = await connectGeneratedClient('business', h.adminUrl)
  try {
    assert.equal(await replaceGrantTools(db, p.grant.id, ['generate_image', 'generate_video']), 1)
    assert.equal((await p.apply(change.id)).status, 403)
    assert.equal(await replaceGrantTools(db, p.grant.id, ['generate_image']), 1)
    assert.equal(await invalidateTurnAudit(db, change.id, 'binding'), 1)
    assert.equal((await p.apply(change.id)).status, 403)
  } finally {
    await db.$disconnect()
  }
  assert.deepEqual(await p.open(), before)
})
test('IC-010 生成后撤销原授权，或归档被删除，不能回填或重放，也不得重送', async () => {
  const count = generated().length
  const options = { ...image, generationMode: 'execute' }
  for (const action of ['remove', 'revoke']) {
    const p = await proposal(
      'generate_image',
      { ...imageArgs, count: 1, prompt: prompt + action },
      'before-apply-' + action,
    )
    const before = await p.open()
    const { change, result } = await complete(p, options)
    if (action === 'remove') {
      const id = result.artifacts![0]!.assetId
      const deleted = await h.request(assetsPath(sc.group, projectId) + '/' + id, {
        method: 'DELETE',
        cookie: sc.group.account.cookie,
      })
      assert.equal(deleted.status, 200, deleted.text)
    } else {
      const revoked = await revokeGrant(h, sc, p.id, p.grant.id, {
        body: { expectedRevision: p.grant.revision },
      })
      assert.equal(revoked.status, 200, revoked.text)
    }
    assert.equal((await p.decide(options)).status, 403)
    assert.equal((await p.apply(change.id)).status, 403)
    assert.deepEqual(await p.open(), before)
  }
  assert.equal(generated().length, count + 2)
})
test('IC-010 异步生成丢失首个回执，待处理按原键复查至完成，拒绝换档与重复计量', async () => {
  const metered = await h.newScenario('ic')
  const { workspaceId, account, namespace } = metered.group
  const project = await h.createProject(metered, '异步生成计量')
  seedLProfile(sim, namespace, { profileKey, modelId: 'assistant-chat-v1' })
  seedVisualProfile(sim, namespace, 'image')
  const asyncProfile = seedVisualProfile(sim, namespace, 'image', { suffix: '-async' })
  const count = generated().length
  const p = await proposal('generate_image', imageArgs, 'async-img', undefined, {
    sc: metered,
    projectId: project.id,
  })
  const options = { ...asyncProfile, generationMode: 'execute' }
  await configureTestModelBudget(h.base, account, {
    workspaceId,
    workbench: 'ic',
    model: asyncProfile.expectedModel.modelId,
    operation: 'media.generate',
    terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
  })
  sim.loseNextResponseAfterCommit()
  const pending = await p.decide(options)
  assert.equal(pending.status, 202, pending.text)
  const original = (pending.body as Decision).result
  assert.equal(original.status, 'pending')
  assert.ok(original.taskId)
  assert.deepEqual(await listChanges(h, metered, p.id), [])
  assert.ok((await p.decide({ ...image, generationMode: 'execute' })).status >= 400)
  const recovered = await complete(p, options)
  assert.equal(recovered.result.status, 'succeeded')
  assert.equal(recovered.result.taskId, original.taskId)
  assert.equal(recovered.result.artifacts?.length, 2)
  assert.deepEqual(await complete(p, options), recovered)
  assert.equal(generated().length, count + 1)
  assert.equal((await listChanges(h, metered, p.id)).length, 1)
  assert.equal((await p.apply(recovered.change.id)).status, 200)
  const summary = await h.request(
    '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/usage/summary',
    { cookie: account.cookie },
  )
  assert.equal(summary.status, 200, summary.text)
  assert.ok(recovered.result.usageId)
  const { reservations, ledgerEntries } = summary.body as {
    reservations: { usageId: string; status: string; taskId: string }[]
    ledgerEntries: { taskId: string; kind: string }[]
  }
  const invoices = reservations.filter((r) => r.usageId === recovered.result.usageId)
  assert.equal(invoices.length, 1)
  assert.equal(invoices[0]?.status, 'settled')
  assert.equal(ledgerEntries.filter((r) => r.taskId === invoices[0]?.taskId && r.kind === 'settle').length, 1)
})

test('IC-010 旧版未附新指纹的 Popost 变更只能按原回执回填单个工程节点', async () => {
  const { canvasId, changeId, afterDocument } = await previousRender(fx)
  const tampered = structuredClone(afterDocument)
  tampered.nodes.at(-1)!.metadata.popostTurnKey = 'other-render'
  assert.equal(await overwriteChangeDocuments(h.adminUrl, changeId, tampered), 1)
  assert.equal((await confirmChange(h, sc, canvasId, changeId)).status, 403)
  assert.equal(await overwriteChangeDocuments(h.adminUrl, changeId, afterDocument), 1)
  const valid = await confirmChange(h, sc, canvasId, changeId)
  assert.equal(valid.status, 200, valid.text)
})

for (const generationMode of ['execute', 'draft']) {
  test('IC-010 回填后只读别名查原单和草稿，撤掉原授权阻止旧查询 ' + generationMode, async () => {
    const p = await proposal('generate_image', imageArgs, 'from-write-' + generationMode)
    const receipt = await complete(p, { ...image, generationMode })
    const applied = await p.apply(receipt.change.id)
    assert.equal(applied.status, 200, applied.text)
    const node = (await p.open()).document.nodes.at(-1)!
    const count = generated().length
    const item = receipt.result.artifacts?.at(-1)
    const expected =
      generationMode === 'execute'
        ? {
            status: 'succeeded',
            taskId: receipt.result.taskId,
            assetReference: { assetId: item?.assetId, versionId: item?.versionId },
          }
        : { status: 'idle' }
    const read = await readApplied(fx, p.id, node.id, expected)
    const revoke = await revokeGrant(h, sc, p.id, p.grant.id, {
      body: { expectedRevision: p.grant.revision },
    })
    assert.equal(revoke.status, 200, revoke.text)
    assert.equal((await read()).status, 403)
    assert.equal(generated().length, count)
  })
}
