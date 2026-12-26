import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appendMissingMarkers,
  applyOperationsToDraft,
  assertCanUndo,
  assertNoForbiddenShellInPrompt,
  assertRevisionFresh,
  checkAnnotationVersionConflict,
  computeRecipePatchDiff,
  detectForbiddenShell,
  parseRecipePatchOutput,
  prepareAnnotationAttachments,
  removeAttachmentFromAnnotation,
} from '../src/edit-revision/index.ts'
import { EditRevisionError } from '../src/edit-revision/errors.ts'
import type { EditAnnotationRecord, EditRevisionRecord } from '../src/edit-revision/types.ts'

const DIGEST_A = 'a'.repeat(64)
const DIGEST_B = 'b'.repeat(64)
const HASH_T1 = 'c'.repeat(64)
const HASH_ASSET_1 = '1'.repeat(64)
const HASH_ASSET_2 = '2'.repeat(64)

function sampleRecipe(isInitial: boolean): EditRevisionRecord['recipe'] {
  const versionId = isInitial ? 'ver-1' : 'ver-2'
  const fileName = isInitial ? 'v1.png' : 'v2.png'
  const sha256 = isInitial ? HASH_ASSET_1 : HASH_ASSET_2
  return {
    title: isInitial ? '原始标题' : '修改标题',
    effect: 'motion-bar',
    fontFamily: 'Noto Sans CJK SC',
    audioMode: 'silent',
    timeline: { width: 160, height: 90, fps: 2, frames: 20, durationSeconds: 10 },
    inputAsset: { assetId: 'ast-1', versionId, fileName, sha256, byteSize: 100, contentType: 'image/png' },
  }
}

function sampleRevision(
  revision: number,
  flowVersion: number,
  parentRevision: number | null,
): EditRevisionRecord {
  const isInitial = revision === 1
  const recipe = sampleRecipe(isInitial)
  return {
    id: `ere_${revision}`,
    scope: { workspaceId: 'ws-1', ownerNamespace: 'ns-cy', workbench: 'cy', projectId: 'proj-1' },
    editFlowId: 'eda_1',
    revision,
    parentRevision,
    action: isInitial ? 'initial' : 'patch_apply',
    sourcePatchId: isInitial ? null : `erp_${revision}`,
    restoredFromRevision: null,
    flowVersion,
    animationSnapshotId: `ans_${revision}`,
    animationSnapshotDigest: isInitial ? DIGEST_A : DIGEST_B,
    templateId: 'tpl-1',
    templateVersion: revision,
    templateSnapshotHash: HASH_T1,
    assetId: 'ast-1',
    assetVersionId: recipe.inputAsset.versionId,
    assetSha256: recipe.inputAsset.sha256,
    assetFileName: recipe.inputAsset.fileName,
    recipe,
    summary: `修订 ${revision}`,
    createdByUserId: 'user-1',
    createdAt: '2026-12-25T07:00:00.000Z',
  }
}

test('批注绑定时间码、附件序号与目标修订，历史截图仅作定位', () => {
  const attachments = prepareAnnotationAttachments(
    [
      {
        id: 'att-1',
        kind: 'frame_job',
        frameJobId: 'tsk_1',
        seconds: '0.04166',
        versionId: 'video-v1',
        fileName: 'clip.mp4',
        contentType: 'image/jpeg',
        byteSize: 1200,
        width: 1280,
        height: 720,
        sha256: DIGEST_A,
        pts: '12498',
      },
      {
        id: 'att-2',
        kind: 'player_capture',
        assetId: 'ast-cap',
        seconds: '1.25',
        versionId: 'video-v2',
        fileName: 'clip-v2.mp4',
        contentType: 'image/jpeg',
        byteSize: 2400,
        width: 1280,
        height: 720,
        sha256: DIGEST_B,
      },
    ],
    'video-v2',
  )
  assert.equal(attachments.length, 2)
  assert.equal(attachments[0]!.sequence, 1)
  assert.equal(attachments[0]!.savedSeconds, '0.042')
  assert.equal(attachments[0]!.marker, '[cy-frame seq=1 seconds=0.042 version=video-v1]')
  assert.equal(attachments[0]!.isHistorical, true)
  assert.equal(attachments[1]!.sequence, 2)
  assert.equal(attachments[1]!.savedSeconds, '1.250')
  assert.equal(attachments[1]!.marker, '[cy-frame seq=2 seconds=1.250 version=video-v2]')
  assert.equal(attachments[1]!.isHistorical, false)
  const body = appendMissingMarkers('请检查第一帧色彩偏移', attachments)
  assert.ok(body.includes(attachments[0]!.marker))
  assert.ok(body.includes(attachments[1]!.marker))
})

test('目标修订冲突必须先选版本，支持切换当前修订或保留为历史定位', () => {
  assert.throws(
    () =>
      checkAnnotationVersionConflict({
        targetRevision: 1,
        targetFlowVersion: 2,
        currentRevision: 2,
        currentFlowVersion: 4,
        hasHistoricalAttachment: true,
      }),
    (error: unknown) => error instanceof EditRevisionError && error.code === 'EDIT_REVISION_VERSION_CONFLICT',
  )

  const switched = checkAnnotationVersionConflict({
    targetRevision: 1,
    targetFlowVersion: 2,
    currentRevision: 2,
    currentFlowVersion: 4,
    hasHistoricalAttachment: false,
    conflictResolution: 'switch_to_current',
  })
  assert.equal(switched.targetRevision, 2)
  assert.equal(switched.targetFlowVersion, 4)
  assert.equal(switched.historicalOnly, true)
  assert.equal(switched.conflictResolution, 'switch_to_current')

  const kept = checkAnnotationVersionConflict({
    targetRevision: 1,
    targetFlowVersion: 2,
    currentRevision: 2,
    currentFlowVersion: 4,
    hasHistoricalAttachment: false,
    conflictResolution: 'keep_historical',
  })
  assert.equal(kept.targetRevision, 1)
  assert.equal(kept.targetFlowVersion, 2)
  assert.equal(kept.historicalOnly, true)
  assert.equal(kept.conflictResolution, 'keep_historical')
})

function makeTwoAttachmentAnnotation(): EditAnnotationRecord {
  const attachments = prepareAnnotationAttachments(
    [
      {
        id: 'att-1',
        kind: 'frame_job',
        frameJobId: 'tsk_1',
        seconds: '0.04166',
        versionId: 'video-v1',
        fileName: 'clip.mp4',
        contentType: 'image/jpeg',
        byteSize: 1200,
        width: 1280,
        height: 720,
        sha256: DIGEST_A,
      },
      {
        id: 'att-2',
        kind: 'player_capture',
        assetId: 'ast-2',
        seconds: '1.5',
        versionId: 'video-v2',
        fileName: 'clip-v2.mp4',
        contentType: 'image/jpeg',
        byteSize: 1800,
        width: 1280,
        height: 720,
        sha256: DIGEST_B,
      },
    ],
    'video-v2',
  )
  return {
    id: 'ean_1',
    scope: { workspaceId: 'ws-1', ownerNamespace: 'ns-cy', workbench: 'cy', projectId: 'proj-1' },
    editFlowId: 'eda_1',
    targetRevision: 1,
    targetFlowVersion: 1,
    targetSnapshotId: 'ans_1',
    targetSnapshotDigest: DIGEST_A,
    body: `__CY_FRAME_PLACEHOLDER_0__ 开场  说明\n\n对比两处 ${attachments[0]!.marker} 以及 ${attachments[1]!.marker}`,
    attachments,
    historicalOnly: true,
    conflictResolution: null,
    status: 'active',
    createdByUserId: 'user-1',
    createdAt: '2026-12-25T07:00:00.000Z',
    updatedByUserId: 'user-1',
    updatedAt: '2026-12-25T07:00:00.000Z',
  }
}

test('移除批注附件同步清理对应标记并重排剩余序号，不留残留标记', () => {
  const annotation = makeTwoAttachmentAnnotation()
  const next = removeAttachmentFromAnnotation(annotation, 'att-1')
  assert.equal(next.attachments.length, 1)
  assert.equal(next.attachments[0]!.id, 'att-2')
  assert.equal(next.attachments[0]!.sequence, 1)
  assert.equal(next.attachments[0]!.marker, '[cy-frame seq=1 seconds=1.500 version=video-v2]')
  assert.equal(next.historicalOnly, false)
  assert.ok(next.body.startsWith('__CY_FRAME_PLACEHOLDER_0__ 开场  说明\n\n'))
  assert.ok(!next.body.includes('seq=2'))
  assert.equal(
    next.body,
    '__CY_FRAME_PLACEHOLDER_0__ 开场  说明\n\n对比两处 以及 [cy-frame seq=1 seconds=1.500 version=video-v2]',
  )
  assert.ok(!next.body.includes('video-v1'))
  assert.ok(next.body.includes('[cy-frame seq=1 seconds=1.500 version=video-v2]'))

  const empty = removeAttachmentFromAnnotation(
    { ...annotation, body: next.body, attachments: next.attachments, historicalOnly: next.historicalOnly },
    'att-2',
  )
  assert.equal(empty.attachments.length, 0)
  assert.ok(!empty.body.includes('[cy-frame'))
  assert.equal(empty.historicalOnly, false)
})

test('冲突批注移除历史附件后按目标修订更新历史定位，保留历史修订时仍为历史定位', () => {
  const switched: EditAnnotationRecord = {
    ...makeTwoAttachmentAnnotation(),
    conflictResolution: 'switch_to_current',
    historicalOnly: true,
  }
  const switchedAfter = removeAttachmentFromAnnotation(switched, 'att-1')
  assert.equal(switchedAfter.attachments.length, 1)
  assert.equal(switchedAfter.historicalOnly, false)

  const kept: EditAnnotationRecord = {
    ...makeTwoAttachmentAnnotation(),
    conflictResolution: 'keep_historical',
    historicalOnly: true,
  }
  const keptAfter = removeAttachmentFromAnnotation(kept, 'att-1')
  assert.equal(keptAfter.attachments.length, 1)
  assert.equal(keptAfter.historicalOnly, true)
})

test('拒绝超出 FRAME-03 上限的附件尺寸与像素', () => {
  const base = {
    id: 'att-dim',
    kind: 'player_capture' as const,
    assetId: 'ast-1',
    seconds: '0.500',
    versionId: 'video-v1',
    fileName: 'capture.jpg',
    contentType: 'image/jpeg',
    byteSize: 1200,
    width: 1280,
    height: 720,
  }
  for (const [width, height] of [
    [70_000, 1],
    [8_000, 4_000],
    [0, 720],
  ] as const) {
    assert.throws(
      () => prepareAnnotationAttachments([{ ...base, width, height }], 'video-v1'),
      (error: unknown) => error instanceof EditRevisionError && error.code === 'EDIT_REVISION_INVALID_INPUT',
      `应拒绝尺寸 ${width}x${height}`,
    )
  }
})

test('拒绝任意 Shell 命令、脚本执行与路径穿越（提示词与模型输出均拦截）', () => {
  const maliciousPrompts = [
    '帮我执行 bash -c "rm -rf /"',
    '请运行 $(whoami) 获取当前用户',
    '用 `cat /etc/passwd` 读取文件',
    'invoke powershell -Command Get-Process',
    '修改 ../etc/passwd 并重渲',
    '用 ffmpeg -i input.mp4 output.mp4',
  ]
  for (const prompt of maliciousPrompts) {
    assert.equal(detectForbiddenShell(prompt).forbidden, true, `应拦截: ${prompt}`)
    assert.throws(
      () => assertNoForbiddenShellInPrompt(prompt),
      (error: unknown) =>
        error instanceof EditRevisionError && error.code === 'EDIT_REVISION_SHELL_FORBIDDEN',
    )
  }

  assert.equal(detectForbiddenShell('把标题改为第二轮发布预览，并调整为 4 帧').forbidden, false)

  assert.throws(
    () =>
      parseRecipePatchOutput({
        structured: {
          summary: '运行命令',
          operations: [{ op: 'run_shell', command: 'echo hi' }],
        },
      }),
    (error: unknown) => error instanceof EditRevisionError && error.code === 'EDIT_REVISION_SHELL_FORBIDDEN',
  )

  assert.throws(
    () =>
      parseRecipePatchOutput({
        structured: {
          summary: '改标题',
          operations: [{ op: 'set_title', value: '$(rm -rf /tmp/x)' }],
        },
      }),
    (error: unknown) => error instanceof EditRevisionError && error.code === 'EDIT_REVISION_SHELL_FORBIDDEN',
  )
})

test('结构化配方补丁解析、差异计算、过期修订拒绝与撤销前置检查', () => {
  const parsed = parseRecipePatchOutput({
    structured: {
      summary: '优化标题并调整时长为 2 秒',
      operations: [
        { op: 'set_title', value: '修订二标题' },
        { op: 'set_timeline', frames: 4 },
      ],
    },
  })
  assert.equal(parsed.operations.length, 2)

  const base = sampleRevision(1, 1, null).recipe
  const draft = applyOperationsToDraft(base, parsed.operations)
  assert.equal(draft.title, '修订二标题')
  assert.equal(draft.output.frames, 4)
  assert.equal(draft.output.fps, 2)

  const diff = computeRecipePatchDiff(base, parsed.operations)
  assert.deepEqual(
    diff.map((entry) => entry.field),
    ['title', 'timeline.frames'],
  )
  assert.equal(diff[0]!.before, '原始标题')
  assert.equal(diff[0]!.after, '修订二标题')
  assert.equal(diff[1]!.before, '20')
  assert.equal(diff[1]!.after, '4')

  const replaced = applyOperationsToDraft(
    base,
    [{ op: 'replace_asset', assetId: 'ast-new', versionId: 'ver-new' }],
    {
      assetId: 'ast-new',
      versionId: 'ver-new',
      fileName: 'replacement.png',
      sha256: HASH_ASSET_2,
      byteSize: 2048,
      contentType: 'image/png',
    },
  )
  assert.equal(replaced.asset.assetId, 'ast-new')
  assert.equal(replaced.asset.versionId, 'ver-new')

  const r1 = sampleRevision(1, 1, null)
  const r2 = sampleRevision(2, 4, 1)
  assert.throws(
    () =>
      assertRevisionFresh(
        { revision: r2.revision, flowVersion: r2.flowVersion },
        { expectedRevision: 1, expectedFlowVersion: 4 },
      ),
    (error: unknown) => error instanceof EditRevisionError && error.code === 'EDIT_REVISION_STALE',
  )
  assert.throws(
    () => assertCanUndo([r1], { expectedRevision: 1, expectedFlowVersion: 1 }),
    (error: unknown) => error instanceof EditRevisionError && error.code === 'EDIT_REVISION_CANNOT_UNDO',
  )
  const target = assertCanUndo([r1, r2], { expectedRevision: 2, expectedFlowVersion: 4 })
  assert.equal(target.revision, 1)
})
