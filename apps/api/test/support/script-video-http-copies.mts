import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  errorOf,
  SCRIPTS_TWO,
  scriptVideoRequest,
  twoRowSettings,
  type ExampleDetail,
  type ScriptDetail,
  type ScriptPreview,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'
import { assertIsolation } from './script-video-http-isolation.mts'

async function assertExamplesReadOnly(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<ExampleDetail> {
  const listed = bodyOf<{
    examples: {
      exampleId: string
      scriptCount: number
      nodeCount: number
      edgeCount: number
      digest: string
    }[]
  }>(await scriptVideoRequest(ctx, target, 'GET', '/examples'), 200)
  assert.equal(listed.examples.length, 1)
  const summary = listed.examples[0]!
  assert.equal(summary.exampleId, 'pet-four-scripts')
  assert.equal(summary.scriptCount, 4)
  assert.equal(summary.nodeCount, 12)
  assert.equal(summary.edgeCount, 8)
  assert.match(summary.digest, /^[a-f0-9]{64}$/u)
  const detail = bodyOf<{ example: ExampleDetail }>(
    await scriptVideoRequest(ctx, target, 'GET', '/examples/pet-four-scripts'),
    200,
  ).example
  assert.equal(detail.rows.length, 4)
  assert.equal(detail.preview.nodeCount, 12)
  assert.equal(detail.preview.edgeCount, 8)
  assert.equal(detail.preview.nodes.filter((node) => node.kind === 'video').length, 4)
  assert.equal(detail.digest, summary.digest)
  assert.ok(detail.scriptsText.includes('场景：晨间喂食'))
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', '/examples/missing-example'),
    404,
    'SCRIPT_VIDEO_EXAMPLE_NOT_FOUND',
  )
  assert.equal((await scriptVideoRequest(ctx, target, 'POST', '/examples/pet-four-scripts', {})).status, 404)
  return detail
}

async function assertPreviewAndValidation(ctx: PermissionContext, target: ScriptVideoTarget): Promise<void> {
  const preview = bodyOf<{ preview: ScriptPreview; rows: ScriptPreview['rows']; scriptsText: string }>(
    await scriptVideoRequest(ctx, target, 'POST', '/preview', {
      scriptsText: SCRIPTS_TWO,
      rowSettings: twoRowSettings(),
      settings: { aiStoryboard: false, autoGenerate: false },
    }),
    200,
  )
  assert.equal(preview.preview.nodeCount, 6)
  assert.equal(preview.preview.edgeCount, 4)
  assert.equal(preview.preview.canCreate, true)
  assert.deepEqual(
    preview.rows.map((row) => [row.itemKey, row.ratio, row.seconds]),
    [
      ['01', '9:16', 8],
      ['02', '16:9', 12],
    ],
  )
  assert.equal(preview.preview.settings.videoQuality, '720p')
  assert.equal(preview.preview.settings.aiStoryboard, false)
  assert.equal(preview.preview.nodes.filter((node) => node.role === 'video').length, 2)

  const invalidSeconds = bodyOf<{ preview: ScriptPreview; rows: ScriptPreview['rows'] }>(
    await scriptVideoRequest(ctx, target, 'POST', '/preview', {
      scriptsText: SCRIPTS_TWO,
      rowSettings: [
        { ratio: '9:16', seconds: 3 },
        { ratio: '16:9', seconds: 12 },
      ],
    }),
    200,
  )
  assert.equal(invalidSeconds.preview.canCreate, false)
  assert.equal(invalidSeconds.rows[0]?.secondsValid, false)
  assert.ok(invalidSeconds.rows[0]?.warning)

  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '/preview', {
      scriptsText: SCRIPTS_TWO,
      ownerNamespace: target.group.namespace,
    }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '/preview', {
      scriptsText: SCRIPTS_TWO,
      localPath: '/tmp/out.mp4',
    }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
}

async function assertCreateRejections(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  createBody: Record<string, unknown>,
): Promise<void> {
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', { ...createBody, name: '篡改名称' }),
    409,
    'SCRIPT_VIDEO_REQUEST_CONFLICT',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'copy-bad',
      name: '坏示例',
      sourceExampleId: 'nope',
    }),
    404,
    'SCRIPT_VIDEO_EXAMPLE_NOT_FOUND',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'copy-empty',
      name: '空脚本',
      scriptsText: '',
    }),
    422,
    'SCRIPT_VIDEO_ROWS_EMPTY',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'copy-seconds',
      name: '坏秒数',
      scriptsText: SCRIPTS_TWO,
      rowSettings: twoRowSettings().map((item, index) => (index === 0 ? { ...item, seconds: 2 } : item)),
    }),
    422,
    'SCRIPT_VIDEO_SECONDS_INVALID',
  )
}

async function createFromExample(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  detail: ExampleDetail,
): Promise<ScriptDetail> {
  const createBody = {
    requestKey: 'copy-example-1',
    name: '我的宠物脚本',
    sourceExampleId: 'pet-four-scripts',
    settings: { aiStoryboard: false, autoGenerate: false },
  }
  const created = bodyOf<{ reused: boolean } & ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', createBody),
    201,
  )
  assert.equal(created.reused, false)
  assert.equal(created.copy.name, '我的宠物脚本')
  assert.equal(created.copy.sourceExampleId, 'pet-four-scripts')
  assert.equal(created.copy.latestVersion, 1)
  assert.equal(created.version.rows.length, 4)
  assert.equal(created.preview.nodeCount, 12)
  assert.equal(created.preview.edgeCount, 8)
  assert.deepEqual(created.tasks, [])
  assert.deepEqual(created.renders, [])

  const replay = bodyOf<{ reused: boolean } & ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', createBody),
    200,
  )
  assert.equal(replay.reused, true)
  assert.equal(replay.copy.copyId, created.copy.copyId)
  await assertCreateRejections(ctx, target, createBody)
  const afterExample = bodyOf<{ example: ExampleDetail }>(
    await scriptVideoRequest(ctx, target, 'GET', '/examples/pet-four-scripts'),
    200,
  ).example
  assert.equal(afterExample.digest, detail.digest)
  assert.equal(afterExample.scriptsText, detail.scriptsText)
  return created
}

async function editAndConflict(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  created: ScriptDetail,
): Promise<ScriptDetail> {
  const copyId = created.copy.copyId
  const edited = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'PATCH', `/${copyId}`, {
      expectedVersion: 1,
      requestKey: 'edit-1',
      name: '修改版',
      scriptsText: SCRIPTS_TWO,
      rowSettings: twoRowSettings(),
      settings: { videoQuality: '1080p', shootingRequirements: '仅使用合成素材与棚拍光线' },
    }),
    200,
  )
  assert.equal(edited.copy.name, '修改版')
  assert.equal(edited.copy.latestVersion, 2)
  assert.equal(edited.version.version, 2)
  assert.ok(edited.version.snapshotDigest !== created.version.snapshotDigest)
  assert.equal(edited.preview.nodeCount, 6)
  assert.equal(edited.preview.edgeCount, 4)
  assert.equal(edited.version.settings.videoQuality, '1080p')
  assert.ok(edited.scriptsText.includes('场景：客厅遛狗'))
  assert.equal(edited.versions.length, 2)
  assert.deepEqual(
    edited.versions.map((item) => item.version),
    [1, 2],
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'PATCH', `/${copyId}`, {
      expectedVersion: 1,
      name: '旧版本覆盖',
    }),
    409,
    'SCRIPT_VIDEO_VERSION_CONFLICT',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'PATCH', `/${copyId}`, {
      expectedVersion: 2,
      action: 'drop',
    }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'PATCH', `/${copyId}`, { expectedVersion: 2 }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
  return edited
}

export async function runScriptVideoCopiesScenario(ctx: PermissionContext, label: string): Promise<void> {
  const target = await createScriptVideoTarget(ctx, label)
  const detail = await assertExamplesReadOnly(ctx, target)
  await assertPreviewAndValidation(ctx, target)
  const created = await createFromExample(ctx, target, detail)
  const edited = await editAndConflict(ctx, target, created)
  await assertIsolation(ctx, target, edited)
}
